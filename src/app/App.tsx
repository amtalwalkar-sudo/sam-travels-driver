import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { Shift } from '../domain/shift/Shift'
import { driverOperations } from './driverOperations'

export default function App() {
  const [activeShift, setActiveShift] = useState<Shift | null>(null)
  const [odometer, setOdometer] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    let mounted = true
    driverOperations
      .getActiveShift()
      .then((shift) => {
        if (mounted) setActiveShift(shift)
      })
      .catch(() => {
        if (mounted) {
          setMessage(
            'Local storage could not be opened. Your data has not been changed.',
          )
        }
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  async function handleStartShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    setSaving(true)
    try {
      const result = await driverOperations.startShift(
        new Date().toISOString(),
        Number(odometer),
      )
      if (result.ok) {
        setActiveShift(result.shift)
        setOdometer('')
        setMessage('Shift saved on this device.')
      } else {
        setMessage(
          result.reason === 'shift-already-active'
            ? 'A shift is already active.'
            : result.reason === 'invalid-start-odometer'
              ? 'Enter a valid non-negative odometer reading.'
              : 'The start time is invalid.',
        )
      }
    } catch {
      setMessage(
        'The shift could not be saved. Your existing data has been preserved.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">SAM TRAVELS</p>
          <h1>Driver workspace</h1>
        </div>
        <span className="connection-state">
          <span className="status-dot" />
          Offline ready
        </span>
      </header>

      <section className="welcome-panel" aria-labelledby="welcome-title">
        <p className="eyebrow">DRIVER EDITION</p>
        <h2 id="welcome-title">
          {activeShift ? 'Your shift is active.' : 'Your shift starts here.'}
        </h2>
        {loading ? (
          <p>Restoring saved shift…</p>
        ) : activeShift ? (
          <div className="shift-summary">
            <strong>Active shift</strong>
            <span>Started {new Date(activeShift.startedAt).toLocaleString()}</span>
            <span>
              Start odometer: {activeShift.startOdometerKm.toLocaleString()} km
            </span>
          </div>
        ) : (
          <form className="shift-form" onSubmit={handleStartShift}>
            <label htmlFor="start-odometer">Starting odometer (km)</label>
            <input
              id="start-odometer"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.1"
              required
              value={odometer}
              onChange={(event) => setOdometer(event.target.value)}
              placeholder="Enter current odometer"
            />
            <button type="submit" disabled={saving || !odometer.trim()}>
              {saving ? 'Saving shift…' : 'Start shift'}
            </button>
          </form>
        )}
        {message && (
          <p className="operation-message" role="status">
            {message}
          </p>
        )}
        <div className="setup-note">
          <strong>Saved locally on this device</strong>
          <span>
            Starting a shift works without internet. Your shift is restored
            when you reopen the app.
          </span>
        </div>
      </section>

      <nav className="bottom-nav" aria-label="Main navigation">
        <span aria-current="page">Drive</span>
        <span>Timeline</span>
        <span>Fuel</span>
        <span>History</span>
      </nav>
    </main>
  )
}
