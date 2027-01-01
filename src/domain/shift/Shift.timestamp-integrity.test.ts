import { describe, expect, it } from 'vitest'
import { validateShiftEnd, validateShiftStart } from './Shift'
import type { Shift } from './Shift'

const shift: Shift = {
  id: 'shift-1' as never,
  startedAt: '2026-01-01T08:00:00.000Z',
  startOdometerKm: 12000,
  endedAt: null,
  endOdometerKm: null,
  status: 'active',
  driverState: 'idle',
  stateEnteredAt: '2026-01-01T10:00:00.000Z',
  activeTripId: null,
}

describe('shift timestamp integrity', () => {
  it('rejects a new shift before the previous shift ended', () => {
    expect(
      validateShiftStart(
        '2026-01-01T09:59:59.999Z',
        12010,
        12000,
        '2026-01-01T10:00:00.000Z',
      ),
    ).toBe('start-before-previous-close')
  })

  it('allows a new shift at the previous shift end', () => {
    expect(
      validateShiftStart(
        '2026-01-01T10:00:00.000Z',
        12010,
        12000,
        '2026-01-01T10:00:00.000Z',
      ),
    ).toBeNull()
  })

  it('rejects ending before the latest driver-state transition', () => {
    expect(
      validateShiftEnd(shift, '2026-01-01T09:59:59.999Z', 12010),
    ).toBe('invalid-end-time')
  })

  it('allows ending at the latest driver-state transition', () => {
    expect(
      validateShiftEnd(shift, '2026-01-01T10:00:00.000Z', 12010),
    ).toBeNull()
  })
})
