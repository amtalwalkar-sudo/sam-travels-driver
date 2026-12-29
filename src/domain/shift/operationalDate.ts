/**
 * Returns the driver's business date. The local calendar day rolls over at
 * 04:00; this never ends or splits an active shift.
 */
export function getOperationalDate(value: Date): string {
  const operational = new Date(value.getTime())
  if (operational.getHours() < 4) {
    operational.setDate(operational.getDate() - 1)
  }
  const year = operational.getFullYear()
  const month = String(operational.getMonth() + 1).padStart(2, '0')
  const day = String(operational.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
