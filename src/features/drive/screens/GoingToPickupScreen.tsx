import { SwipeAction } from '../../../app/components/SwipeAction'

interface Props {
  timer: string
  busy: boolean
  onArriveAtPickup: () => void
}

export function GoingToPickupScreen({ timer, busy, onArriveAtPickup }: Props) {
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
        Swipe when you have reached the passenger pickup point.
      </p>
      <span className="state-timer" aria-label="Pickup journey timer">
        {timer}
      </span>
      <SwipeAction
        label={busy ? 'Recording arrival…' : 'Swipe to Arrive at Pickup'}
        disabled={busy}
        onAction={onArriveAtPickup}
      />
    </section>
  )
}
