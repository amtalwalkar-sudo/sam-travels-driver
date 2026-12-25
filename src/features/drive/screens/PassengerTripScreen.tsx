import { SwipeAction } from '../../../app/components/SwipeAction'

interface Props {
  timer: string
  busy: boolean
  onEndTrip: () => void
}

export function PassengerTripScreen({ timer, busy, onEndTrip }: Props) {
  return (
    <section
      className="driver-state-panel"
      aria-label="Passenger Trip screen"
      aria-live="polite"
      data-driver-state="passenger-onboard"
      data-state-colour="green"
    >
      <p className="eyebrow">CURRENT DRIVER STATE</p>
      <h3 className="driver-state-title">Passenger Trip</h3>
      <p className="driver-state-guidance">
        Passenger trip is in progress.
      </p>
      <span className="state-timer" aria-label="Passenger trip timer">
        {timer}
      </span>
      <SwipeAction
        label={busy ? 'Ending trip…' : 'Swipe to End Trip'}
        disabled={busy}
        onAction={onEndTrip}
      />
    </section>
  )
}
