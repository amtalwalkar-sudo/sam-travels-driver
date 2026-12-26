import { SwipeAction } from '../../../app/components/SwipeAction'

interface Props {
  timer: string
  busy: boolean
  onStartPickupLeg: () => void
}

export function IdleScreen({ timer, busy, onStartPickupLeg }: Props) {
  return (
    <section
      className="driver-state-panel"
      aria-label="Idle driver state"
      aria-live="polite"
      data-driver-state="idle"
      data-state-colour="slate"
    >
      <p className="eyebrow">CURRENT DRIVER STATE</p>
      <h3 className="driver-state-title">Idle</h3>
      <p className="driver-state-guidance">
        Shift is active. Start the next pickup when you are ready.
      </p>
      <span className="state-timer" aria-label="Idle timer">
        {timer}
      </span>
      <SwipeAction
        label={busy ? 'Starting pickup…' : 'Swipe to Go to Pickup'}
        disabled={busy}
        onAction={onStartPickupLeg}
      />
    </section>
  )
}
