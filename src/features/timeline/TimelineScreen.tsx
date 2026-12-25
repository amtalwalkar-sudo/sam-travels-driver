import { useEffect, useState } from 'react'
import { driverOperations } from '../../app/driverOperations'
import DriveScreen from '../drive/DriveScreen'
import { buildTimeline, timelineToCsv } from '../../domain/timeline/Timeline'
import type { TimelineEntry } from '../../domain/timeline/Timeline'
import './timeline.css'

function formatEventTime(value: string): string {
  return new Date(value).toLocaleString([], {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function downloadCsv(entries: readonly TimelineEntry[]) {
  const blob = new Blob([timelineToCsv(entries)], {
    type: 'text/csv;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `sam-travels-timeline-${new Date()
    .toISOString()
    .slice(0, 10)}.csv`
  anchor.click()
  URL.revokeObjectURL(url)
}

export default function TimelineScreen() {
  const [entries, setEntries] = useState<TimelineEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let mounted = true
    void driverOperations
      .getTimelineSource()
      .then((source) => {
        if (mounted) setEntries(buildTimeline(source))
      })
      .catch(() => {
        if (mounted) setError('Timeline could not be loaded from this device.')
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  return (
    <>
      <div className="timeline-drive-keepalive" aria-hidden="true">
        <DriveScreen />
      </div>
      <section className="timeline-screen" aria-labelledby="timeline-title">
      <header className="timeline-heading">
        <div>
          <p className="eyebrow">OPERATIONAL HISTORY</p>
          <h2 id="timeline-title">Timeline</h2>
          <p className="timeline-intro">
            A chronological view of shifts, trips, fares, cancellations and CNG
            refills saved on this device.
          </p>
        </div>
        <button
          className="timeline-export"
          type="button"
          onClick={() => downloadCsv(entries)}
          disabled={loading || entries.length === 0}
        >
          Export CSV
        </button>
      </header>

      {loading && (
        <p className="timeline-status" role="status">
          Loading local history…
        </p>
      )}
      {!loading && error && (
        <p className="timeline-error" role="alert">
          {error}
        </p>
      )}
      {!loading && !error && entries.length === 0 && (
        <p className="timeline-empty">
          No operational history has been recorded yet.
        </p>
      )}

      {!loading && !error && entries.length > 0 && (
        <ol className="timeline-list">
          {entries.map((entry) => (
            <li
              className={`timeline-item timeline-item--${entry.type}`}
              key={entry.id}
            >
              <span className="timeline-marker" aria-hidden="true" />
              <article className="timeline-card">
                <div className="timeline-card-heading">
                  <h3>{entry.title}</h3>
                  {entry.amount !== null && (
                    <strong>₹{entry.amount.toFixed(2)}</strong>
                  )}
                </div>
                <p className="timeline-detail">{entry.detail}</p>
                <time dateTime={entry.eventAt}>
                  {formatEventTime(entry.eventAt)}
                </time>
                {entry.recordedAt && (
                  <p className="timeline-recorded">
                    Saved {formatEventTime(entry.recordedAt)}
                  </p>
                )}
              </article>
            </li>
          ))}
        </ol>
      )}
      <p className="timeline-footnote">
        Event time and save time are shown separately where the original record
        stores both. Earlier shift and trip records do not contain a separate
        save timestamp, so none is inferred.
      </p>
      </section>
    </>
  )
}
