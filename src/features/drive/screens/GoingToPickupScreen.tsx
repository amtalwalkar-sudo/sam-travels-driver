import { SwipeAction } from '../../../app/components/SwipeAction'

interface Props {
  timer: string
  busy: boolean
  onStartTrip: () => void
  onRequestCancellation: () => void
}

export function GoingToPickupScreen({
  timer,
  busy,
  onStartTrip,
  onRequestCancellation,
}: Props) {
  return (
    <section
      className="driver-state-panel"
      aria-label="Going to Pickup screen"
      aria-live="polite"
      data-driver-state="going-to-pickup"
      data-state-colour="blue"
    >
      <p className="eyebrow">CURRENT DRIVER STATE</p>
      <h3 className="driver-state-title">Going to Pickup</h3>
      <p className="driver-state-guidance">
        Swipe when the passenger boards and the ride is ready to begin.
      </p>
      <span className="state-timer" aria-label="Pickup journey timer">
        {timer}
      </span>
      <SwipeAction
        label={busy ? 'Starting ride…' : 'Swipe to Start Ride'}
        disabled={busy}
        onAction={onStartTrip}
      />
      <button
        type="button"
        className="secondary-button"
        disabled={busy}
        onClick={onRequestCancellation}
      >
        Cancel pickup
      </button>
    </section>
  )
}
