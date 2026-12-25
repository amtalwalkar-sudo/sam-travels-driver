import type { DriverStateRepository } from '../ports/DriverStateRepository'
import type { Shift } from '../../domain/shift/Shift'
import { validateShiftStart } from '../../domain/shift/Shift'
import { createEntityId } from '../../domain/shared/EntityId'
import { createOperationId } from '../shared/OperationId'

export type StartShiftResult =
  | { ok: true; shift: Shift; outcome: 'started' }
  | {
      ok: false
      reason:
        | 'shift-already-active'
        | 'invalid-start-time'
        | 'invalid-start-odometer'
    }

/**
 * Central authority for driver operational workflows.
 * Interfaces call this engine; they do not implement operational rules or write to storage.
 */
export class DriverOperationsEngine {
  constructor(private readonly repository: DriverStateRepository) {}

  getActiveShift(): Promise<Shift | null> {
    return this.repository.getActiveShift()
  }

  async startShift(
    startedAt: string,
    startOdometerKm: number,
  ): Promise<StartShiftResult> {
    const validation = validateShiftStart(startedAt, startOdometerKm)
    if (validation === 'invalid-start-time') {
      return { ok: false, reason: validation }
    }
    if (validation === 'invalid-start-odometer') {
      return { ok: false, reason: validation }
    }

    const activeShift = await this.repository.getActiveShift()
    if (activeShift) return { ok: false, reason: 'shift-already-active' }

    const shift: Shift = {
      id: createEntityId(),
      startedAt,
      startOdometerKm,
      endedAt: null,
      endOdometerKm: null,
      status: 'active',
    }
    await this.repository.saveShift(shift, createOperationId())
    return { ok: true, shift, outcome: 'started' }
  }
}
