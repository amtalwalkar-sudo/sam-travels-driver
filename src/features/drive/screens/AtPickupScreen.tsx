import { SwipeAction } from '../../../app/components/SwipeAction'

interface Props {
  timer: string
  busy: boolean
  onStartTrip: () => void
  onRequestCancellation: () => void
}

export function AtPickupScreen({
  timer,
  busy,
  onStartTrip,
  onRequestCancellation,
}: Props) {
  return (
    <section
      className="driver-state-panel"
      aria-label="At Pickup screen"
      aria-live="polite"
      data-driver-state="at-pickup"
      data-state-colour="amber"
    >
      <p className="eyebrow">CURRENT DRIVER STATE</p>
      <h3 className="driver-state-title">At Pickup</h3>
      <p className="driver-state-guidance">
        Waiting at the pickup point. Start the trip when the passenger boards.
      </p>
      <span className="state-timer" aria-label="Pickup waiting timer">
        {timer}
      </span>
      <SwipeAction
        label={busy ? 'Starting trip…' : 'Swipe to Start Trip'}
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
