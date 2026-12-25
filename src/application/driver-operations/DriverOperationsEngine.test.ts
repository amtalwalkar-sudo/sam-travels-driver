import { describe, expect, it, vi } from 'vitest'
import type { DriverStateRepository } from '../ports/DriverStateRepository'
import type { Shift } from '../../domain/shift/Shift'
import { DriverOperationsEngine } from './DriverOperationsEngine'

function repository(
  activeShift: Shift | null = null,
  latestCompletedShift: Shift | null = null,
): DriverStateRepository {
  return {
    getActiveShift: vi.fn(async () => activeShift),
    getLatestCompletedShift: vi.fn(async () => latestCompletedShift),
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

  it('returns the most recent completed shift for odometer prefill', async () => {
    const completed: Shift = {
      id: 'previous' as never,
      startedAt: '2026-01-01T08:00:00.000Z',
      startOdometerKm: 12000,
      endedAt: '2026-01-01T18:00:00.000Z',
      endOdometerKm: 12150,
      status: 'completed',
    }
    const store = repository(null, completed)

    await expect(
      new DriverOperationsEngine(store).getLatestCompletedShift(),
    ).resolves.toEqual(completed)
  })

  it('ends an active shift with a valid closing odometer', async () => {
    const active: Shift = {
      id: 'active' as never,
      startedAt: '2026-01-01T08:00:00.000Z',
      startOdometerKm: 12000,
      endedAt: null,
      endOdometerKm: null,
      status: 'active',
    }
    const store = repository(active)
    const result = await new DriverOperationsEngine(store).endShift(
      '2026-01-01T18:00:00.000Z',
      12150,
    )

    expect(result.ok).toBe(true)
    expect(store.saveShift).toHaveBeenCalledOnce()
    expect(store.saveShift).toHaveBeenCalledWith(
      expect.objectContaining({
        id: active.id,
        status: 'completed',
        endOdometerKm: 12150,
      }),
      expect.any(String),
    )
  })

  it('does not complete a shift with an invalid closing odometer', async () => {
    const active: Shift = {
      id: 'active' as never,
      startedAt: '2026-01-01T08:00:00.000Z',
      startOdometerKm: 12000,
      endedAt: null,
      endOdometerKm: null,
      status: 'active',
    }
    const store = repository(active)
    const result = await new DriverOperationsEngine(store).endShift(
      '2026-01-01T18:00:00.000Z',
      11999,
    )

    expect(result).toEqual({
      ok: false,
      reason: 'end-odometer-before-start',
    })
    expect(store.saveShift).not.toHaveBeenCalled()
  })

  it('does not complete a shift when no shift is active', async () => {
    const store = repository()
    const result = await new DriverOperationsEngine(store).endShift(
      '2026-01-01T18:00:00.000Z',
      12150,
    )

    expect(result).toEqual({
      ok: false,
      reason: 'shift-not-active',
    })
    expect(store.saveShift).not.toHaveBeenCalled()
  })
})
