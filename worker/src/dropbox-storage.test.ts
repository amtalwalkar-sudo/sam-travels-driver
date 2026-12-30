import { beforeEach, describe, expect, it, vi } from 'vitest'
import { encryptBytes, sha256, tokenAad, type Envelope } from './crypto'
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
  it('uses the configured backup root so Preview and Production can be separated at launch without code changes', async () => {
    const previewStorage = new DropboxStorage(
      { ...env, BACKUP_ROOT_PATH: '/preview-snapshots' },
      ownerRequest,
      accountId,
    )
    const snapshot = await packageFixture()
    await previewStorage.upload(snapshot)
    expect(
      objects.has(
        '/preview-snapshots/' + snapshot.manifest.snapshotId + '.json',
      ),
    ).toBe(true)
    expect(await previewStorage.list()).toHaveLength(1)
    expect(await previewStorage.download(snapshot.manifest.snapshotId)).toEqual(
      snapshot,
    )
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
  it('enforces the 30-object retention limit only after a verified upload', async () => {
    const storage = new DropboxStorage(env, ownerRequest, accountId)
    for (let index = 1; index <= 31; index += 1) {
      const snapshot = await packageFixture(
        'snapshot-' + String(index).padStart(12, '0'),
      )
      await storage.upload(snapshot)
    }
    expect(objects.size).toBe(30)
    expect(objects.has('/snapshots/snapshot-000000000031.json')).toBe(true)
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
