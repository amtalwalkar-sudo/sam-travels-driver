import { useEffect, useState } from 'react'

export function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [hours, minutes, seconds]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
}

export function useDriveClock(stateEnteredAt?: string): string {
  const [clock, setClock] = useState(() => Date.now())

  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [])

  if (!stateEnteredAt) return formatDuration(0)
  const elapsed = Math.max(
    0,
    Math.floor((clock - Date.parse(stateEnteredAt)) / 1000),
  )
  return formatDuration(elapsed)
}
