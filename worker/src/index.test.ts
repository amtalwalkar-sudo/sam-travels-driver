import { beforeEach, describe, expect, it, vi } from 'vitest'
import worker from './index'
import type { Env, KV } from './types'
class MemoryKV implements KV {
  values = new Map<string, string>()
  async get(key: string) {
    return this.values.get(key) ?? null
  }
  async put(key: string, value: string) {
    this.values.set(key, value)
  }
  async delete(key: string) {
    this.values.delete(key)
  }
}
class OwnerStub {
  owner: string | null = null
  epoch = 0
  tickets = new Map<string, { accountId: string; expiresAt: number }>()
  states = new Map<
    string,
    { verifier: string; returnUri: string; expiresAt: number }
  >()
  states = new Map<string, { verifier: string; expiresAt: number }>()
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
      const result = this.owner ? 'same' : 'bound'
      this.owner = id
      return Response.json({ result })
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
        ? Response.json({
            verifier: saved.verifier,
            returnUri: saved.returnUri,
          })
        : Response.json({}, { status: 401 })
    }
    if (path === '/issue-state') {
      this.states.set(String(body.stateHash), {
        verifier: String(body.verifier),
        expiresAt: Number(body.expiresAt),
      })
      return Response.json({ issued: true })
    }
    if (path === '/consume-state') {
      const key = String(body.stateHash)
      const saved = this.states.get(key)
      this.states.delete(key)
      return saved && saved.expiresAt > Date.now()
        ? Response.json({ verifier: saved.verifier })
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
    if (path === '/session-epoch') return Response.json({ epoch: this.epoch })
    if (path === '/revoke-sessions')
      return Response.json({ epoch: ++this.epoch })
    return Response.json({}, { status: 404 })
  }
}
const kv = new MemoryKV()
const owner = new OwnerStub()
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const env: Env = {
  BACKUP_KV: kv,
  OWNER_GUARD: { idFromName: () => 'owner', get: () => owner },
  DROPBOX_APP_KEY: 'app-key',
  DROPBOX_APP_SECRET: 'app-secret',
  DROPBOX_REDIRECT_URI: 'https://backup.example.com/oauth/dropbox/callback',
  APP_RETURN_URI: 'samtravels://backup/dropbox/callback',
  ALLOWED_APP_ORIGINS: 'https://app.example.com,capacitor://localhost',
  TOKEN_ENCRYPTION_KEY: b64(new Uint8Array(32).fill(9)),
  BACKUP_KEYRING_JSON: JSON.stringify({
    'backup-2026-01': b64(new Uint8Array(32).fill(4)),
  }),
  ACTIVE_BACKUP_KEY_ID: 'backup-2026-01',
}
const req = (path: string, init: RequestInit = {}) =>
  new Request(`https://backup.example.com${path}`, {
    ...init,
    headers: { Origin: 'https://app.example.com', ...(init.headers ?? {}) },
  })
const ctx = { waitUntil: () => undefined }
describe('Dropbox OAuth Worker', () => {
  beforeEach(() => {
    kv.values.clear()
    owner.owner = null
    owner.epoch = 0
    owner.tickets.clear()
    owner.states.clear()
    vi.restoreAllMocks()
  })
  it('starts OAuth with one-time state, PKCE S256, fixed redirect, and offline access', async () => {
    const response = await worker.fetch(req('/oauth/dropbox/start'), env, ctx)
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
  it('binds the company Dropbox identity, stores only encrypted refresh token, and issues a one-use session', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).includes('/oauth2/token')
          ? Response.json({
              access_token: 'access-token',
              refresh_token: 'secret-refresh-token-long-enough',
              token_type: 'bearer',
              expires_in: 14400,
            })
          : Response.json({ account_id: 'dbid:company-owner' }),
      ),
    )
    const start = await worker.fetch(req('/oauth/dropbox/start'), env, ctx)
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
    const stored = kv.values.get('owner:dropbox-token')!
    expect(stored).not.toContain('secret-refresh-token')
    expect(stored).toContain('sam-travels-encrypted')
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
  })
  it('refuses a different Dropbox account and preserves the original binding', async () => {
    owner.owner = 'dbid:company-owner'
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).includes('/oauth2/token')
          ? Response.json({
              access_token: 'access-token',
              refresh_token: 'different-refresh-token-long-enough',
              token_type: 'bearer',
              expires_in: 14400,
            })
          : Response.json({ account_id: 'dbid:personal-account' }),
      ),
    )
    const start = await worker.fetch(req('/oauth/dropbox/start'), env, ctx)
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
    expect(kv.values.has('owner:dropbox-token')).toBe(false)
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
  it('disconnect revokes every issued session but retains the one-account binding', async () => {
    owner.owner = 'dbid:company-owner'
    const token = 'A'.repeat(43)
    const { sha256 } = await import('./crypto')
    await kv.put(
      `session:${await sha256(token)}`,
      JSON.stringify({
        accountId: owner.owner,
        epoch: 0,
        expiresAt: Date.now() + 60000,
      }),
    )
    await kv.put(
      'owner:dropbox-token',
      JSON.stringify({
        accountId: owner.owner,
        boundAt: new Date().toISOString(),
      }),
    )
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
