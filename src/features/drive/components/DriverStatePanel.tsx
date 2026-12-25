import type { ReactNode } from 'react'
import type { Shift } from '../../../domain/shift/Shift'
import { SwipeAction } from '../../../app/components/SwipeAction'
interface Props {
  shift: Shift
  timer: string
  tripBusy: boolean
  pendingFareEndedAt?: string | null
  onStartTrip: () => void
  onEndTrip: () => void
  onRequestCancellation: () => void
}
export function DriverStatePanel({
  shift,
  timer,
  tripBusy,
  pendingFareEndedAt,
  onStartTrip,
  onEndTrip,
  onRequestCancellation,
}: Props) {
  const stateLabel: Record<Shift['driverState'], string> = {
    'going-to-pickup': 'Going to Pickup',
    'passenger-onboard': 'Start Trip',
    'fare-pending': 'Fare Entry Required',
  }
  let action: ReactNode = null
  if (shift.driverState === 'going-to-pickup')
    action = (
      <>
        <SwipeAction
          label={tripBusy ? 'Please wait…' : 'Swipe right to Start Trip'}
          onAction={onStartTrip}
        />
        <button
          type="button"
          className="secondary-button"
          disabled={tripBusy}
          onClick={onRequestCancellation}
        >
          Cancel pickup
        </button>
      </>
    )
  if (shift.driverState === 'passenger-onboard')
    action = (
      <SwipeAction
        label={tripBusy ? 'Please wait…' : 'Swipe right to End Trip'}
        onAction={onEndTrip}
      />
    )
  return (
    <div className="driver-state-panel">
      <p className="eyebrow">CURRENT DRIVER STATE</p>
      <strong>{stateLabel[shift.driverState]}</strong>
      {shift.driverState !== 'fare-pending' && (
        <span className="state-timer" aria-live="off">
          {timer}
        </span>
      )}
      {action}
      {shift.driverState === 'fare-pending' && (
        <span>
          Trip ended at{' '}
          {pendingFareEndedAt
            ? new Date(pendingFareEndedAt).toLocaleTimeString()
            : 'the saved trip end time'}
          . Submit the fare to begin the next pickup leg.
        </span>
      )}
    </div>
  )
}
