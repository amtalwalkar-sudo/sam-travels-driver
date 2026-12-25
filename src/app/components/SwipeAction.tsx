import { useRef } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

interface SwipeActionProps {
  label: string
  onAction: () => void
}

export function SwipeAction({ label, onAction }: SwipeActionProps) {
  const startX = useRef<number | null>(null)
  const pointerGesture = useRef(false)

  function handlePointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    startX.current = event.clientX
    pointerGesture.current = false
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    if (startX.current === null) return
    const distance = event.clientX - startX.current
    startX.current = null
    pointerGesture.current = true
    if (distance > 80 || Math.abs(distance) < 10) onAction()
  }

  function handleClick() {
    if (pointerGesture.current) {
      pointerGesture.current = false
      return
    }
    onAction()
  }

  return (
    <button
      className="swipe-action"
      type="button"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        startX.current = null
        pointerGesture.current = false
      }}
      onClick={handleClick}
    >
      <span className="swipe-action-handle" aria-hidden="true">
        ⇢
      </span>
      <span>{label}</span>
    </button>
  )
}
