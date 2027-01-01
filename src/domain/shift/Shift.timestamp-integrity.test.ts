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

const startBeforePreviousClose = () =>
  validateShiftStart(
    '2026-01-01T09:59:59.999Z',
    12010,
    12000,
    '2026-01-01T10:00:00.000Z',
  )
const startAtPreviousClose = () =>
  validateShiftStart(
    '2026-01-01T10:00:00.000Z',
    12010,
    12000,
    '2026-01-01T10:00:00.000Z',
  )
const endBeforeStateTransition = () =>
  validateShiftEnd(shift, '2026-01-01T09:59:59.999Z', 12010)
const endAtStateTransition = () =>
  validateShiftEnd(shift, '2026-01-01T10:00:00.000Z', 12010)

describe('shift timestamp integrity', () => {
  it('rejects overlapping shifts', () => {
    expect(startBeforePreviousClose()).toBe('start-before-previous-close')
  })

  it('allows a shift to start at the previous close', () => {
    expect(startAtPreviousClose()).toBeNull()
  })

  it('rejects ending before the latest state transition', () => {
    expect(endBeforeStateTransition()).toBe('invalid-end-time')
  })

  it('allows ending at the latest state transition', () => {
    expect(endAtStateTransition()).toBeNull()
  })
})
