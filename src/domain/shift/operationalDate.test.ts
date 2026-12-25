import { describe, expect, it } from 'vitest'
import { getOperationalDate } from './operationalDate'

describe('04:00 operational date boundary', () => {
  it('assigns times before 04:00 to the previous business date', () => {
    expect(getOperationalDate(new Date(2026, 11, 26, 3, 59, 59))).toBe(
      '2026-12-25',
    )
  })

  it('starts the new operational date exactly at 04:00', () => {
    expect(getOperationalDate(new Date(2026, 11, 26, 4, 0, 0))).toBe(
      '2026-12-26',
    )
  })

  it('keeps midnight in the previous operational date', () => {
    expect(getOperationalDate(new Date(2026, 11, 26, 0, 0, 0))).toBe(
      '2026-12-25',
    )
  })

  it('does not mutate the supplied date', () => {
    const value = new Date(2026, 11, 26, 3, 0, 0)
    const before = value.getTime()
    getOperationalDate(value)
    expect(value.getTime()).toBe(before)
  })
})
