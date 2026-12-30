import { useEffect, useState } from 'react'

export function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [hours, minutes, seconds]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
}

/**
 * Use the wall clock once to recover elapsed time after a page/process restart,
 * then use performance.now() so network clock corrections cannot jump a live
 * timer forwards or backwards while this screen remains active.
 */
export function useDriveClock(
  stateEnteredAt?: string,
  screenActive = true,
): string {
  const [elapsedMilliseconds, setElapsedMilliseconds] = useState(0)

  useEffect(() => {
    if (!stateEnteredAt) {
      setElapsedMilliseconds(0)
      return
    }
    const enteredAt = Date.parse(stateEnteredAt)
    if (!Number.isFinite(enteredAt)) {
      setElapsedMilliseconds(0)
      return
    }

    const recoveredElapsed = Math.max(0, Date.now() - enteredAt)
    setElapsedMilliseconds(recoveredElapsed)
    // This is presentation-only work: pause React updates while Drive is
    // hidden, then recover from the persisted state timestamp on return.
    if (!screenActive) return
    const monotonicStart = window.performance.now()
    const interval = window.setInterval(() => {
      setElapsedMilliseconds(
        recoveredElapsed +
          Math.max(0, window.performance.now() - monotonicStart),
      )
    }, 1000)
    return () => window.clearInterval(interval)
  }, [stateEnteredAt, screenActive])

  return formatDuration(Math.floor(elapsedMilliseconds / 1000))
}
