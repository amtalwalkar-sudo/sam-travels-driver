import { useEffect, useState } from 'react'
import { driverOperations } from '../../app/driverOperations'
import { buildTimeline, timelineToCsv } from '../../domain/timeline/Timeline'
import { applyCorrections } from '../../domain/corrections/Correction'
import type {
  CorrectionField,
  CorrectionTargetType,
  OperationalCorrection,
} from '../../domain/corrections/Correction'
import type { TimelineSource } from '../../domain/timeline/Timeline'
import type { EntityId } from '../../domain/shared/EntityId'
import CorrectionEntryForm from './CorrectionEntryForm'
import type { CorrectionFieldOption } from './CorrectionEntryForm'
import type { TimelineEntry } from '../../domain/timeline/Timeline'
import DriveScreen from '../drive/DriveScreen'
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
  const blob = new Blob(['\\uFEFF', timelineToCsv(entries)], {
    type: 'text/csv;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `sam-travels-timeline-${new Date().toISOString().slice(0, 10)}.csv`
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

interface SelectedCorrectionTarget {
  targetType: CorrectionTargetType
  targetId: EntityId
  fields: CorrectionFieldOption[]
}

const correctionErrorMessages: Record<string, string> = {
  'correction-reason-required': 'Enter a reason for this correction.',
  'correction-reason-too-long':
    'Keep the correction reason under 500 characters.',
  'correction-recorded-before-target':
    'A correction cannot be dated before the original record was saved.',
  'invalid-correction-time': 'The correction timestamp is invalid.',
  'invalid-correction-value': 'The corrected value is not valid.',
  'correction-field-not-supported': 'That field cannot be corrected.',
  'correction-target-not-found': 'The original record could not be found.',
  'correction-stale-value':
    'This record changed. Refresh the timeline and try again.',
  'correction-persistence-failed':
    'The correction could not be saved on this device. Your original record is unchanged.',
}

export default function TimelineScreen() {
  const [entries, setEntries] = useState<TimelineEntry[]>([])
  const [source, setSource] = useState<TimelineSource | null>(null)
  const [corrections, setCorrections] = useState<OperationalCorrection[]>([])
  const [selectedTarget, setSelectedTarget] =
    useState<SelectedCorrectionTarget | null>(null)
  const [savingCorrection, setSavingCorrection] = useState(false)
  const [correctionError, setCorrectionError] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)

  useEffect(() => {
    let mounted = true
    setLoading(true)
    setError('')
    void Promise.all([
      driverOperations.getTimelineSource(),
      driverOperations.getTimelineCorrections(),
    ])
      .then(([nextSource, nextCorrections]) => {
        if (mounted) {
          setSource(nextSource)
          setCorrections(nextCorrections)
          setEntries(buildTimeline(nextSource, nextCorrections))
        }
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
  }, [refreshVersion])

  const effectiveSource = source ? applyCorrections(source, corrections) : null

  function correctionTargetFor(
    entry: TimelineEntry,
  ): SelectedCorrectionTarget | null {
    if (!effectiveSource) return null
    if (entry.type === 'fare-submitted') {
      const targetId = entry.id.slice('fare-submitted:'.length)
      const trip = effectiveSource.trips.find((item) => item.id === targetId)
      if (!trip) return null
      const fields: CorrectionFieldOption[] = [
        {
          field: 'fareAmount',
          label: 'Fare (₹)',
          currentValue: trip.fareAmount ?? 0,
        },
        {
          field: 'tollAmount',
          label: 'Toll (₹)',
          currentValue: trip.tollAmount ?? 0,
        },
        {
          field: 'parkingAmount',
          label: 'Parking (₹)',
          currentValue: trip.parkingAmount ?? 0,
        },
      ]
      return { targetType: 'trip', targetId: trip.id, fields }
    }
    if (entry.type === 'cancellation') {
      const targetId = entry.id.slice('cancellation:'.length)
      const cancellation = effectiveSource.cancellations.find(
        (item) => item.id === targetId,
      )
      if (!cancellation) return null
      return {
        targetType: 'cancellation',
        targetId: cancellation.id,
        fields: [
          {
            field: 'feeAmount',
            label: 'Cancellation fee (₹)',
            currentValue: cancellation.feeAmount,
          },
        ],
      }
    }
    if (entry.type === 'fuel') {
      const targetId = entry.id.slice('fuel:'.length)
      const fuel = effectiveSource.fuelEntries.find(
        (item) => item.id === targetId,
      )
      if (!fuel) return null
      return {
        targetType: 'fuel',
        targetId: fuel.id,
        fields: [
          {
            field: 'totalAmount',
            label: 'Refill amount (₹)',
            currentValue: fuel.totalAmount,
          },
          {
            field: 'pricePerKg',
            label: 'Price per kg (₹)',
            currentValue: fuel.pricePerKg,
          },
          {
            field: 'odometerKm',
            label: 'Odometer (km)',
            currentValue: fuel.odometerKm,
          },
        ],
      }
    }
    return null
  }

  async function saveCorrection(input: {
    field: CorrectionField
    previousValue: number
    correctedValue: number
    reason: string
  }) {
    if (!selectedTarget) return
    setSavingCorrection(true)
    setCorrectionError('')
    const result = await driverOperations.recordCorrection(
      {
        targetType: selectedTarget.targetType,
        targetId: selectedTarget.targetId,
        field: input.field,
        previousValue: input.previousValue,
        correctedValue: input.correctedValue,
        reason: input.reason,
      },
      new Date().toISOString(),
    )
    if (result.ok) {
      setSelectedTarget(null)
      setRefreshVersion((version) => version + 1)
    } else {
      setCorrectionError(
        correctionErrorMessages[result.reason] ??
          'The correction could not be saved.',
      )
    }
    setSavingCorrection(false)
  }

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
              A chronological view of shifts, trips, fares, cancellations and
              CNG refills saved on this device.
            </p>
          </div>
          <div className="timeline-actions">
            <button
              className="timeline-refresh"
              type="button"
              onClick={() => setRefreshVersion((version) => version + 1)}
              disabled={loading}
            >
              Refresh
            </button>
            <button
              className="timeline-export"
              type="button"
              onClick={() => downloadCsv(entries)}
              disabled={loading || entries.length === 0}
            >
              Export CSV
            </button>
          </div>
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

        {selectedTarget && (
          <CorrectionEntryForm
            key={`${selectedTarget.targetType}:${selectedTarget.targetId}`}
            targetType={selectedTarget.targetType}
            targetId={selectedTarget.targetId}
            fields={selectedTarget.fields}
            saving={savingCorrection}
            error={correctionError}
            onSave={saveCorrection}
            onCancel={() => {
              if (!savingCorrection) {
                setSelectedTarget(null)
                setCorrectionError('')
              }
            }}
          />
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
                  {correctionTargetFor(entry) && (
                    <button
                      className="timeline-correct"
                      type="button"
                      onClick={() => {
                        setSelectedTarget(correctionTargetFor(entry))
                        setCorrectionError('')
                      }}
                    >
                      Correct record
                    </button>
                  )}
                </article>
              </li>
            ))}
          </ol>
        )}
        <p className="timeline-footnote">
          Event time and save time are shown separately where the original
          record stores both. Earlier shift and trip records do not contain a
          separate save timestamp, so none is inferred.
        </p>
      </section>
    </>
  )
}
