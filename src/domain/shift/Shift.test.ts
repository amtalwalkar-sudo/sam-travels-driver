import { describe, expect, it } from 'vitest'
import { entityIdFrom } from '../shared/EntityId'
import { validateShiftEnd, validateShiftStart, type Shift } from './Shift'

describe('shift validation', () => {
  it('accepts a valid shift start', () => {
    expect(validateShiftStart('2026-12-25T04:00:00.000Z', 12000)).toBeNull()
  })

  it('rejects a negative start odometer', () => {
    expect(validateShiftStart('2026-12-25T04:00:00.000Z', -1)).toBe(
      'invalid-start-odometer',
    )
  })

  it('rejects an end odometer below the start reading', () => {
    const shift: Shift = {
      id: entityIdFrom('shift-1'),
      startedAt: '2026-12-25T04:00:00.000Z',
      startOdometerKm: 12000,
      endedAt: null,
      endOdometerKm: null,
      status: 'active',
    }

    expect(validateShiftEnd(shift, '2026-12-25T12:00:00.000Z', 11999)).toBe(
      'end-odometer-before-start',
    )
  })

  it('rejects an end time before the shift start', () => {
    const shift: Shift = {
      id: entityIdFrom('shift-1'),
      startedAt: '2026-12-25T04:00:00.000Z',
      startOdometerKm: 12000,
      endedAt: null,
      endOdometerKm: null,
      status: 'active',
    }

    expect(validateShiftEnd(shift, '2026-12-25T03:00:00.000Z', 12010)).toBe(
      'end-before-start',
    )
  })
})
