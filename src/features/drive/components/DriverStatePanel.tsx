import type { Shift } from '../../../domain/shift/Shift'
import { SwipeAction } from '../../../app/components/SwipeAction'

interface Props {
  shift: Shift
  timer: string
  tripBusy: boolean
  onArriveAtPickup: () => void
  onStartTrip: () => void
  onEndTrip: () => void
  onRequestCancellation: () => void
}

const stateDetails: Record<
  Shift['driverState'],
  { title: string; guidance: string; colour: string }
> = {
  'going-to-pickup': {
    title: 'Going to Pickup',
    guidance: 'You are on your way to the next pickup.',
    colour: 'blue',
  },
  'at-pickup': {
    title: 'At Pickup',
    guidance:
      'Waiting at the pickup point. Start the trip when the passenger boards.',
    colour: 'amber',
  },
  'passenger-onboard': {
    title: 'Passenger Trip',
    guidance: 'Passenger trip is in progress.',
    colour: 'green',
  },
  'fare-pending': {
    title: 'Fare Entry',
    guidance: 'Complete the fare form to begin the next pickup leg.',
    colour: 'amber',
  },
}

export function DriverStatePanel({
  shift,
  timer,
  tripBusy,
  onArriveAtPickup,
  onStartTrip,
  onEndTrip,
  onRequestCancellation,
}: Props) {
  let action = null
  if (shift.driverState === 'going-to-pickup') {
    action = (
      <SwipeAction
        label={tripBusy ? 'Confirming arrival…' : 'Swipe when you arrive'}
        disabled={tripBusy}
        onAction={onArriveAtPickup}
      />
    )
  } else if (shift.driverState === 'at-pickup') {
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
  } else if (shift.driverState === 'passenger-onboard') {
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
      data-state-colour={stateDetails[shift.driverState].colour}
    >
      <p className="eyebrow">CURRENT DRIVER STATE</p>
      <h3 className="driver-state-title">
        {stateDetails[shift.driverState].title}
      </h3>
      <p className="driver-state-guidance">
        {stateDetails[shift.driverState].guidance}
      </p>
      <span className="state-timer" aria-label="Time in current state">
        {timer}
      </span>
      {action}
    </section>
  )
}
