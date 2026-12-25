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

const stateDetails: Record<
  Shift['driverState'],
  { title: string; guidance: string }
> = {
  'going-to-pickup': {
    title: 'Going to Pickup',
    guidance: 'You are on your way to the next pickup.',
  },
  'passenger-onboard': {
    title: 'Passenger On Board',
    guidance: 'Passenger trip is in progress.',
  },
  'fare-pending': {
    title: 'Fare Entry Required',
    guidance: 'Submit this fare to begin your next pickup leg.',
  },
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
  let action: ReactNode = null
  if (shift.driverState === 'going-to-pickup') {
    action = (
      <>
        <SwipeAction
          label={tripBusy ? 'Starting trip…' : 'Swipe to Start Trip'}
          disabled={tripBusy}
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
  }
  if (shift.driverState === 'passenger-onboard') {
    action = (
      <SwipeAction
        label={tripBusy ? 'Ending trip…' : 'Swipe to End Trip'}
        disabled={tripBusy}
        onAction={onEndTrip}
      />
    )
  }

  return (
    <section
      className="driver-state-panel"
      aria-label="Current driver state"
      aria-live="polite"
      data-driver-state={shift.driverState}
    >
      <p className="eyebrow">CURRENT DRIVER STATE</p>
      <h3 className="driver-state-title">
        {stateDetails[shift.driverState].title}
      </h3>
      <p className="driver-state-guidance">
        {stateDetails[shift.driverState].guidance}
      </p>
      {shift.driverState !== 'fare-pending' && (
        <span className="state-timer" aria-label="Time in current state">
          {timer}
        </span>
      )}
      {action}
      {shift.driverState === 'fare-pending' && (
        <span className="fare-pending-detail">
          Trip ended at{' '}
          {pendingFareEndedAt
            ? new Date(pendingFareEndedAt).toLocaleTimeString()
            : 'the saved trip end time'}
          . Submit the fare to begin the next pickup leg.
        </span>
      )}
    </section>
  )
}
