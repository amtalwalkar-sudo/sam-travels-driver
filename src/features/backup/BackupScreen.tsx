import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'
import {
  BackupEngine,
  BackupRestoreEngine,
  createDefaultBackupDatasetRegistry,
  validateBackupPackage,
  type BackupPackage,
} from '../../application/backup'
import { useBackupAdapter } from '../../app/BackupAdapterContext'
import './backup.css'
interface NativeVault {
  saveBackupSession(o: { token: string }): Promise<void>
  getBackupSession(): Promise<{ token: string | null }>
  clearBackupSession(): Promise<void>
  scheduleDailyBackup(): Promise<void>
  consumeBackupDue(): Promise<{ due: boolean }>
}
const nativeVault = registerPlugin<NativeVault>('BackupVault')
const APP_ENVIRONMENT =
    import.meta.env.VITE_APP_ENV === 'test' ? 'test' : 'production',
  VAULT_DB =
    APP_ENVIRONMENT === 'test'
      ? 'sam-travels-backup-vault-test'
      : 'sam-travels-backup-vault',
  LAST =
    APP_ENVIRONMENT === 'test'
      ? 'sam-travels-driver:test:backup:last-success:v1'
      : 'sam-travels-driver:backup:last-success:v1',
  CLEAN =
    APP_ENVIRONMENT === 'test'
      ? 'sam-travels-driver:test:backup:clean-reset:v1'
      : 'sam-travels-driver:backup:clean-reset:v1',
  DAY = 86400000
async function vault(
  token?: string | null,
  clear = false,
): Promise<string | null> {
  if (Capacitor.isNativePlatform()) {
    if (clear) {
      await nativeVault.clearBackupSession()
      return null
    }
    if (token) {
      await nativeVault.saveBackupSession({ token })
      return token
    }
    return (await nativeVault.getBackupSession()).token
  }
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(VAULT_DB, 1)
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains('secrets'))
        r.result.createObjectStore('secrets')
    }
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  try {
    const store = db.transaction('secrets', 'readonly').objectStore('secrets')
    const get = <T,>(key: string) =>
      new Promise<T | undefined>((resolve, reject) => {
        const r = store.get(key)
        r.onsuccess = () => resolve(r.result as T | undefined)
        r.onerror = () => reject(r.error)
      })
    if (clear) {
      const tx = db.transaction('secrets', 'readwrite')
      tx.objectStore('secrets').clear()
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
      return null
    }
    if (token) {
      let key = await get<CryptoKey>('key')
      key ??= await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      )
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const cipher = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        new TextEncoder().encode(token),
      )
      const tx = db.transaction('secrets', 'readwrite')
      tx.objectStore('secrets').put(key, 'key')
      tx.objectStore('secrets').put({ iv: [...iv], cipher }, 'token')
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
      return token
    }
    const [key, sealed] = await Promise.all([
      get<CryptoKey>('key'),
      get<{ iv: number[]; cipher: ArrayBuffer }>('token'),
    ])
    if (!key || !sealed) return null
    try {
      return new TextDecoder().decode(
        await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: new Uint8Array(sealed.iv) },
          key,
          sealed.cipher,
        ),
      )
    } catch {
      return null
    }
  } finally {
    db.close()
  }
}
async function workerRequest<T>(
  base: string,
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  const r = await fetch(base + path, {
    ...init,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  })
  if (r.headers.get('X-Sam-Travels-Environment') !== APP_ENVIRONMENT) {
    throw new Error(
      'Backup environment mismatch. Refusing to access cloud data.',
    )
  }
  const body = (await r.json().catch(() => ({}))) as { error?: string } & T
  if (!r.ok) {
    if (
      body.error === 'unauthorized' ||
      body.error === 'dropbox_reauthorization_required'
    )
      throw new Error('Dropbox authorization expired. Connect Dropbox again.')
    throw new Error(
      (body.error ?? 'backup_operation_failed').replaceAll('_', ' '),
    )
  }
  return body
}
type SnapshotSummary = {
  snapshotId: string
  createdAt: string
  sizeBytes: number
}
export default function BackupScreen() {
  // Fail closed: Pages Preview and Production must each provide their own
  // Worker URL. Never silently send preview traffic to the production Worker.
  const base = (import.meta.env.VITE_BACKUP_WORKER_URL || '').replace(/\/$/, '')
  const registry = useMemo(() => createDefaultBackupDatasetRegistry(), [])
  const adapter = useBackupAdapter()
  const [token, setToken] = useState<string | null>(null),
    [connected, setConnected] = useState(false),
    [sessionAvailable, setSessionAvailable] = useState(false),
    [checkingConnection, setCheckingConnection] = useState(true),
    [checkingRemote, setCheckingRemote] = useState(false),
    [history, setHistory] = useState<SnapshotSummary[]>([])
  const [last, setLast] = useState(() => localStorage.getItem(LAST)),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(''),
    [error, setError] = useState('')
  const resumeInFlight = useRef(false)
  const refresh = useCallback(
    async (t: string): Promise<SnapshotSummary[]> => {
      const [status, list] = await Promise.all([
        workerRequest<{ connected: boolean }>(base, '/v1/backup/status', t),
        workerRequest<{ snapshots: SnapshotSummary[] }>(base, '/v1/backups', t),
      ])
      setConnected(status.connected)
      setHistory(list.snapshots)
      return list.snapshots
    },
    [base],
  )
  const upload = useCallback(
    async (t: string, force = false) => {
      if (!navigator.onLine || busy) return
      const previous = localStorage.getItem(LAST)
      if (!force && previous && Date.now() - Date.parse(previous) < DAY) return
      setBusy(true)
      setError('')
      try {
        const snapshot = await new BackupEngine(
          registry,
          adapter,
        ).createSnapshot()
        const result = await workerRequest<{
          verified: true
          retainedCount: number
        }>(base, '/v1/backups', t, {
          method: 'POST',
          body: JSON.stringify({ snapshot }),
        })
        const stamp = new Date().toISOString()
        localStorage.setItem(LAST, stamp)
        localStorage.removeItem(CLEAN)
        setLast(stamp)
        setNotice(
          `Backup verified. ${result.retainedCount} snapshots retained.`,
        )
        await refresh(t)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Backup failed.')
      } finally {
        setBusy(false)
      }
    },
    [adapter, base, busy, refresh, registry],
  )
  const finishTicket = useCallback(
    async (ticket: string) => {
      const r = await fetch(base + '/oauth/dropbox/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket }),
        cache: 'no-store',
      })
      if (r.headers.get('X-Sam-Travels-Environment') !== APP_ENVIRONMENT) {
        throw new Error(
          'Backup environment mismatch. Refusing to access cloud data.',
        )
      }
      const data = (await r.json()) as { sessionToken?: string; error?: string }
      if (!r.ok || !data.sessionToken)
        throw new Error(data.error ?? 'Dropbox connection failed.')
      await vault(data.sessionToken)
      if (Capacitor.isNativePlatform()) await nativeVault.scheduleDailyBackup()
      else window.history.replaceState({}, document.title, location.pathname)
      setToken(data.sessionToken)
      setSessionAvailable(true)
      setCheckingRemote(true)
      setNotice('Dropbox connected. Verifying the cloud session…')
    },
    [base],
  )
  const resume = useCallback(async () => {
    if (resumeInFlight.current) return
    resumeInFlight.current = true
    if (!sessionAvailable) setCheckingConnection(true)
    let backgroundStarted = false
    try {
      const queuedUri = sessionStorage.getItem(
        'sam-travels:backup-oauth-callback',
      )
      if (queuedUri)
        sessionStorage.removeItem('sam-travels:backup-oauth-callback')
      const callback = new URL(queuedUri ?? location.href)
      const ticket = callback.searchParams.get('ticket')
      const callbackError = callback.searchParams.get('error')
      if (callbackError)
        throw new Error(
          callbackError === 'different_dropbox_account'
            ? 'A different Dropbox account is already bound.'
            : 'Dropbox authorization was not completed.',
        )
      if (ticket) await finishTicket(ticket)

      // Only local secure-storage work gates the initial screen state.
      const session = await vault()
      if (!session) {
        setToken(null)
        setSessionAvailable(false)
        setConnected(false)
        setHistory([])
        setCheckingRemote(false)
        return
      }

      setToken(session)
      setSessionAvailable(true)
      setCheckingConnection(false)
      setCheckingRemote(true)
      backgroundStarted = true

      // Cloud status/history and any scheduled first backup are deliberately
      // detached from screen readiness. Local session recovery is the only
      // prerequisite for rendering the screen's saved-session state. Keep the resume lock until this work
      // finishes so focus/visibility events cannot start duplicate uploads.
      void (async () => {
        try {
          const due = Capacitor.isNativePlatform()
            ? await (async () => {
                await nativeVault.scheduleDailyBackup()
                return (await nativeVault.consumeBackupDue()).due
              })()
            : false
          const remote = await refresh(session)
          setCheckingRemote(false)

          const hasLocalSchedule = Boolean(localStorage.getItem(LAST))
          if (remote.length === 0 && localStorage.getItem(CLEAN) !== '1')
            await upload(session, true)
          else if (hasLocalSchedule) await upload(session, due)
        } catch (e) {
          const message =
            e instanceof Error ? e.message : 'Backup service unavailable.'
          if (message.includes('authorization expired')) {
            await vault(null, true)
            setToken(null)
            setSessionAvailable(false)
            setConnected(false)
          }
          setError(message)
        } finally {
          setCheckingRemote(false)
          resumeInFlight.current = false
        }
      })()
    } catch (e) {
      const message =
        e instanceof Error ? e.message : 'Backup service unavailable.'
      if (message.includes('authorization expired')) {
        await vault(null, true)
        setToken(null)
        setSessionAvailable(false)
        setConnected(false)
      }
      setError(message)
    } finally {
      if (!backgroundStarted) {
        setCheckingConnection(false)
        resumeInFlight.current = false
      }
    }
  }, [finishTicket, refresh, sessionAvailable, upload])
  useEffect(() => {
    void resume()
    window.addEventListener('focus', resume)
    window.addEventListener('sam-travels:backup-oauth-callback', resume)
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.removeEventListener('focus', resume)
      window.removeEventListener('sam-travels:backup-oauth-callback', resume)
      window.removeEventListener('online', resume)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [resume])
  async function connect() {
    setBusy(true)
    setError('')
    try {
      if (!base) throw new Error('Backup Worker URL is not configured.')
      const health = await fetch(`${base}/health`, { cache: 'no-store' })
      if (
        !health.ok ||
        health.headers.get('X-Sam-Travels-Environment') !== APP_ENVIRONMENT
      ) {
        throw new Error(
          'Backup environment mismatch. Refusing to connect to this service.',
        )
      }
      const platform = Capacitor.isNativePlatform() ? 'android' : 'pwa'
      const r = await fetch(
        `${base}/oauth/dropbox/start?platform=${platform}`,
        { cache: 'no-store' },
      )
      if (!r.ok) throw new Error('Could not start Dropbox authorization.')
      const data = (await r.json()) as { authorizationUrl: string }
      if (!data.authorizationUrl.startsWith('https://www.dropbox.com/'))
        throw new Error('Invalid Dropbox authorization URL.')
      location.assign(data.authorizationUrl)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Connection failed.')
      setBusy(false)
    }
  }
  async function disconnect() {
    if (!token || !confirm('Disconnect Dropbox?')) return
    setBusy(true)
    try {
      await workerRequest(base, '/v1/dropbox/connection', token, {
        method: 'DELETE',
      })
      await vault(null, true)
      setToken(null)
      setSessionAvailable(false)
      setConnected(false)
      setHistory([])
      setNotice('Dropbox disconnected.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Disconnect failed.')
    } finally {
      setBusy(false)
    }
  }
  async function resetTestData() {
    if (!token || busy) return
    const confirmation = window.prompt(
      'This permanently removes local Test records from this device only. Dropbox stays connected and all cloud backup snapshots are preserved. Type RESET to continue.',
    )
    if (confirmation !== 'RESET') return
    // Mark reset intent before any local mutation. If the app is interrupted
    // during replacement, scheduled backup must not upload a partial/empty state.
    localStorage.removeItem(LAST)
    localStorage.setItem(CLEAN, '1')
    setLast(null)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const empty = Object.fromEntries(
        registry
          .all()
          .map((dataset) => [
            dataset.id,
            { schemaVersion: dataset.schemaVersion, records: [] },
          ]),
      )
      await adapter.replace(empty)
      const local = await adapter.capture()
      registry.assertComplete(local)
      if (
        Object.values(local).some((dataset) => dataset.records.length !== 0)
      ) {
        throw new Error('Local cleanup verification failed.')
      }
      const snapshots = await refresh(token)
      setNotice(
        `Local Test data cleared and verified. ${snapshots.length} Dropbox snapshots preserved. Dropbox remains connected.`,
      )
    } catch (e) {
      setError(
        e instanceof Error
          ? `Local Test reset incomplete: ${e.message}. Local data may already be cleared; Dropbox snapshots were not intentionally changed.`
          : 'Reset incomplete. Check local and Dropbox storage before testing.',
      )
      try {
        await refresh(token)
      } catch {
        /* Preserve reset error. */
      }
    } finally {
      setBusy(false)
    }
  }
  async function restore(id: string) {
    if (!token) return
    setBusy(true)
    setError('')
    try {
      const result = await workerRequest<{ snapshot: BackupPackage }>(
        base,
        `/v1/backups/${encodeURIComponent(id)}`,
        token,
      )
      await validateBackupPackage(registry, result.snapshot)
      const d = new Date(result.snapshot.manifest.createdAt).toLocaleString(),
        p = result.snapshot.manifest.platform.toUpperCase()
      if (
        !confirm(
          `Restore verified backup from ${d} (${p})? This replaces the data on this device. A safety copy will be made first.`,
        )
      )
        return
      const done = await new BackupRestoreEngine(registry, adapter).restore(
        result.snapshot,
      )
      localStorage.setItem(LAST, result.snapshot.manifest.createdAt)
      setLast(result.snapshot.manifest.createdAt)
      setNotice(
        `Restore verified: ${done.restoredSnapshotId}. Local data was safely replaced.`,
      )
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Restore failed; local data was protected.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="welcome-panel backup-screen">
      <p className="eyebrow">CLOUD BACKUP</p>
      <h2>Backup &amp; restore</h2>
      <p>
        Your device remains the source of truth. Verified recovery copies are
        stored in the restricted company Dropbox App Folder.
      </p>
      {!base && (
        <p className="form-hint">
          Cloud backup is not configured. The Worker URL is added during
          production provisioning.
        </p>
      )}
      <div className="backup-status-card">
        <strong>
          {checkingConnection
            ? 'Checking saved Dropbox session…'
            : checkingRemote
              ? 'Saved Dropbox session · verifying cloud…'
              : connected
                ? 'Dropbox connected'
                : sessionAvailable
                  ? 'Saved session needs attention'
                  : 'Dropbox not connected'}
        </strong>
        <span>
          {checkingConnection
            ? 'Restoring the saved secure session from this device.'
            : checkingRemote
              ? 'The screen is ready. Cloud status and backup history are loading in the background.'
              : connected
                ? 'Encrypted backup service is authorized.'
                : sessionAvailable
                  ? 'The saved session could not be verified. Reconnect Dropbox to continue.'
                  : 'Connect the company Dropbox account to enable backups.'}
        </span>
        <span>
          Last verified backup:{' '}
          {(last ?? history[0]?.createdAt)
            ? new Date(last ?? history[0]!.createdAt).toLocaleString()
            : 'Not yet backed up'}
        </span>
        <div className="backup-actions">
          {checkingConnection || checkingRemote ? (
            <span role="status">
              {checkingConnection
                ? 'Restoring saved connection…'
                : 'Verifying cloud connection…'}
            </span>
          ) : connected ? (
            <>
              <button
                disabled={busy}
                onClick={() => token && void upload(token, true)}
              >
                {busy ? 'Working…' : 'Back up now'}
              </button>
              <button
                className="backup-secondary"
                disabled={busy}
                onClick={() => void disconnect()}
              >
                Disconnect
              </button>
              {APP_ENVIRONMENT === 'test' && (
                <button
                  className="backup-secondary"
                  disabled={busy}
                  onClick={() => void resetTestData()}
                >
                  Reset sandbox data
                </button>
              )}
            </>
          ) : (
            <button disabled={busy || !base} onClick={() => void connect()}>
              Connect Dropbox
            </button>
          )}
        </div>
      </div>
      <p className="form-hint">
        Daily backups run when the app is active and online. Android schedules a
        daily connected-work due marker and uploads on the next app resume so
        browser drafts are included. Browser background execution is
        opportunistic.
      </p>
      {notice && (
        <p role="status" className="operation-message">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="backup-error">
          {error}
        </p>
      )}
      {connected && (
        <details className="backup-history">
          <summary>
            Backup history <span>({history.length})</span>
          </summary>
          {history.length ? (
            history.map((s, index) => (
              <article className="backup-snapshot" key={s.snapshotId}>
                <div>
                  <strong>
                    {index === 0 ? 'Latest · ' : ''}
                    {new Date(s.createdAt).toLocaleString()}
                  </strong>
                  <span>
                    {s.sizeBytes.toLocaleString()} bytes · {s.snapshotId}
                  </span>
                </div>
                <button
                  disabled={busy}
                  onClick={() => void restore(s.snapshotId)}
                >
                  Restore
                </button>
              </article>
            ))
          ) : (
            <p className="form-hint">No cloud snapshots are available.</p>
          )}
        </details>
      )}
    </section>
  )
}
