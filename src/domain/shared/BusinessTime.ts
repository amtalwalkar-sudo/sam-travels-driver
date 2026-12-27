/** Business calendar configuration for Sam Travels Driver Edition. */
export const BUSINESS_TIME_ZONE = 'Asia/Kolkata' as const
export const BUSINESS_TIME_ZONE_OFFSET = '+05:30' as const
export const SHIFT_BOUNDARY_LOCAL_HOUR = 4

const dateTimeParts = (value: Date) => {
  if (!Number.isFinite(value.getTime())) {
    throw new RangeError('A valid date is required.')
  }
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BUSINESS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? ''
  return {
    year: part('year'),
    month: part('month'),
    day: part('day'),
    hour: part('hour'),
    minute: part('minute'),
    second: part('second'),
  }
}

/** Format an instant as an IST-native ISO 8601 timestamp. */
export function formatBusinessTimestamp(value: Date = new Date()): string {
  const parts = dateTimeParts(value)
  const milliseconds = String(value.getUTCMilliseconds()).padStart(3, '0')
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.${milliseconds}${BUSINESS_TIME_ZONE_OFFSET}`
}

/** Format an instant for an HTML datetime-local control in business time. */
export function formatBusinessDateTimeInput(value: Date = new Date()): string {
  const parts = dateTimeParts(value)
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
}

/**
 * Parse an HTML datetime-local value as Asia/Kolkata, independent of the
 * Android device's currently selected timezone.
 */
export function parseBusinessDateTimeInput(value: string): Date | null {
  const [dateValue, timeValue, extraValue] = value.split('T')
  if (!dateValue || !timeValue || extraValue !== undefined) return null

  const dateParts = dateValue.split('-')
  const timeParts = timeValue.split(':')
  const secondParts = (timeParts[2] ?? '0').split('.')
  const numericParts = [
    ...dateParts,
    ...timeParts.slice(0, 2),
    ...secondParts,
  ]
  const isDigits = (part: string) =>
    part.length > 0 &&
    [...part].every(
      (character) => character >= '0' && character <= '9',
    )

  if (
    dateParts.length !== 3 ||
    timeParts.length < 2 ||
    timeParts.length > 3 ||
    secondParts.length > 2 ||
    (secondParts[1]?.length ?? 0) > 3 ||
    !numericParts.every(isDigits)
  ) {
    return null
  }

  const year = Number(dateParts[0])
  const month = Number(dateParts[1])
  const day = Number(dateParts[2])
  const hour = Number(timeParts[0])
  const minute = Number(timeParts[1])
  const second = Number(secondParts[0])
  const millisecond = Number((secondParts[1] ?? '').padEnd(3, '0') || '0')

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null
  }

  const instant = new Date(
    Date.UTC(year, month - 1, day, hour - 5, minute - 30, second, millisecond),
  )
  if (formatBusinessDateTimeInput(instant) !== value.slice(0, 16)) {
    return null
  }
  return instant
}
