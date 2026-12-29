import { describe, expect, it } from 'vitest'
import { OwnerBinding } from './owner-binding'

class MemoryStorage {
  values = new Map<string, unknown>()
  private queue = Promise.resolve()
  async transaction<T>(
    callback: (tx: {
      get<U>(key: string): Promise<U | undefined>
      put<U>(key: string, value: U): Promise<void>
      delete(key: string): Promise<boolean>
    }) => Promise<T>,
  ): Promise<T> {
    const run = this.queue.then(() =>
      callback({
        get: async <U>(key: string) => this.values.get(key) as U | undefined,
        put: async <U>(key: string, value: U) => {
          this.values.set(key, value)
        },
        delete: async (key: string) => this.values.delete(key),
      }),
    )
    this.queue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }
}
function setup() {
  const storage = new MemoryStorage()
  const durable = new OwnerBinding({ storage })
  const post = (path: string, body: unknown) =>
    durable.fetch(
      new Request(`https://owner.internal${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    )
  return { storage, post }
}

describe('single-owner Durable Object atomicity', () => {
  it('allows only one Dropbox account to win concurrent first binding', async () => {
    const { storage, post } = setup()
    const results = await Promise.all([
      post('/bind', { accountId: 'dbid:company' }),
      post('/bind', { accountId: 'dbid:other' }),
    ])
    expect(results.map((response) => response.status).sort()).toEqual([
      200, 409,
    ])
    expect(storage.values.get('owner')).toMatch(/^dbid:/)
  })

  it('consumes OAuth state and handoff tickets exactly once under concurrency', async () => {
    const { post } = setup()
    await post('/bind', { accountId: 'dbid:company' })
    const hash = 'a'.repeat(64)
    await post('/issue-state', {
      stateHash: hash,
      verifier: 'v'.repeat(43),
      returnUri: 'samtravels://backup/callback',
      expiresAt: Date.now() + 60000,
    })
    const states = await Promise.all([
      post('/consume-state', { stateHash: hash }),
      post('/consume-state', { stateHash: hash }),
    ])
    expect(states.map((response) => response.status).sort()).toEqual([200, 401])

    await post('/issue-ticket', {
      ticketHash: hash,
      accountId: 'dbid:company',
      expiresAt: Date.now() + 60000,
    })
    const tickets = await Promise.all([
      post('/consume-ticket', { ticketHash: hash }),
      post('/consume-ticket', { ticketHash: hash }),
    ])
    expect(tickets.map((response) => response.status).sort()).toEqual([
      200, 401,
    ])
  })

  it('returns and atomically updates only the bound owner encrypted refresh token', async () => {
    const { storage, post } = setup()
    await post('/bind', { accountId: 'dbid:company' })
    const first = {
      format: 'sam-travels-encrypted',
      version: 1,
      algorithm: 'A256GCM',
      keyId: 'token-v1',
      nonce: 'AAAAAAAAAAAAAAAA',
      ciphertext: 'AAAAAAAAAAAAAAAAAAAAAA',
    }
    await post('/save-token', {
      accountId: 'dbid:company',
      boundAt: new Date().toISOString(),
      refreshToken: first,
    })
    expect(
      await (await post('/get-token', { accountId: 'dbid:other' })).json(),
    ).toMatchObject({ error: 'connection_missing' })
    const replacement = { ...first, ciphertext: 'BBBBBBBBBBBBBBBBBBBBBB' }
    expect(
      (
        await post('/update-token', {
          accountId: 'dbid:company',
          refreshToken: replacement,
        })
      ).status,
    ).toBe(200)
    expect(storage.values.get('dropbox-token')).toMatchObject({
      refreshToken: replacement,
    })
    expect(
      (
        await post('/update-token', {
          accountId: 'dbid:other',
          refreshToken: first,
        })
      ).status,
    ).toBe(409)
  })

  it('keeps the encrypted token server-side and revokes all sessions on disconnect', async () => {
    const { storage, post } = setup()
    await post('/bind', { accountId: 'dbid:company' })
    await post('/save-token', {
      accountId: 'dbid:company',
      boundAt: new Date().toISOString(),
      refreshToken: {
        format: 'sam-travels-encrypted',
        version: 1,
        algorithm: 'A256GCM',
        keyId: 'token-v1',
        nonce: 'AAAAAAAAAAAAAAAA',
        ciphertext: 'AAAAAAAAAAAAAAAAAAAAAA',
      },
    })
    const tokenHash = 'b'.repeat(64)
    await post('/issue-session', {
      tokenHash,
      accountId: 'dbid:company',
      expiresAt: Date.now() + 60000,
    })
    expect((await post('/validate-session', { tokenHash })).status).toBe(200)
    expect(
      (await post('/disconnect', { accountId: 'dbid:company' })).status,
    ).toBe(200)
    expect((await post('/validate-session', { tokenHash })).status).toBe(401)
    expect(storage.values.has('dropbox-token')).toBe(false)
    expect(storage.values.get('owner')).toBe('dbid:company')
  })
})
