import { describe, expect, it, vi } from 'vitest'
import type { DriverStateRepository } from '../ports/DriverStateRepository'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import { DriverOperationsEngine } from './DriverOperationsEngine'

const pendingShift: Shift = {
  id: 'shift-failure-test' as never,
  startedAt: '2026-12-25T08:00:00.000Z',
  startOdometerKm: 12000,
  endedAt: null,
  endOdometerKm: null,
  status: 'active',
  driverState: 'fare-pending',
  stateEnteredAt: '2026-12-25T09:00:00.000Z',
  activeTripId: 'trip-failure-test' as never,
}

const pendingTrip: Trip = {
  id: 'trip-failure-test' as never,
  shiftId: pendingShift.id,
  pickupLegStartedAt: '2026-12-25T08:00:00.000Z',
  passengerStartedAt: '2026-12-25T08:20:00.000Z',
  endedAt: '2026-12-25T09:00:00.000Z',
  status: 'awaiting-fare',
  fareAmount: null,
  tollAmount: null,
  parkingAmount: null,
  fareSubmittedAt: null,
}

const receipt = {
  operationId: 'operation-failure-test' as never,
  committedAt: '2026-12-25T09:00:00.000Z',
  outcome: 'committed' as const,
}

function repository(
  activeShift: Shift | null,
  activeTrip: Trip | null,
): DriverStateRepository {
  return {
    getActiveShift: vi.fn(async () => activeShift),
    getLatestCompletedShift: vi.fn(async () => null),
    getShiftById: vi.fn(async () => null),
    getCancellationById: vi.fn(async () => null),
    getAllShifts: vi.fn(async () => []),
    getAllTrips: vi.fn(async () => []),
    getAllCancellations: vi.fn(async () => []),
    getAllFuelEntries: vi.fn(async () => []),
    getAllCorrections: vi.fn(async () => []),
    getLatestFuelEntry: vi.fn(async () => null),
    saveFuelEntry: vi.fn(async () => receipt),
    saveCorrection: vi.fn(async () => receipt),
    saveCancellationTransition: vi.fn(async () => receipt),
    getTripById: vi.fn(async (id) =>
      activeTrip?.id === id ? activeTrip : null,
    ),
    saveShift: vi.fn(async () => receipt),
    saveTripTransition: vi.fn(async () => receipt),
  }
}

describe('DriverOperationsEngine persistence failure paths', () => {
  it('propagates a failed local shift write instead of reporting success', async () => {
    const store = repository(null, null)
    store.saveShift = vi.fn(async () => {
      throw new Error('local shift write failed')
    })

    await expect(
      new DriverOperationsEngine(store).startShift(
        '2026-12-25T08:00:00.000Z',
        12000,
      ),
    ).rejects.toThrow('local shift write failed')
    expect(store.saveShift).toHaveBeenCalledOnce()
  })

  it('does not report fuel as saved when the local transaction fails', async () => {
    const store = repository(null, null)
    store.saveFuelEntry = vi.fn(async () => {
      throw new Error('fuel transaction failed')
    })

    await expect(
      new DriverOperationsEngine(store).recordFuel(
        {
          amountPaid: 312,
          pricePerKg: 78,
          location: null,
          odometerKm: 12000,
          partialTankFill: false,
        },
        '2026-12-25T10:00:00.000Z',
        '2026-12-25T10:00:01.000Z',
      ),
    ).rejects.toThrow('fuel transaction failed')
    expect(store.saveFuelEntry).toHaveBeenCalledOnce()
  })

  it('fails closed when a pending fare references a missing trip', async () => {
    const store = repository(pendingShift, null)

    await expect(
      new DriverOperationsEngine(store).submitFare(
        { fareAmount: 100, tollAmount: 0, parkingAmount: 0 },
        '2026-12-25T09:02:00.000Z',
      ),
    ).resolves.toEqual({ ok: false, reason: 'trip-not-found' })
    expect(store.saveTripTransition).not.toHaveBeenCalled()
  })

  it('does not report a fare as submitted when its atomic local write fails', async () => {
    const store = repository(pendingShift, pendingTrip)
    store.saveTripTransition = vi.fn(async () => {
      throw new Error('fare transaction failed')
    })

    await expect(
      new DriverOperationsEngine(store).submitFare(
        { fareAmount: 100, tollAmount: 0, parkingAmount: 0 },
        '2026-12-25T09:02:00.000Z',
      ),
    ).rejects.toThrow('fare transaction failed')
    expect(store.saveTripTransition).toHaveBeenCalledOnce()
  })
  it('leaves the shift in Idle when shift-end persistence fails after pickup cancellation', async () => {
    const pickup = {
      ...pendingShift,
      driverState: 'going-to-pickup' as const,
      stateEnteredAt: '2026-12-25T08:05:00.000Z',
      pickupLegStartedAt: '2026-12-25T08:00:00.000Z',
      activeTripId: null,
    }
    const store = repository(pickup, null)
    store.saveShift = vi.fn(async () => {
      throw new Error('shift end transaction failed')
    })

    const result = await new DriverOperationsEngine(store).endShift(
      '2026-12-25T18:00:00.000Z',
      12100,
    )

    expect(result).toMatchObject({
      ok: false,
      reason: 'shift-end-failed-after-pickup-cancellation',
      shift: {
        status: 'active',
        driverState: 'idle',
      },
    })
    expect(store.saveCancellationTransition).toHaveBeenCalledOnce()
    expect(store.saveShift).toHaveBeenCalledOnce()
  })

  it('reconciles a shift-end write that committed before its bridge response was lost', async () => {
    const pickup: Shift = {
      ...pendingShift,
      driverState: 'going-to-pickup',
      stateEnteredAt: '2026-12-25T08:05:00.000Z',
      pickupLegStartedAt: '2026-12-25T08:00:00.000Z',
      activeTripId: null,
    }
    const completed: Shift = {
      ...pickup,
      status: 'completed',
      driverState: 'idle',
      endedAt: '2026-12-25T18:00:00.000Z',
      endOdometerKm: 12100,
    }
    const store = repository(pickup, null)
    store.saveShift = vi.fn(async () => {
      throw new Error('bridge response lost after SQLite commit')
    })
    store.getShiftById = vi.fn(async (id) =>
      id === completed.id ? completed : null,
    )

    const result = await new DriverOperationsEngine(store).endShift(
      '2026-12-25T18:00:00.000Z',
      12100,
    )

    expect(result).toMatchObject({
      ok: true,
      outcome: 'ended',
      shift: {
        status: 'completed',
        endOdometerKm: 12100,
      },
    })
    expect(store.saveCancellationTransition).toHaveBeenCalledOnce()
    expect(store.getShiftById).toHaveBeenCalledWith(pickup.id)
  })

  it('propagates cancellation transaction failure rather than reporting success', async () => {
    const pickup = {
      ...pendingShift,
      driverState: 'at-pickup' as const,
      stateEnteredAt: '2026-12-25T08:05:00.000Z',
      pickupLegStartedAt: '2026-12-25T08:00:00.000Z',
      activeTripId: null,
    }
    const store = repository(pickup, null)
    store.saveCancellationTransition = vi.fn(async () => {
      throw new Error('cancellation transaction failed')
    })
    await expect(
      new DriverOperationsEngine(store).submitCancellation(
        { cancellationType: 'passenger', feeAmount: 0 },
        '2026-12-25T08:10:00.000Z',
        '2026-12-25T08:10:01.000Z',
      ),
    ).rejects.toThrow('cancellation transaction failed')
    expect(store.saveCancellationTransition).toHaveBeenCalledOnce()
  })
})
