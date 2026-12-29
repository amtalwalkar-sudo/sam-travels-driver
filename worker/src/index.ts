import {
  decryptBytes,
  encryptBytes,
  parseKeyring,
  randomToken,
  sha256,
  tokenAad,
  unb64,
  type Envelope,
} from './crypto'
import type { Env, DropboxToken, DropboxAccount } from './types'
export { OwnerBinding } from './owner-binding'

const STATE_TTL = 600
const TICKET_TTL = 180
const SESSION_TTL = 30 * 24 * 60 * 60
const MAX_BODY = 2048
const enc = new TextEncoder()

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    },
  })
}
function owner(env: Env) {
  return env.OWNER_GUARD.get(
    env.OWNER_GUARD.idFromName('sam-travels-single-owner'),
  )
}
function origins(env: Env) {
  return env.ALLOWED_APP_ORIGINS.split(',')
    .map((x) => x.trim())
    .filter(Boolean)
}
function cors(request: Request, response: Response, env: Env): Response {
  const origin = request.headers.get('Origin')
  if (!origin) return response
  if (!origins(env).includes(origin))
    return json({ error: 'origin_not_allowed' }, 403)
  const headers = new Headers(response.headers)
  headers.set('Access-Control-Allow-Origin', origin)
  headers.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
  headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  headers.set('Access-Control-Max-Age', '600')
  headers.append('Vary', 'Origin')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
function configuration(env: Env) {
  if (
    !env.DROPBOX_APP_KEY ||
    !env.DROPBOX_APP_SECRET ||
    !env.DROPBOX_REDIRECT_URI ||
    !env.APP_RETURN_URI_ANDROID ||
    !env.APP_RETURN_URI_PWA ||
    !env.TOKEN_ENCRYPTION_KEY ||
    !env.BACKUP_KEYRING_JSON ||
    !env.ACTIVE_BACKUP_KEY_ID
  )
    throw new Error('service_not_configured')
  if (new URL(env.DROPBOX_REDIRECT_URI).protocol !== 'https:')
    throw new Error('invalid_config')
  const androidReturn = new URL(env.APP_RETURN_URI_ANDROID)
  const pwaReturn = new URL(env.APP_RETURN_URI_PWA)
  if (
    androidReturn.protocol === 'http:' ||
    androidReturn.protocol === 'https:' ||
    pwaReturn.protocol !== 'https:' ||
    !origins(env).includes(pwaReturn.origin)
  )
    throw new Error('invalid_config')
  const tokenKey = unb64(env.TOKEN_ENCRYPTION_KEY)
  if (tokenKey.byteLength !== 32) throw new Error('invalid_config')
  const keyring = parseKeyring(env.BACKUP_KEYRING_JSON)
  if (!keyring[env.ACTIVE_BACKUP_KEY_ID]) throw new Error('invalid_config')
}
function returnToApp(returnUri: string, values: Record<string, string>) {
  const target = new URL(returnUri)
  for (const [key, value] of Object.entries(values))
    target.searchParams.set(key, value)
  return target.toString()
}
function appReturnUri(env: Env, platform: string): string | null {
  if (platform === 'android') return env.APP_RETURN_URI_ANDROID
  if (platform === 'pwa') return env.APP_RETURN_URI_PWA
  return null
}
async function bodyJson(request: Request): Promise<Record<string, unknown>> {
  if (
    !(request.headers.get('Content-Type') ?? '')
      .toLowerCase()
      .startsWith('application/json')
  )
    throw new Error('invalid_content_type')
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY)
    throw new Error('body_too_large')
  const raw = await request.text()
  if (enc.encode(raw).byteLength > MAX_BODY) throw new Error('body_too_large')
  const value: unknown = JSON.parse(raw)
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('invalid_request')
  return value as Record<string, unknown>
}
function bearer(request: Request) {
  return (
    /^Bearer ([A-Za-z0-9_-]{40,100})$/.exec(
      request.headers.get('Authorization') ?? '',
    )?.[1] ?? null
  )
}
async function ownerRequest(env: Env, path: string, value: unknown) {
  return owner(env).fetch(`https://owner.internal${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  })
}
async function sessionAccount(
  request: Request,
  env: Env,
): Promise<string | null> {
  const token = bearer(request)
  if (!token) return null
  const hash = await sha256(token)
  const key = `session:${hash}`
  const raw = await env.BACKUP_KV.get(key)
  if (!raw) return null
  try {
    const session = JSON.parse(raw) as {
      accountId: string
      epoch: number
      expiresAt: number
    }
    if (session.expiresAt <= Date.now()) {
      await env.BACKUP_KV.delete(key)
      return null
    }
    const epochResponse = await ownerRequest(env, '/session-epoch', {})
    if (!epochResponse.ok) return null
    const current = (await epochResponse.json()) as { epoch: number }
    if (session.epoch !== current.epoch) {
      await env.BACKUP_KV.delete(key)
      return null
    }
    return session.accountId
  } catch {
    await env.BACKUP_KV.delete(key)
    return null
  }
}
async function oauthStart(request: Request, env: Env): Promise<Response> {
  configuration(env)
  const platform =
    new URL(request.url).searchParams.get('platform') ?? 'android'
  const returnUri = appReturnUri(env, platform)
  if (!returnUri) return json({ error: 'unsupported_platform' }, 400)
  const state = randomToken()
  const verifier = randomToken()
  const challenge = await sha256(verifier)
  const issued = await ownerRequest(env, '/issue-state', {
    stateHash: await sha256(state),
    verifier,
    returnUri,
    expiresAt: Date.now() + STATE_TTL * 1000,
  })
  if (!issued.ok) throw new Error('oauth_state_issue_failed')
  const url = new URL('https://www.dropbox.com/oauth2/authorize')
  url.searchParams.set('client_id', env.DROPBOX_APP_KEY)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('redirect_uri', env.DROPBOX_REDIRECT_URI)
  url.searchParams.set('token_access_type', 'offline')
  url.searchParams.set('state', state)
  url.searchParams.set('code_challenge', challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  return json({ authorizationUrl: url.toString(), expiresIn: STATE_TTL })
}
async function exchange(
  code: string,
  verifier: string,
  env: Env,
): Promise<DropboxToken> {
  const credentials = btoa(`${env.DROPBOX_APP_KEY}:${env.DROPBOX_APP_SECRET}`)
  const response = await fetch('https://api.dropboxapi.com/oauth2/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: env.DROPBOX_REDIRECT_URI,
      code_verifier: verifier,
    }),
  })
  if (!response.ok) throw new Error('dropbox_token_exchange_failed')
  const token = (await response.json()) as DropboxToken
  if (
    typeof token.access_token !== 'string' ||
    typeof token.refresh_token !== 'string' ||
    token.refresh_token.length < 20
  )
    throw new Error('dropbox_offline_access_missing')
  return token
}
async function accountFor(accessToken: string): Promise<DropboxAccount> {
  const response = await fetch(
    'https://api.dropboxapi.com/2/users/get_current_account',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: 'null',
    },
  )
  if (!response.ok) throw new Error('dropbox_account_lookup_failed')
  const account = (await response.json()) as DropboxAccount
  if (typeof account.account_id !== 'string' || account.account_id.length < 4)
    throw new Error('dropbox_identity_missing')
  return account
}
async function oauthCallback(request: Request, env: Env): Promise<Response> {
  configuration(env)
  const url = new URL(request.url)
  const state = url.searchParams.get('state') ?? ''
  if (!/^[A-Za-z0-9_-]{40,100}$/.test(state))
    return new Response('Invalid authorization request.', { status: 400 })
  const consumedState = await ownerRequest(env, '/consume-state', {
    stateHash: await sha256(state),
  })
  if (!consumedState.ok)
    return new Response('Invalid or expired authorization request.', {
      status: 400,
    })
  const saved = (await consumedState.json()) as {
    verifier: string
    returnUri: string
  }
  if (typeof saved.verifier !== 'string' || typeof saved.returnUri !== 'string')
    return new Response('Invalid authorization request.', { status: 400 })
  if (url.searchParams.has('error'))
    return new Response(null, {
      status: 302,
      headers: {
        Location: returnToApp(saved.returnUri, {
          error: 'dropbox_authorization_denied',
        }),
        'Cache-Control': 'no-store',
      },
    })
  const code = url.searchParams.get('code') ?? ''
  if (!code || code.length > 4096)
    return new Response('Invalid authorization request.', { status: 400 })
  const token = await exchange(code, saved.verifier, env)
  const account = await accountFor(token.access_token)
  const binding = await ownerRequest(env, '/bind', {
    accountId: account.account_id,
  })
  if (binding.status === 409)
    return new Response(null, {
      status: 302,
      headers: {
        Location: returnToApp(saved.returnUri, {
          error: 'different_dropbox_account',
        }),
        'Cache-Control': 'no-store',
      },
    })
  if (!binding.ok) throw new Error('owner_binding_failed')
  const encrypted = await encryptBytes(
    enc.encode(token.refresh_token),
    unb64(env.TOKEN_ENCRYPTION_KEY),
    'token-v1',
    tokenAad(account.account_id),
  )
  await env.BACKUP_KV.put(
    'owner:dropbox-token',
    JSON.stringify({
      accountId: account.account_id,
      boundAt: new Date().toISOString(),
      refreshToken: encrypted satisfies Envelope,
    }),
  )
  const ticket = randomToken()
  const ticketHash = await sha256(ticket)
  const issue = await ownerRequest(env, '/issue-ticket', {
    ticketHash,
    accountId: account.account_id,
    expiresAt: Date.now() + TICKET_TTL * 1000,
  })
  if (!issue.ok) throw new Error('ticket_issue_failed')
  return new Response(null, {
    status: 302,
    headers: {
      Location: returnToApp(saved.returnUri, { ticket }),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  })
}
async function oauthComplete(request: Request, env: Env): Promise<Response> {
  const body = await bodyJson(request)
  if (
    typeof body.ticket !== 'string' ||
    !/^[A-Za-z0-9_-]{40,100}$/.test(body.ticket)
  )
    return json({ error: 'invalid_or_expired_ticket' }, 401)
  const consumed = await ownerRequest(env, '/consume-ticket', {
    ticketHash: await sha256(body.ticket),
  })
  if (!consumed.ok) return json({ error: 'invalid_or_expired_ticket' }, 401)
  const { accountId } = (await consumed.json()) as { accountId: string }
  const epochResponse = await ownerRequest(env, '/session-epoch', {})
  if (!epochResponse.ok) throw new Error('session_state_unavailable')
  const { epoch } = (await epochResponse.json()) as { epoch: number }
  const sessionToken = randomToken()
  const expiresAt = Date.now() + SESSION_TTL * 1000
  await env.BACKUP_KV.put(
    `session:${await sha256(sessionToken)}`,
    JSON.stringify({ accountId, epoch, expiresAt }),
    { expirationTtl: SESSION_TTL },
  )
  return json({ sessionToken, expiresAt: new Date(expiresAt).toISOString() })
}
async function backupStatus(request: Request, env: Env): Promise<Response> {
  const accountId = await sessionAccount(request, env)
  if (!accountId) return json({ error: 'unauthorized' }, 401)
  const raw = await env.BACKUP_KV.get('owner:dropbox-token')
  if (!raw) return json({ connected: false })
  const saved = JSON.parse(raw) as { accountId: string; boundAt: string }
  if (saved.accountId !== accountId) return json({ error: 'unauthorized' }, 401)
  return json({ connected: true, accountId, boundAt: saved.boundAt })
}
async function disconnect(request: Request, env: Env): Promise<Response> {
  const accountId = await sessionAccount(request, env)
  if (!accountId) return json({ error: 'unauthorized' }, 401)
  const raw = await env.BACKUP_KV.get('owner:dropbox-token')
  if (raw && (JSON.parse(raw) as { accountId: string }).accountId !== accountId)
    return json({ error: 'unauthorized' }, 401)
  await env.BACKUP_KV.delete('owner:dropbox-token')
  const revoked = await ownerRequest(env, '/revoke-sessions', {})
  if (!revoked.ok) throw new Error('session_revocation_failed')
  return json({ disconnected: true })
}
async function route(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname
  if (request.method === 'GET' && path === '/health')
    return json({ status: 'ok', service: 'sam-travels-backup-worker' })
  if (request.method === 'GET' && path === '/oauth/dropbox/start')
    return oauthStart(request, env)
  if (request.method === 'GET' && path === '/oauth/dropbox/callback')
    return oauthCallback(request, env)
  if (request.method === 'POST' && path === '/oauth/dropbox/complete')
    return oauthComplete(request, env)
  if (request.method === 'GET' && path === '/v1/backup/status')
    return backupStatus(request, env)
  if (request.method === 'DELETE' && path === '/v1/dropbox/connection')
    return disconnect(request, env)
  return json({ error: 'not_found' }, 404)
}
export default {
  async fetch(
    request: Request,
    env: Env,
    _context: unknown,
  ): Promise<Response> {
    if (request.method === 'OPTIONS') {
      const origin = request.headers.get('Origin')
      if (origin && !origins(env).includes(origin))
        return json({ error: 'origin_not_allowed' }, 403)
      return cors(
        request,
        new Response(null, {
          status: 204,
          headers: { 'Cache-Control': 'no-store' },
        }),
        env,
      )
    }
    try {
      return cors(request, await route(request, env), env)
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      const status =
        message === 'service_not_configured' ? 503 :
        message === 'body_too_large' ? 413 :
        message === 'invalid_content_type' || message === 'invalid_request' ? 400 : 500
      const code = status === 503 ? 'service_not_configured' :
        status === 413 ? 'request_too_large' :
        status === 400 ? 'invalid_request' : 'request_failed'
      return cors(request, json({ error: code }, status), env)
    }
  },
}
