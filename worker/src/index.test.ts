import { beforeEach, describe, expect, it, vi } from 'vitest'
import worker from './index'
import type { Env } from './types'

class OwnerStub {
  owner: string | null = null
  epoch = 0
  token: { accountId: string; boundAt: string; refreshToken: unknown } | null =
    null
  states = new Map<
    string,
    { verifier: string; returnUri: string; expiresAt: number }
  >()
  tickets = new Map<string, { accountId: string; expiresAt: number }>()
  sessions = new Map<
    string,
    { accountId: string; expiresAt: number; epoch: number }
  >()

  async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const path = new URL(String(input)).pathname
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<
      string,
      unknown
    >
    if (path === '/bind') {
      const id = String(body.accountId)
      if (this.owner && this.owner !== id)
        return Response.json({}, { status: 409 })
      this.owner ??= id
      return Response.json({ result: 'bound' })
    }
    if (path === '/issue-state') {
      this.states.set(String(body.stateHash), {
        verifier: String(body.verifier),
        returnUri: String(body.returnUri),
        expiresAt: Number(body.expiresAt),
      })
      return Response.json({ issued: true })
    }
    if (path === '/consume-state') {
      const key = String(body.stateHash)
      const saved = this.states.get(key)
      this.states.delete(key)
      return saved && saved.expiresAt > Date.now()
        ? Response.json(saved)
        : Response.json({}, { status: 401 })
    }
    if (path === '/issue-ticket') {
      if (this.owner !== body.accountId)
        return Response.json({}, { status: 409 })
      this.tickets.set(String(body.ticketHash), {
        accountId: String(body.accountId),
        expiresAt: Number(body.expiresAt),
      })
      return Response.json({ issued: true })
    }
    if (path === '/consume-ticket') {
      const key = String(body.ticketHash)
      const ticket = this.tickets.get(key)
      this.tickets.delete(key)
      if (!ticket || ticket.expiresAt <= Date.now())
        return Response.json({}, { status: 401 })
      return Response.json({ accountId: ticket.accountId })
    }
    if (path === '/save-token') {
      if (this.owner !== body.accountId)
        return Response.json({}, { status: 409 })
      this.token = {
        accountId: String(body.accountId),
        boundAt: String(body.boundAt),
        refreshToken: body.refreshToken,
      }
      return Response.json({ saved: true })
    }
    if (path === '/connection') {
      return Response.json(
        this.token
          ? {
              connected: true,
              accountId: this.token.accountId,
              boundAt: this.token.boundAt,
            }
          : { connected: false },
      )
    }
    if (path === '/issue-session') {
      if (this.owner !== body.accountId)
        return Response.json({}, { status: 409 })
      this.sessions.set(String(body.tokenHash), {
        accountId: String(body.accountId),
        expiresAt: Number(body.expiresAt),
        epoch: this.epoch,
      })
      return Response.json({ issued: true })
    }
    if (path === '/validate-session') {
      const hash = String(body.tokenHash)
      const session = this.sessions.get(hash)
      if (
        !session ||
        session.expiresAt <= Date.now() ||
        session.epoch !== this.epoch ||
        session.accountId !== this.owner
      ) {
        this.sessions.delete(hash)
        return Response.json({}, { status: 401 })
      }
      return Response.json({ accountId: session.accountId })
    }
    if (path === '/disconnect') {
      if (this.owner !== body.accountId)
        return Response.json({}, { status: 409 })
      this.token = null
      this.epoch += 1
      return Response.json({ disconnected: true })
    }
    return Response.json({}, { status: 404 })
  }
}

const owner = new OwnerStub()
class TestRateLimiter {
  blocked = false
  async limit() {
    return { success: !this.blocked }
  }
}
const oauthRateLimiter = new TestRateLimiter()
const apiRateLimiter = new TestRateLimiter()
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const env: Env = {
  APP_ENVIRONMENT: 'production',
  OAUTH_RATE_LIMITER: oauthRateLimiter,
  API_RATE_LIMITER: apiRateLimiter,
  OWNER_GUARD: { idFromName: () => 'owner', get: () => owner },
  DROPBOX_APP_KEY: 'app-key',
  DROPBOX_APP_SECRET: 'app-secret',
  DROPBOX_REDIRECT_URI: 'https://backup.example.com/oauth/dropbox/callback',
  APP_RETURN_URI_ANDROID: 'samtravels://backup/dropbox/callback',
  APP_RETURN_URI_PWA: 'https://app.example.com/backup/oauth/callback',
  ALLOWED_APP_ORIGINS: 'https://app.example.com,capacitor://localhost',
  TOKEN_ENCRYPTION_KEY: b64(new Uint8Array(32).fill(9)),
  BACKUP_KEYRING_JSON: JSON.stringify({
    'backup-2026-01': b64(new Uint8Array(32).fill(4)),
  }),
  ACTIVE_BACKUP_KEY_ID: 'backup-2026-01',
  BACKUP_ROOT_PATH: '/snapshots',
}
const req = (path: string, init: RequestInit = {}) =>
  new Request(`https://backup.example.com${path}`, {
    ...init,
    headers: { Origin: 'https://app.example.com', ...(init.headers ?? {}) },
  })
const ctx = { waitUntil: () => undefined }

describe('Dropbox OAuth Worker', () => {
  beforeEach(() => {
    owner.owner = null
    owner.epoch = 0
    owner.token = null
    owner.states.clear()
    owner.tickets.clear()
    owner.sessions.clear()
    oauthRateLimiter.blocked = false
    apiRateLimiter.blocked = false
    vi.restoreAllMocks()
  })

  it('keeps destructive all-snapshot deletion unavailable in Production', async () => {
    const response = await worker.fetch(
      req('/v1/backups', { method: 'DELETE' }),
      env,
      ctx,
    )
    expect(response.status).toBe(404)
    expect(response.headers.get('X-Sam-Travels-Environment')).toBe('production')
  })

  it('rate limits OAuth and backup API requests', async () => {
    oauthRateLimiter.blocked = true
    expect(
      (
        await worker.fetch(
          req('/oauth/dropbox/start?platform=android'),
          env,
          ctx,
        )
      ).status,
    ).toBe(429)
    oauthRateLimiter.blocked = false
    apiRateLimiter.blocked = true
    expect((await worker.fetch(req('/v1/backups'), env, ctx)).status).toBe(429)
  })

  it('starts OAuth with one-time state, PKCE S256, fixed redirect, and offline access', async () => {
    const response = await worker.fetch(
      req('/oauth/dropbox/start?platform=android'),
      env,
      ctx,
    )
    const { authorizationUrl } = (await response.json()) as {
      authorizationUrl: string
    }
    const url = new URL(authorizationUrl)
    expect(url.searchParams.get('token_access_type')).toBe('offline')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('redirect_uri')).toBe(env.DROPBOX_REDIRECT_URI)
    const { sha256 } = await import('./crypto')
    expect(owner.states.has(await sha256(url.searchParams.get('state')!))).toBe(
      true,
    )
  })

  it('accepts the isolated Android callback scheme only in the Test environment', async () => {
    const testEnv: Env = {
      ...env,
      APP_ENVIRONMENT: 'test',
      APP_RETURN_URI_ANDROID: 'samtravelstest://backup/dropbox/callback',
    }
    const response = await worker.fetch(
      req('/oauth/dropbox/start?platform=android'),
      testEnv,
      ctx,
    )
    expect(response.status).toBe(200)
    const { authorizationUrl } = (await response.json()) as {
      authorizationUrl: string
    }
    const url = new URL(authorizationUrl)
    expect(url.searchParams.get('redirect_uri')).toBe(
      testEnv.DROPBOX_REDIRECT_URI,
    )
    const state = url.searchParams.get('state')!
    const { sha256 } = await import('./crypto')
    const saved = owner.states.get(await sha256(state))
    expect(saved?.returnUri).toBe('samtravelstest://backup/dropbox/callback')
  })

  it('returns the PWA callback only for the PWA platform enum', async () => {
    const response = await worker.fetch(
      req('/oauth/dropbox/start?platform=pwa'),
      env,
      ctx,
    )
    const { authorizationUrl } = (await response.json()) as {
      authorizationUrl: string
    }
    const state = new URL(authorizationUrl).searchParams.get('state')!
    const { sha256 } = await import('./crypto')
    const saved = owner.states.get(await sha256(state))
    expect(saved?.returnUri).toBe(env.APP_RETURN_URI_PWA)
    expect(
      (
        await worker.fetch(
          req('/oauth/dropbox/start?platform=https://attacker.example'),
          env,
          ctx,
        )
      ).status,
    ).toBe(400)
  })

  it('binds the company Dropbox identity, stores only encrypted refresh token, and issues a one-use session', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('/oauth2/token')
        ? Response.json({
            access_token: 'access-token',
            refresh_token: 'secret-refresh-token-long-enough',
            token_type: 'bearer',
            expires_in: 14400,
          })
        : Response.json({ account_id: 'dbid:company-owner' }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const start = await worker.fetch(
      req('/oauth/dropbox/start?platform=android'),
      env,
      ctx,
    )
    const url = new URL(
      ((await start.json()) as { authorizationUrl: string }).authorizationUrl,
    )
    const callback = await worker.fetch(
      req(
        `/oauth/dropbox/callback?code=one-time-code&state=${url.searchParams.get('state')}`,
      ),
      env,
      ctx,
    )
    expect(callback.status).toBe(302)
    const ticket = new URL(callback.headers.get('Location')!).searchParams.get(
      'ticket',
    )!
    expect(JSON.stringify(owner.token)).not.toContain(
      'secret-refresh-token-long-enough',
    )
    expect(owner.token?.refreshToken).toMatchObject({
      format: 'sam-travels-encrypted',
      algorithm: 'A256GCM',
    })
    const complete = await worker.fetch(
      req('/oauth/dropbox/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket }),
      }),
      env,
      ctx,
    )
    const session = (await complete.json()) as { sessionToken: string }
    expect(complete.status).toBe(200)
    const status = await worker.fetch(
      req('/v1/backup/status', {
        headers: { Authorization: `Bearer ${session.sessionToken}` },
      }),
      env,
      ctx,
    )
    expect(await status.json()).toMatchObject({
      connected: true,
      accountId: 'dbid:company-owner',
    })
    const replay = await worker.fetch(
      req('/oauth/dropbox/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket }),
      }),
      env,
      ctx,
    )
    expect(replay.status).toBe(401)
    const callbackReplay = await worker.fetch(
      req(
        `/oauth/dropbox/callback?code=one-time-code&state=${url.searchParams.get('state')}`,
      ),
      env,
      ctx,
    )
    expect(callbackReplay.status).toBe(400)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('refuses a different Dropbox account and preserves the original binding', async () => {
    owner.owner = 'dbid:company-owner'
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('/oauth2/token')
        ? Response.json({
            access_token: 'access-token',
            refresh_token: 'different-refresh-token-long-enough',
            token_type: 'bearer',
            expires_in: 14400,
          })
        : Response.json({ account_id: 'dbid:personal-account' }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const start = await worker.fetch(
      req('/oauth/dropbox/start?platform=android'),
      env,
      ctx,
    )
    const url = new URL(
      ((await start.json()) as { authorizationUrl: string }).authorizationUrl,
    )
    const callback = await worker.fetch(
      req(
        `/oauth/dropbox/callback?code=code&state=${url.searchParams.get('state')}`,
      ),
      env,
      ctx,
    )
    expect(callback.headers.get('Location')).toContain(
      'different_dropbox_account',
    )
    expect(owner.owner).toBe('dbid:company-owner')
    expect(owner.token).toBeNull()
  })

  it('rejects unauthenticated requests, hostile origins, and oversized bodies', async () => {
    expect(
      (await worker.fetch(req('/v1/backup/status'), env, ctx)).status,
    ).toBe(401)
    const hostile = await worker.fetch(
      new Request('https://backup.example.com/v1/backup/status', {
        headers: { Origin: 'https://evil.example' },
      }),
      env,
      ctx,
    )
    expect(hostile.status).toBe(403)
    const huge = await worker.fetch(
      req('/oauth/dropbox/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket: 'x'.repeat(3000) }),
      }),
      env,
      ctx,
    )
    expect(huge.status).toBe(413)
  })

  it('requires the bound Dropbox session for every backup storage route', async () => {
    const upload = await worker.fetch(
      req('/v1/backups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshot: {} }),
      }),
      env,
      ctx,
    )
    const list = await worker.fetch(req('/v1/backups'), env, ctx)
    const download = await worker.fetch(
      req('/v1/backups/snapshot-000000000001'),
      env,
      ctx,
    )
    expect([upload.status, list.status, download.status]).toEqual([
      401, 401, 401,
    ])
  })

  it('disconnect revokes every issued session but retains the one-account binding', async () => {
    owner.owner = 'dbid:company-owner'
    const { sha256 } = await import('./crypto')
    const token = 'A'.repeat(43)
    await owner.sessions.set(await sha256(token), {
      accountId: owner.owner,
      epoch: 0,
      expiresAt: Date.now() + 60000,
    })
    owner.token = {
      accountId: owner.owner,
      boundAt: new Date().toISOString(),
      refreshToken: {},
    }
    const disconnected = await worker.fetch(
      req('/v1/dropbox/connection', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }),
      env,
      ctx,
    )
    expect(disconnected.status).toBe(200)
    expect(owner.epoch).toBe(1)
    expect(
      (
        await worker.fetch(
          req('/v1/backup/status', {
            headers: { Authorization: `Bearer ${token}` },
          }),
          env,
          ctx,
        )
      ).status,
    ).toBe(401)
    expect(owner.owner).toBe('dbid:company-owner')
  })
})
