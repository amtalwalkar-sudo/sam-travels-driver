import { describe, expect, it, vi } from 'vitest'
import type { DriverStateRepository } from '../ports/DriverStateRepository'
import type { Shift } from '../../domain/shift/Shift'
import { DriverOperationsEngine } from './DriverOperationsEngine'

function repository(activeShift: Shift | null = null): DriverStateRepository {
  return {
    getActiveShift: vi.fn(async () => activeShift),
    getShiftById: vi.fn(async () => null),
    saveShift: vi.fn(async () => ({
      operationId: 'operation-test' as never,
      committedAt: '2026-01-01T00:00:00.000Z',
      outcome: 'committed' as const,
    })),
  }
}

describe('DriverOperationsEngine', () => {
  it('validates and commits a shift through the repository', async () => {
    const store = repository()
    const engine = new DriverOperationsEngine(store)

    const result = await engine.startShift('2026-01-01T08:00:00.000Z', 12000)

    expect(result.ok).toBe(true)
    expect(store.saveShift).toHaveBeenCalledOnce()
    expect(store.getActiveShift).toHaveBeenCalledOnce()
  })

  it('does not start a second active shift', async () => {
    const active: Shift = {
      id: 'existing' as never,
      startedAt: '2026-01-01T08:00:00.000Z',
      startOdometerKm: 12000,
      endedAt: null,
      endOdometerKm: null,
      status: 'active',
    }
    const store = repository(active)
    const result = await new DriverOperationsEngine(store).startShift(
      '2026-01-01T09:00:00.000Z',
      12010,
    )

    expect(result).toEqual({
      ok: false,
      reason: 'shift-already-active',
    })
    expect(store.saveShift).not.toHaveBeenCalled()
  })

  it('rejects invalid odometer readings before storage', async () => {
    const store = repository()
    const result = await new DriverOperationsEngine(store).startShift(
      '2026-01-01T08:00:00.000Z',
      -1,
    )

    expect(result).toEqual({
      ok: false,
      reason: 'invalid-start-odometer',
    })
    expect(store.saveShift).not.toHaveBeenCalled()
  })
})
