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
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(
      value,
    )
  if (!match) return null

  const [
    ,
    yearText,
    monthText,
    dayText,
    hourText,
    minuteText,
    secondText = '0',
    millisecondText = '0',
  ] = match
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const hour = Number(hourText)
  const minute = Number(minuteText)
  const second = Number(secondText)
  const millisecond = Number(millisecondText.padEnd(3, '0'))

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
    Date.UTC(
      year,
      month - 1,
      day,
      hour - 5,
      minute - 30,
      second,
      millisecond,
    ),
  )
  if (formatBusinessDateTimeInput(instant) !== value.slice(0, 16)) {
    return null
  }
  return instant
}
