import { useCallback, useEffect, useRef, useState } from 'react'
import type { BackupSnapshotSummary } from '../../application/backup/BackupPorts'
import { useBackupRuntime } from '../../runtime/BackupRuntimeContext'

export function useBackupController() {
  const runtime = useBackupRuntime()
  const [token, setToken] = useState<string | null>(null)
  const [connected, setConnected] = useState(false)
  const [sessionAvailable, setSessionAvailable] = useState(false)
  const [checkingConnection, setCheckingConnection] = useState(true)
  const [checkingRemote, setCheckingRemote] = useState(false)
  const [history, setHistory] = useState<BackupSnapshotSummary[]>([])
  const [last, setLast] = useState(() => runtime.coordinator.getLastSuccess())
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const resumeInFlight = useRef(false)

  const refresh = useCallback(
    async (sessionToken: string) => {
      const remote = await runtime.coordinator.refresh(sessionToken)
      setConnected(remote.connected)
      setHistory(remote.snapshots)
      return remote.snapshots
    },
    [runtime],
  )

  const upload = useCallback(
    async (sessionToken: string, force = false) => {
      if (!navigator.onLine || busy) return
      setBusy(true)
      setError('')
      try {
        const result = await runtime.coordinator.upload(sessionToken, force)
        if (!result) return
        setLast(result.stamp)
        setNotice(
          `Backup verified. ${result.retainedCount} snapshots retained.`,
        )
        setHistory(result.snapshots)
        setConnected(true)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Backup failed.')
      } finally {
        setBusy(false)
      }
    },
    [busy, runtime],
  )

  const finishTicket = useCallback(
    async (ticket: string) => {
      const sessionToken =
        await runtime.gateway.completeAuthorization(ticket)
      await runtime.session.save(sessionToken)
      if (runtime.session.isNative) {
        await runtime.session.scheduleDailyBackup()
      } else {
        window.history.replaceState({}, document.title, location.pathname)
      }
      setToken(sessionToken)
      setSessionAvailable(true)
      setCheckingRemote(true)
      setNotice('Dropbox connected. Verifying the cloud session…')
    },
    [runtime],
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
      if (queuedUri) {
        sessionStorage.removeItem('sam-travels:backup-oauth-callback')
      }
      const callback = new URL(queuedUri ?? location.href)
      const ticket = callback.searchParams.get('ticket')
      const callbackError = callback.searchParams.get('error')
      if (callbackError) {
        throw new Error(
          callbackError === 'different_dropbox_account'
            ? 'A different Dropbox account is already bound.'
            : 'Dropbox authorization was not completed.',
        )
      }
      if (ticket) await finishTicket(ticket)

      const savedSession = await runtime.session.get()
      if (!savedSession) {
        setToken(null)
        setSessionAvailable(false)
        setConnected(false)
        setHistory([])
        setCheckingRemote(false)
        return
      }

      setToken(savedSession)
      setSessionAvailable(true)
      setCheckingConnection(false)
      setCheckingRemote(true)
      backgroundStarted = true

      // Cloud work remains detached from initial local session recovery.
      // Keep the lock until the remote check and any scheduled upload finish.
      void (async () => {
        try {
          const due = runtime.session.isNative
            ? await (async () => {
                await runtime.session.scheduleDailyBackup()
                return runtime.session.consumeDailyBackupDue()
              })()
            : false
          const snapshots = await refresh(savedSession)
          setCheckingRemote(false)

          const hasLocalSchedule = Boolean(
            runtime.coordinator.getLastSuccess(),
          )
          if (
            snapshots.length === 0 &&
            !runtime.coordinator.isCleanResetMarked()
          ) {
            await upload(savedSession, true)
          } else if (hasLocalSchedule) {
            await upload(savedSession, due)
          }
        } catch (cause) {
          const message =
            cause instanceof Error
              ? cause.message
              : 'Backup service unavailable.'
          if (message.includes('authorization expired')) {
            await runtime.session.clear()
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
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : 'Backup service unavailable.'
      if (message.includes('authorization expired')) {
        await runtime.session.clear()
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
  }, [finishTicket, refresh, runtime, sessionAvailable, upload])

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
      await runtime.gateway.checkHealth()
      const authorizationUrl = await runtime.gateway.startAuthorization(
        runtime.session.isNative ? 'android' : 'pwa',
      )
      location.assign(authorizationUrl)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Connection failed.')
      setBusy(false)
    }
  }

  async function disconnect() {
    if (!token || !confirm('Disconnect Dropbox?')) return
    setBusy(true)
    try {
      await runtime.gateway.disconnect(token)
      await runtime.session.clear()
      setToken(null)
      setSessionAvailable(false)
      setConnected(false)
      setHistory([])
      setNotice('Dropbox disconnected.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Disconnect failed.')
    } finally {
      setBusy(false)
    }
  }

  async function resetTestData() {
    if (!token || busy || runtime.environment !== 'test') return
    const confirmation = window.prompt(
      'This permanently removes local Test records from this device only. Dropbox stays connected and all cloud backup snapshots are preserved. Type RESET to continue.',
    )
    if (confirmation !== 'RESET') return
    setLast(null)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await runtime.coordinator.resetLocalTestData()
      const snapshots = await refresh(token)
      setNotice(
        `Local Test data cleared and verified. ${snapshots.length} Dropbox snapshots preserved. Dropbox remains connected.`,
      )
    } catch (cause) {
      setError(
        cause instanceof Error
          ? `Local Test reset incomplete: ${cause.message}. Local data may already be cleared; Dropbox snapshots were not intentionally changed.`
          : 'Reset incomplete. Check local and Dropbox storage before testing.',
      )
      try {
        await refresh(token)
      } catch {
        // Preserve the original reset error.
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
      const snapshot = await runtime.coordinator.prepareRestore(token, id)
      const createdAt = new Date(
        snapshot.manifest.createdAt,
      ).toLocaleString()
      const platform = snapshot.manifest.platform.toUpperCase()
      if (
        !confirm(
          `Restore verified backup from ${createdAt} (${platform})? This replaces the data on this device. A safety copy will be made first.`,
        )
      ) {
        return
      }
      const restoredId = await runtime.coordinator.restore(snapshot)
      setLast(runtime.coordinator.getLastSuccess())
      setNotice(
        `Restore verified: ${restoredId}. Local data was safely replaced.`,
      )
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Restore failed; local data was protected.',
      )
    } finally {
      setBusy(false)
    }
  }

  return {
    token,
    connected,
    sessionAvailable,
    checkingConnection,
    checkingRemote,
    history,
    last,
    busy,
    notice,
    error,
    base: runtime.gateway.baseUrl,
    environment: runtime.environment,
    upload,
    connect,
    disconnect,
    resetTestData,
    restore,
  }
}
