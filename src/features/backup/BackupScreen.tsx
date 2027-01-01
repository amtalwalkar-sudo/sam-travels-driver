import { useBackupController } from './useBackupController'
import './backup.css'

export default function BackupScreen() {
  const {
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
    base,
    environment: APP_ENVIRONMENT,
    upload,
    connect,
    disconnect,
    resetTestData,
    restore,
  } = useBackupController()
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
