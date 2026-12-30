import {
  backupAad,
  decryptBytes,
  encryptBytes,
  parseKeyring,
  sha256,
  tokenAad,
  unb64,
  type Envelope,
} from './crypto'
import type { Env } from './types'

const DATASETS = [
  'cancellations',
  'corrections',
  'fuel-entries',
  'operations',
  'pending-commands',
  'recoverable-drafts',
  'shifts',
  'trips',
]
const enc = new TextEncoder()
const dec = new TextDecoder()
const API = 'https://api.dropboxapi.com/2'
const CONTENT = 'https://content.dropboxapi.com/2'
const LIMIT = 8 * 1024 * 1024
const RETENTION = 30
type OwnerRequest = (path: string, value: unknown) => Promise<Response>
type Pkg = {
  manifest: {
    format: string
    formatVersion: number
    snapshotId: string
    createdAt: string
    platform: string
    datasets: Array<{
      id: string
      schemaVersion: number
      recordCount: number
      sha256: string
    }>
  }
  datasets: Record<string, { schemaVersion: number; records: unknown[] }>
}
type Entry = {
  '.tag': string
  name: string
  path_lower: string
  server_modified: string
  size: number
}
function stable(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']'
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value as object)
        .sort()
        .map(
          (k) =>
            JSON.stringify(k) +
            ':' +
            stable((value as Record<string, unknown>)[k]),
        )
        .join(',') +
      '}'
    )
  return JSON.stringify(value) ?? 'null'
}
function idOk(id: string) {
  return /^[A-Za-z0-9_-]{16,80}$/.test(id)
}
async function validate(input: unknown): Promise<Pkg> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('invalid_backup_package')
  const p = input as Pkg,
    m = p.manifest
  if (
    !m ||
    m.format !== 'sam-travels-driver-backup' ||
    m.formatVersion !== 1 ||
    !idOk(m.snapshotId) ||
    !['android', 'pwa'].includes(m.platform) ||
    !Number.isFinite(Date.parse(m.createdAt)) ||
    !Array.isArray(m.datasets) ||
    !p.datasets ||
    typeof p.datasets !== 'object'
  )
    throw new Error('invalid_backup_manifest')
  const ids = m.datasets.map((x) => x.id)
  if (
    ids.length !== 8 ||
    [...ids].sort().join('|') !== DATASETS.join('|') ||
    Object.keys(p.datasets).sort().join('|') !== DATASETS.join('|')
  )
    throw new Error('invalid_backup_inventory')
  for (const item of m.datasets) {
    const d = p.datasets[item.id]
    if (
      !d ||
      d.schemaVersion !== item.schemaVersion ||
      !Number.isSafeInteger(item.schemaVersion) ||
      item.schemaVersion !== 1 ||
      !Array.isArray(d.records) ||
      d.records.length !== item.recordCount ||
      !/^[a-f0-9]{64}$/.test(item.sha256) ||
      d.records.some((x) => !x || typeof x !== 'object' || Array.isArray(x))
    )
      throw new Error('invalid_backup_dataset')
    if ((await sha256(stable(d.records))) !== item.sha256)
      throw new Error('backup_checksum_mismatch')
  }
  return p
}
async function readLimited(
  response: Response,
  maxBytes: number,
): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader) {
    const raw = await response.text()
    if (enc.encode(raw).byteLength > maxBytes)
      throw new Error('backup_object_too_large')
    return raw
  }
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel()
        throw new Error('backup_object_too_large')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return dec.decode(bytes)
}
async function retry<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++)
    try {
      return await fn()
    } catch (e) {
      if (
        i >= 2 ||
        !['network_error', 'dropbox_retryable'].includes(
          e instanceof Error ? e.message : '',
        )
      )
        throw e
      await new Promise((r) => setTimeout(r, 150 * 2 ** i))
    }
}
export class DropboxStorage {
  constructor(
    private env: Env,
    private ownerRequest: OwnerRequest,
    private accountId: string,
  ) {}
  private async token(): Promise<string> {
    const stored = await this.ownerRequest('/get-token', {
      accountId: this.accountId,
    })
    if (!stored.ok) throw new Error('dropbox_connection_missing')
    const saved = (await stored.json()) as { refreshToken: Envelope }
    const refresh = dec.decode(
      await decryptBytes(
        saved.refreshToken,
        unb64(this.env.TOKEN_ENCRYPTION_KEY),
        tokenAad(this.accountId),
      ),
    )
    const response = await retry(async () => {
      let r: Response
      try {
        r = await fetch('https://api.dropboxapi.com/oauth2/token', {
          method: 'POST',
          headers: {
            Authorization:
              'Basic ' +
              btoa(
                this.env.DROPBOX_APP_KEY + ':' + this.env.DROPBOX_APP_SECRET,
              ),
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: refresh,
          }),
        })
      } catch {
        throw new Error('network_error')
      }
      if (r.status === 429 || r.status >= 500)
        throw new Error('dropbox_retryable')
      if (!r.ok) throw new Error('dropbox_reauthorization_required')
      return r
    })
    const body = (await response.json()) as {
      access_token?: string
      refresh_token?: string
    }
    if (!body.access_token) throw new Error('dropbox_token_refresh_invalid')
    if (body.refresh_token) {
      const envelope = await encryptBytes(
        enc.encode(body.refresh_token),
        unb64(this.env.TOKEN_ENCRYPTION_KEY),
        'token-v1',
        tokenAad(this.accountId),
      )
      const update = await this.ownerRequest('/update-token', {
        accountId: this.accountId,
        refreshToken: envelope,
      })
      if (!update.ok) throw new Error('dropbox_token_persistence_failed')
    }
    return body.access_token
  }
  private async call(
    path: string,
    args: unknown,
    content = false,
    payload?: string,
  ): Promise<Response> {
    const access = await this.token()
    return retry(async () => {
      let r: Response
      try {
        r = await fetch((content ? CONTENT : API) + path, {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + access,
            ...(content
              ? {
                  'Content-Type': 'application/octet-stream',
                  'Dropbox-API-Arg': JSON.stringify(args),
                }
              : { 'Content-Type': 'application/json' }),
          },
          body: content ? payload : JSON.stringify(args),
        })
      } catch {
        throw new Error('network_error')
      }
      if (r.status === 429 || r.status >= 500)
        throw new Error('dropbox_retryable')
      return r
    })
  }
  private snapshotEntries(entries: Entry[]): Entry[] {
    const root = this.env.BACKUP_ROOT_PATH.toLowerCase().replace(/\/$/, '')
    return entries.filter(
      (entry) =>
        entry['.tag'] === 'file' &&
        /^[A-Za-z0-9_-]{16,80}\.json$/.test(entry.name) &&
        entry.path_lower === root + '/' + entry.name.toLowerCase(),
    )
  }
  private async listEntries(): Promise<Entry[]> {
    const first = await this.call('/files/list_folder', {
      path: this.env.BACKUP_ROOT_PATH,
      recursive: false,
      limit: 200,
    })
    if (first.status === 409) return []
    if (!first.ok) throw new Error('dropbox_list_failed')
    let page = (await first.json()) as {
      entries: Entry[]
      has_more: boolean
      cursor: string
    }
    if (!Array.isArray(page.entries) || typeof page.has_more !== 'boolean')
      throw new Error('dropbox_list_invalid_response')
    const all = page.entries.filter((x) => x['.tag'] === 'file')
    const cursors = new Set<string>()
    while (page.has_more) {
      if (
        typeof page.cursor !== 'string' ||
        !page.cursor ||
        cursors.has(page.cursor)
      )
        throw new Error('dropbox_list_invalid_cursor')
      cursors.add(page.cursor)
      const next = await this.call('/files/list_folder/continue', {
        cursor: page.cursor,
      })
      if (!next.ok) throw new Error('dropbox_list_failed')
      page = (await next.json()) as typeof page
      if (!Array.isArray(page.entries) || typeof page.has_more !== 'boolean')
        throw new Error('dropbox_list_invalid_response')
      all.push(...page.entries.filter((x) => x['.tag'] === 'file'))
    }
    return all
  }
  private async readEnvelope(path: string): Promise<Envelope> {
    const r = await this.call('/files/download', { path }, true)
    if (!r.ok) throw new Error('dropbox_download_failed')
    const contentLength = Number(r.headers.get('Content-Length') ?? 0)
    if (contentLength > LIMIT * 2) throw new Error('backup_object_too_large')
    const raw = await readLimited(r, LIMIT * 2)
    try {
      const v = JSON.parse(raw) as Envelope
      if (v.format !== 'sam-travels-encrypted') throw new Error()
      return v
    } catch {
      throw new Error('backup_object_corrupt')
    }
  }
  async upload(
    input: unknown,
  ): Promise<{ snapshotId: string; verified: true; retainedCount: number }> {
    const p = await validate(input),
      plain = stable(p),
      bytes = enc.encode(plain)
    if (bytes.length > LIMIT) throw new Error('backup_package_too_large')
    const keyId = this.env.ACTIVE_BACKUP_KEY_ID,
      keys = parseKeyring(this.env.BACKUP_KEYRING_JSON),
      activeKey = keys[keyId]
    if (!activeKey) throw new Error('active_backup_key_missing')
    const envelope = await encryptBytes(
      bytes,
      activeKey,
      keyId,
      backupAad(this.accountId, p.manifest.snapshotId, keyId),
    )
    const path =
      this.env.BACKUP_ROOT_PATH + '/' + p.manifest.snapshotId + '.json'
    const folder = await this.call('/files/create_folder_v2', {
      path: this.env.BACKUP_ROOT_PATH,
      autorename: false,
    })
    if (!folder.ok && folder.status !== 409)
      throw new Error('dropbox_folder_create_failed')
    const uploaded = await this.call(
      '/files/upload',
      {
        path,
        mode: 'add',
        autorename: false,
        mute: true,
        strict_conflict: true,
      },
      true,
      JSON.stringify(envelope),
    )
    if (!uploaded.ok && uploaded.status !== 409)
      throw new Error('dropbox_upload_failed')
    const stored = await this.readEnvelope(path)
    const key = keys[stored.keyId]
    if (!key) throw new Error('decryption_key_unavailable')
    const verified = await decryptBytes(
      stored,
      key,
      backupAad(this.accountId, p.manifest.snapshotId, stored.keyId),
    )
    if ((await sha256(dec.decode(verified))) !== (await sha256(plain)))
      throw new Error('dropbox_upload_verification_failed')
    const entries = this.snapshotEntries(await this.listEntries()).sort(
      (a, b) => Date.parse(b.server_modified) - Date.parse(a.server_modified),
    )
    const current = entries.find((e) => e.path_lower === path.toLowerCase())
    if (!current) throw new Error('dropbox_upload_verification_failed')
    const newest = entries.reduce(
      (time, e) => Math.max(time, Date.parse(e.server_modified) || 0),
      0,
    )
    let retainedCount = entries.length
    if (
      Number.isFinite(Date.parse(current.server_modified)) &&
      Date.parse(current.server_modified) >= newest &&
      entries.length > RETENTION
    ) {
      const keep = new Set(
        entries.slice(0, RETENTION - 1).map((e) => e.path_lower),
      )
      keep.add(path.toLowerCase())
      for (const e of entries)
        if (!keep.has(e.path_lower)) {
          const del = await this.call('/files/delete_v2', {
            path: e.path_lower,
          })
          if (!del.ok && del.status !== 409)
            throw new Error('dropbox_retention_failed')
        }
      retainedCount = RETENTION
    }
    return {
      snapshotId: p.manifest.snapshotId,
      verified: true,
      retainedCount,
    }
  }
  async list(): Promise<
    Array<{ snapshotId: string; createdAt: string; sizeBytes: number }>
  > {
    return this.snapshotEntries(await this.listEntries())
      .map((e) => {
        const m = /^([A-Za-z0-9_-]{16,80})\.json$/.exec(e.name)
        return m
          ? {
              snapshotId: m[1],
              createdAt: e.server_modified,
              sizeBytes: e.size,
            }
          : null
      })
      .filter(
        (
          x,
        ): x is { snapshotId: string; createdAt: string; sizeBytes: number } =>
          x !== null,
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  }
  async deleteAllSnapshots(): Promise<{
    deletedCount: number
    remainingCount: number
  }> {
    const entries = this.snapshotEntries(await this.listEntries())
    let deletedCount = 0
    for (const entry of entries) {
      const response = await this.call('/files/delete_v2', {
        path: entry.path_lower,
      })
      if (!response.ok && response.status !== 409)
        throw new Error('dropbox_delete_failed')
      if (response.ok) deletedCount++
    }
    const remaining = this.snapshotEntries(await this.listEntries())
    return { deletedCount, remainingCount: remaining.length }
  }
  async download(snapshotId: string): Promise<Pkg> {
    if (!idOk(snapshotId)) throw new Error('invalid_snapshot_id')
    const entry = this.snapshotEntries(await this.listEntries()).find(
      (e) => e.name === snapshotId + '.json',
    )
    if (!entry) throw new Error('backup_not_found')
    const envelope = await this.readEnvelope(entry.path_lower),
      keys = parseKeyring(this.env.BACKUP_KEYRING_JSON),
      key = keys[envelope.keyId]
    if (!key) throw new Error('decryption_key_unavailable')
    const clear = await decryptBytes(
      envelope,
      key,
      backupAad(this.accountId, snapshotId, envelope.keyId),
    )
    let parsed: unknown
    try {
      parsed = JSON.parse(dec.decode(clear))
    } catch {
      throw new Error('backup_object_corrupt')
    }
    const p = await validate(parsed)
    if (p.manifest.snapshotId !== snapshotId)
      throw new Error('backup_object_mismatch')
    return p
  }
}
