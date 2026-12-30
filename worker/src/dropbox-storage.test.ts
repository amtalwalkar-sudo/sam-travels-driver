import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  decryptBytes,
  encryptBytes,
  sha256,
  tokenAad,
  type Envelope,
} from './crypto'
import { DropboxStorage } from './dropbox-storage'
import type { Env } from './types'

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const tokenKey = new Uint8Array(32).fill(8)
const backupKey = new Uint8Array(32).fill(4)
const env: Env = {
  OWNER_GUARD: {
    idFromName: () => 'owner',
    get: () => ({ fetch: async () => Response.json({}) }),
  },
  DROPBOX_APP_KEY: 'app-key',
  DROPBOX_APP_SECRET: 'app-secret',
  DROPBOX_REDIRECT_URI: 'https://backup.example.com/oauth/dropbox/callback',
  APP_RETURN_URI_ANDROID: 'samtravels://backup/dropbox/callback',
  APP_RETURN_URI_PWA: 'https://app.example.com/backup/oauth/callback',
  ALLOWED_APP_ORIGINS: 'https://app.example.com',
  TOKEN_ENCRYPTION_KEY: b64(tokenKey),
  BACKUP_KEYRING_JSON: JSON.stringify({ 'backup-2026-01': b64(backupKey) }),
  ACTIVE_BACKUP_KEY_ID: 'backup-2026-01',
  BACKUP_ROOT_PATH: '/snapshots',
}
const accountId = 'dbid:company-owner'
let storedToken: Envelope
const objects = new Map<string, string>()
const calls: string[] = []
const ownerRequest = async (path: string, body: unknown) => {
  if (
    path === '/get-token' &&
    (body as { accountId: string }).accountId === accountId
  )
    return Response.json({ refreshToken: storedToken })
  if (path === '/update-token') {
    storedToken = (body as { refreshToken: Envelope }).refreshToken
    return Response.json({ updated: true })
  }
  return Response.json({}, { status: 404 })
}
const packageFixture = async (id = 'snapshot-000000000001') => {
  const datasets: Record<
    string,
    { schemaVersion: number; records: unknown[] }
  > = {}
  const ids = [
    'cancellations',
    'corrections',
    'fuel-entries',
    'operations',
    'pending-commands',
    'recoverable-drafts',
    'shifts',
    'trips',
  ]
  for (const name of ids) datasets[name] = { schemaVersion: 1, records: [] }
  const digest = await sha256('[]')
  return {
    manifest: {
      format: 'sam-travels-driver-backup',
      formatVersion: 1,
      snapshotId: id,
      createdAt: '2026-12-30T00:00:00.000Z',
      platform: 'android',
      datasets: ids.map((name) => ({
        id: name,
        schemaVersion: 1,
        recordCount: 0,
        sha256: digest,
      })),
    },
    datasets,
  }
}
beforeEach(async () => {
  objects.clear()
  calls.length = 0
  storedToken = await encryptBytes(
    new TextEncoder().encode('refresh-token-long-enough'),
    tokenKey,
    'token-v1',
    tokenAad(accountId),
  )
  vi.restoreAllMocks()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const headers = new Headers(init?.headers)
      if (url.includes('/oauth2/token')) {
        calls.push('refresh')
        return Response.json({
          access_token: 'ephemeral-access-token',
          token_type: 'bearer',
          expires_in: 14400,
        })
      }
      if (url.endsWith('/files/create_folder_v2'))
        return Response.json({}, { status: 409 })
      if (url.endsWith('/files/upload')) {
        const arg = JSON.parse(headers.get('Dropbox-API-Arg') ?? '{}') as {
          path: string
        }
        if (objects.has(arg.path.toLowerCase()))
          return Response.json({ error: 'conflict' }, { status: 409 })
        objects.set(arg.path.toLowerCase(), String(init?.body))
        calls.push('upload')
        return Response.json({
          path_lower: arg.path.toLowerCase(),
          size: String(init?.body).length,
        })
      }
      if (url.endsWith('/files/download')) {
        const arg = JSON.parse(headers.get('Dropbox-API-Arg') ?? '{}') as {
          path: string
        }
        const value = objects.get(arg.path.toLowerCase())
        return value === undefined
          ? Response.json({}, { status: 409 })
          : new Response(value)
      }
      if (url.endsWith('/files/list_folder')) {
        return Response.json({
          entries: [...objects].map(([path, value]) => ({
            '.tag': 'file',
            name: path.split('/').pop(),
            path_lower: path,
            server_modified: '2026-12-30T00:00:00.000Z',
            size: value.length,
          })),
          has_more: false,
          cursor: 'cursor',
        })
      }
      if (url.endsWith('/files/delete_v2')) {
        const arg = JSON.parse(String(init?.body)) as { path: string }
        objects.delete(arg.path.toLowerCase())
        return Response.json({})
      }
      throw new Error('Unexpected Dropbox URL: ' + url)
    }),
  )
})
describe('Dropbox encrypted storage adapter', () => {
  it('refreshes access tokens, encrypts uploads, reads them back, and lists/downloads verified snapshots', async () => {
    const storage = new DropboxStorage(env, ownerRequest, accountId)
    const snapshot = await packageFixture()
    const uploaded = await storage.upload(snapshot)
    expect(uploaded).toMatchObject({
      snapshotId: snapshot.manifest.snapshotId,
      verified: true,
      retainedCount: 1,
    })
    expect(calls).toContain('refresh')
    expect(calls).toContain('upload')
    expect([...objects.values()][0]).not.toContain('refresh-token-long-enough')
    const listed = await storage.list()
    expect(listed).toHaveLength(1)
    expect(listed[0].snapshotId).toBe(snapshot.manifest.snapshotId)
    expect(await storage.download(snapshot.manifest.snapshotId)).toEqual(
      snapshot,
    )
  })
  it('uses the configured snapshot folder root for upload, listing, and download', async () => {
    const customRootStorage = new DropboxStorage(
      { ...env, BACKUP_ROOT_PATH: '/test-snapshots' },
      ownerRequest,
      accountId,
    )
    const snapshot = await packageFixture()
    await customRootStorage.upload(snapshot)
    expect(
      objects.has('/test-snapshots/' + snapshot.manifest.snapshotId + '.json'),
    ).toBe(true)
    expect(await customRootStorage.list()).toHaveLength(1)
    expect(
      await customRootStorage.download(snapshot.manifest.snapshotId),
    ).toEqual(snapshot)
  })
  it('treats a repeated snapshot ID as idempotent after verifying the existing object', async () => {
    const storage = new DropboxStorage(env, ownerRequest, accountId)
    const snapshot = await packageFixture()
    await storage.upload(snapshot)
    const repeated = await storage.upload(snapshot)
    expect(repeated.verified).toBe(true)
    expect(objects.size).toBe(1)
    expect(calls.filter((x) => x === 'upload')).toHaveLength(1)
  })
  it('rejects corrupted or unauthenticated remote objects', async () => {
    const storage = new DropboxStorage(env, ownerRequest, accountId)
    const snapshot = await packageFixture()
    await storage.upload(snapshot)
    const path = [...objects.keys()][0]
    objects.set(
      path,
      JSON.stringify({
        format: 'sam-travels-encrypted',
        version: 1,
        algorithm: 'A256GCM',
        keyId: 'backup-2026-01',
        nonce: 'AAAAAAAAAAAAAAAA',
        ciphertext: 'AAAAAAAAAAAAAAAAAAAAAA',
      }),
    )
    await expect(
      storage.download(snapshot.manifest.snapshotId),
    ).rejects.toThrow()
  })
  it('enforces 30 snapshots without deleting unrelated files in the Dropbox folder', async () => {
    const storage = new DropboxStorage(env, ownerRequest, accountId)
    for (let index = 1; index <= 30; index += 1) {
      const snapshot = await packageFixture(
        'snapshot-' + String(index).padStart(12, '0'),
      )
      await storage.upload(snapshot)
    }
    objects.set('/snapshots/README.txt', 'unrelated folder content')
    const newest = await packageFixture('snapshot-000000000031')
    const result = await storage.upload(newest)
    expect(result.retainedCount).toBe(30)
    expect(
      [...objects.keys()].filter((path) => /snapshot-[0-9]+\.json$/.test(path)),
    ).toHaveLength(30)
    expect(objects.has('/snapshots/snapshot-000000000031.json')).toBe(true)
    expect(objects.has('/snapshots/README.txt')).toBe(true)
    expect(await storage.list()).toHaveLength(30)
  })
  it('rejects package checksum tampering before contacting Dropbox upload', async () => {
    const storage = new DropboxStorage(env, ownerRequest, accountId)
    const snapshot = await packageFixture()
    snapshot.datasets.shifts.records.push({ id: 'tampered' })
    await expect(storage.upload(snapshot)).rejects.toThrow(
      'invalid_backup_dataset',
    )
    expect(objects.size).toBe(0)
  })
  it('rejects a reused snapshot ID when the existing encrypted object has different content', async () => {
    const storage = new DropboxStorage(env, ownerRequest, accountId)
    const original = await packageFixture()
    await storage.upload(original)
    const conflicting = await packageFixture()
    conflicting.datasets.shifts.records.push({ id: 'different-content' })
    const shifts = conflicting.manifest.datasets.find(
      (item) => item.id === 'shifts',
    )!
    shifts.recordCount = 1
    shifts.sha256 = await sha256('[{"id":"different-content"}]')
    await expect(storage.upload(conflicting)).rejects.toThrow(
      'dropbox_upload_verification_failed',
    )
    expect(objects.size).toBe(1)
  })
  it('keeps old snapshots decryptable after the active backup key rotates', async () => {
    const oldStorage = new DropboxStorage(
      {
        ...env,
        BACKUP_KEYRING_JSON: JSON.stringify({ 'backup-old': b64(backupKey) }),
        ACTIVE_BACKUP_KEY_ID: 'backup-old',
      },
      ownerRequest,
      accountId,
    )
    const oldSnapshot = await packageFixture()
    await oldStorage.upload(oldSnapshot)
    const nextKey = new Uint8Array(32).fill(5)
    const rotatedStorage = new DropboxStorage(
      {
        ...env,
        BACKUP_KEYRING_JSON: JSON.stringify({
          'backup-old': b64(backupKey),
          'backup-new': b64(nextKey),
        }),
        ACTIVE_BACKUP_KEY_ID: 'backup-new',
      },
      ownerRequest,
      accountId,
    )
    await rotatedStorage.upload(await packageFixture('snapshot-000000000002'))
    expect(
      await rotatedStorage.download(oldSnapshot.manifest.snapshotId),
    ).toEqual(oldSnapshot)
  })
  it('persists a provider-rotated refresh token only as a new encrypted envelope', async () => {
    const originalFetch = globalThis.fetch
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).includes('/oauth2/token'))
          return Response.json({
            access_token: 'fresh-access-token',
            refresh_token: 'rotated-refresh-token-long-enough',
          })
        return originalFetch(input, init)
      }),
    )
    const storage = new DropboxStorage(env, ownerRequest, accountId)
    await storage.list()
    const clear = await decryptBytes(storedToken, tokenKey, tokenAad(accountId))
    expect(new TextDecoder().decode(clear)).toBe(
      'rotated-refresh-token-long-enough',
    )
    expect(JSON.stringify(storedToken)).not.toContain(
      'rotated-refresh-token-long-enough',
    )
  })
  it('retries a transient Dropbox server failure with a bounded retry', async () => {
    const originalFetch = globalThis.fetch
    let failures = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).endsWith('/files/list_folder') && failures++ === 0)
          return Response.json(
            { error: 'temporarily_unavailable' },
            { status: 503 },
          )
        return originalFetch(input, init)
      }),
    )
    const storage = new DropboxStorage(env, ownerRequest, accountId)
    expect(await storage.list()).toEqual([])
    expect(failures).toBe(2)
  })
  it('verifies an upload when Dropbox stored it but the upload response was lost', async () => {
    const originalFetch = globalThis.fetch
    let responseLost = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).endsWith('/files/upload') && !responseLost) {
          responseLost = true
          const headers = new Headers(init?.headers)
          const args = JSON.parse(headers.get('Dropbox-API-Arg') ?? '{}') as {
            path: string
          }
          objects.set(args.path.toLowerCase(), String(init?.body))
          throw new TypeError('connection reset after remote write')
        }
        return originalFetch(input, init)
      }),
    )
    const storage = new DropboxStorage(env, ownerRequest, accountId)
    const snapshot = await packageFixture()
    const result = await storage.upload(snapshot)
    expect(responseLost).toBe(true)
    expect(result.verified).toBe(true)
    expect(objects.size).toBe(1)
    expect(await storage.download(snapshot.manifest.snapshotId)).toEqual(
      snapshot,
    )
  })
  it('follows Dropbox list-folder cursors to enumerate every snapshot page', async () => {
    const originalFetch = globalThis.fetch
    const entry = (id: string) => ({
      '.tag': 'file',
      name: id + '.json',
      path_lower: '/snapshots/' + id + '.json',
      server_modified: '2026-12-30T00:00:00.000Z',
      size: 512,
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/files/list_folder'))
          return Response.json({
            entries: [entry('snapshot-000000000001')],
            has_more: true,
            cursor: 'page-one',
          })
        if (url.endsWith('/files/list_folder/continue'))
          return Response.json({
            entries: [entry('snapshot-000000000002')],
            has_more: false,
            cursor: 'page-two',
          })
        return originalFetch(input, init)
      }),
    )
    const storage = new DropboxStorage(env, ownerRequest, accountId)
    expect(await storage.list()).toHaveLength(2)
  })
  it('fails closed when Dropbox refresh credentials have been revoked', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ error: 'invalid_grant' }, { status: 400 }),
      ),
    )
    const storage = new DropboxStorage(env, ownerRequest, accountId)
    await expect(storage.list()).rejects.toThrow(
      'dropbox_reauthorization_required',
    )
  })
})
