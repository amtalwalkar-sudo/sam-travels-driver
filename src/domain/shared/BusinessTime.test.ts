import { describe, expect, it } from 'vitest'
import {
  formatBusinessDateTimeInput,
  formatBusinessTimestamp,
  parseBusinessDateTimeInput,
} from './BusinessTime'

describe('business time', () => {
  it('formats timestamps with the fixed India offset', () => {
    expect(formatBusinessTimestamp(new Date('2026-12-27T04:05:06.007Z'))).toBe(
      '2026-12-27T09:35:06.007+05:30',
    )
  })

  it('formats and parses datetime-local values in India time regardless of device timezone', () => {
    const instant = new Date('2026-12-27T04:05:00.000Z')
    const localValue = formatBusinessDateTimeInput(instant)
    expect(localValue).toBe('2026-12-27T09:35')
    expect(parseBusinessDateTimeInput(localValue)?.toISOString()).toBe(
      '2026-12-27T04:05:00.000Z',
    )
  })

  it('rejects invalid business-local date values', () => {
    expect(parseBusinessDateTimeInput('2026-02-30T09:35')).toBeNull()
    expect(parseBusinessDateTimeInput('not-a-date')).toBeNull()
  })
})
