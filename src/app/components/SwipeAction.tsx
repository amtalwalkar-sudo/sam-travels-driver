import { useRef, useState } from 'react'
import type { MouseEvent, PointerEvent as ReactPointerEvent } from 'react'

interface SwipeActionProps {
  label: string
  onAction: () => void
  disabled?: boolean
}

export function getSwipeProgress(distance: number, travel: number): number {
  if (travel <= 0) return 0
  return Math.max(0, Math.min(1, distance / travel))
}

export function SwipeAction({
  label,
  onAction,
  disabled = false,
}: SwipeActionProps) {
  const [progress, setProgress] = useState(0)
  const startX = useRef<number | null>(null)
  const travel = useRef(0)
  const activePointer = useRef<number | null>(null)

  function reset() {
    startX.current = null
    activePointer.current = null
    setProgress(0)
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (disabled || !event.isPrimary || event.button !== 0) return
    const width = event.currentTarget.getBoundingClientRect().width
    startX.current = event.clientX
    travel.current = Math.max(1, width - 76)
    activePointer.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    if (startX.current === null || activePointer.current !== event.pointerId) {
      return
    }
    const distance = Math.max(0, event.clientX - startX.current)
    setProgress(getSwipeProgress(distance, travel.current))
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    if (startX.current === null || activePointer.current !== event.pointerId) {
      return
    }
    const distance = Math.max(0, event.clientX - startX.current)
    const completed = getSwipeProgress(distance, travel.current) >= 0.62
    reset()
    if (completed && !disabled) onAction()
  }

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    // Preserve keyboard and assistive-technology activation without letting
    // an ordinary pointer tap bypass the deliberate swipe gesture.
    if (event.detail === 0 && !disabled) onAction()
  }

  return (
    <button
      className="swipe-action"
      type="button"
      aria-label={label}
      disabled={disabled}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={reset}
      onLostPointerCapture={reset}
      onClick={handleClick}
    >
      <span
        className="swipe-action-track"
        aria-hidden="true"
        style={{ transform: `translateX(${progress * travel.current}px)` }}
      >
        ⇢
      </span>
      <span className="swipe-action-label">{label}</span>
      <span className="swipe-action-hint" aria-hidden="true">
        {progress > 0 ? 'KEEP SLIDING' : 'SWIPE'}
      </span>
    </button>
  )
}
