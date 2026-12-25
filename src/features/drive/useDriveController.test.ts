import { describe, expect, it } from 'vitest'
import { formatDuration } from './useDriveController'
describe('Drive controller formatting', () => {
  it('formats elapsed state time as a stable HH:MM:SS value', () => {
    expect(formatDuration(0)).toBe('00:00:00')
    expect(formatDuration(3661)).toBe('01:01:01')
    expect(formatDuration(86400)).toBe('24:00:00')
  })
})
