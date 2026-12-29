import { describe, expect, it, vi } from 'vitest'
import type { DriverStateRepository } from '../ports/DriverStateRepository'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import { entityIdFrom } from '../../domain/shared/EntityId'
import { operationIdFrom } from '../shared/OperationId'
import { DriverOperationsEngine } from './DriverOperationsEngine'

function makeShift(overrides: Partial<Shift> = {}): Shift {
  return {
    id: 'shift-1' as never,
    startedAt: '2026-01-01T08:00:00.000Z',
    startOdometerKm: 12000,
    endedAt: null,
    endOdometerKm: null,
    status: 'active',
    driverState: 'idle',
    stateEnteredAt: '2026-01-01T08:00:00.000Z',
    activeTripId: null,
    ...overrides,
  }
}

function makeTrip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: 'trip-1' as never,
    shiftId: 'shift-1' as never,
    pickupLegStartedAt: '2026-01-01T08:00:00.000Z',
    passengerStartedAt: '2026-01-01T08:20:00.000Z',
    endedAt: null,
    status: 'in-progress',
    fareAmount: null,
    tollAmount: null,
    parkingAmount: null,
    fareSubmittedAt: null,
    ...overrides,
  }
}

function repository(
  activeShift: Shift | null = null,
  latestCompletedShift: Shift | null = null,
  activeTrip: Trip | null = null,
): DriverStateRepository {
  return {
    getActiveShift: vi.fn(async () => activeShift),
    getLatestCompletedShift: vi.fn(async () => latestCompletedShift),
    getShiftById: vi.fn(async () => null),
    getCancellationById: vi.fn(async () => null),
    getAllShifts: vi.fn(async () => []),
    getAllTrips: vi.fn(async () => []),
    getAllCancellations: vi.fn(async () => []),
    getAllFuelEntries: vi.fn(async () => []),
    getAllCorrections: vi.fn(async () => []),
    saveCorrection: vi.fn(async () => ({
      operationId: 'operation-test' as never,
      committedAt: '2026-01-01T00:00:00.000Z',
      outcome: 'committed' as const,
    })),
    getLatestFuelEntry: vi.fn(async () => null),
    saveFuelEntry: vi.fn(async () => ({
      operationId: 'operation-test' as never,
      committedAt: '2026-01-01T00:00:00.000Z',
      outcome: 'committed' as const,
    })),
    saveCancellationTransition: vi.fn(async () => ({
      operationId: 'operation-test' as never,
      committedAt: '2026-01-01T00:00:00.000Z',
      outcome: 'committed' as const,
    })),
    getTripById: vi.fn(async (id) =>
      activeTrip?.id === id ? activeTrip : null,
    ),
    saveShift: vi.fn(async () => ({
      operationId: 'operation-test' as never,
      committedAt: '2026-01-01T00:00:00.000Z',
      outcome: 'committed' as const,
    })),
    saveTripTransition: vi.fn(async () => ({
      operationId: 'operation-test' as never,
      committedAt: '2026-01-01T00:00:00.000Z',
      outcome: 'committed' as const,
    })),
  }
}

describe('DriverOperationsEngine', () => {
  it('reuses the same fuel entry and operation identity when a save is retried', async () => {
    const store = repository(makeShift())
    const engine = new DriverOperationsEngine(store)
    const identity = {
      entryId: entityIdFrom('fuel-retry-entry'),
      operationId: operationIdFrom('fuel-retry-operation'),
    }
    const submission = {
      amountPaid: 390,
      pricePerKg: 78,
      location: null,
      odometerKm: 12010,
      partialTankFill: false,
    }
    const eventAt = '2026-01-01T09:00:00.000Z'
    const recordedAt = '2026-01-01T09:00:01.000Z'

    await engine.recordFuel(submission, eventAt, recordedAt, identity)
    await engine.recordFuel(submission, eventAt, recordedAt, identity)

    expect(store.saveFuelEntry).toHaveBeenCalledTimes(2)
    const expectedEntry = expect.objectContaining({
      id: 'fuel-retry-entry',
      quantityKg: 5,
      pricePerKg: 78,
      totalAmount: 390,
      odometerKm: 12010,
      partialTankFill: false,
      location: null,
      eventAt,
      recordedAt,
    })
    expect(store.saveFuelEntry).toHaveBeenNthCalledWith(
      1,
      expectedEntry,
      'fuel-retry-operation',
    )
    expect(store.saveFuelEntry).toHaveBeenNthCalledWith(
      2,
      expectedEntry,
      'fuel-retry-operation',
    )
  })

  it('records a partial CNG fill without changing the active driver state', async () => {
    const shift = makeShift({
      driverState: 'passenger-onboard',
      activeTripId: 'trip-1' as never,
    })
    const store = repository(shift)
    const result = await new DriverOperationsEngine(store).recordFuel(
      {
        amountPaid: 333.63,
        pricePerKg: 78.5,
        location: null,
        odometerKm: 12025,
        partialTankFill: true,
      },
      '2026-01-01T09:00:00.000Z',
      '2026-01-01T09:00:02.000Z',
    )

    expect(result).toMatchObject({
      ok: true,
      outcome: 'recorded',
      entry: {
        shiftId: shift.id,
        fuelType: 'cng',
        quantityKg: 4.25,
        pricePerKg: 78.5,
        totalAmount: 333.63,
        odometerKm: 12025,
        partialTankFill: true,
      },
    })
    expect(store.saveFuelEntry).toHaveBeenCalledOnce()
    expect(store.saveShift).not.toHaveBeenCalled()
    expect(store.saveTripTransition).not.toHaveBeenCalled()
  })

  it('attaches the save-time GPS snapshot without mutating the active trip workflow', async () => {
    const shift = makeShift({
      driverState: 'passenger-onboard',
      activeTripId: 'trip-1' as never,
    })
    const store = repository(shift)
    const location = {
      latitude: 19.076,
      longitude: 72.8777,
      accuracyMeters: 8,
      capturedAt: '2026-01-01T14:00:00.000+05:30',
    }

    const result = await new DriverOperationsEngine(store).recordFuel(
      {
        amountPaid: 314,
        pricePerKg: 78.5,
        location,
        odometerKm: 12025,
        partialTankFill: false,
      },
      '2026-01-01T14:00:00.000+05:30',
      '2026-01-01T14:00:02.000+05:30',
    )

    expect(result).toMatchObject({
      ok: true,
      entry: {
        quantityKg: 4,
        location,
        shiftId: shift.id,
      },
    })
    expect(store.saveFuelEntry).toHaveBeenCalledWith(
      expect.objectContaining({ location, shiftId: shift.id }),
      expect.any(String),
    )
    expect(store.saveShift).not.toHaveBeenCalled()
    expect(store.saveTripTransition).not.toHaveBeenCalled()
  })

  it('rejects fuel odometer readings below the latest saved fuel entry', async () => {
    const store = repository(makeShift())
    vi.mocked(store.getLatestFuelEntry).mockResolvedValue({
      id: 'fuel-previous' as never,
      shiftId: null,
      fuelType: 'cng',
      quantityKg: 5,
      pricePerKg: 78,
      totalAmount: 390,
      odometerKm: 12050,
      partialTankFill: false,
      eventAt: '2026-01-01T08:00:00.000Z',
      recordedAt: '2026-01-01T08:00:01.000Z',
      location: null,
    })
    const result = await new DriverOperationsEngine(store).recordFuel(
      {
        amountPaid: 234,
        pricePerKg: 78,
        location: null,
        odometerKm: 12049,
        partialTankFill: false,
      },
      '2026-01-01T09:00:00.000Z',
      '2026-01-01T09:00:01.000Z',
    )

    expect(result).toEqual({
      ok: false,
      reason: 'fuel-odometer-before-previous-entry',
    })
    expect(store.saveFuelEntry).not.toHaveBeenCalled()
  })

  it('rejects a fuel event recorded before the active shift began', async () => {
    const store = repository(makeShift())
    const result = await new DriverOperationsEngine(store).recordFuel(
      {
        amountPaid: 156,
        pricePerKg: 78,
        location: null,
        odometerKm: 12010,
        partialTankFill: false,
      },
      '2026-01-01T07:59:00.000Z',
      '2026-01-01T08:01:00.000Z',
    )

    expect(result).toEqual({
      ok: false,
      reason: 'fuel-event-before-active-shift',
    })
    expect(store.saveFuelEntry).not.toHaveBeenCalled()
  })

  it('starts a shift in Idle', async () => {
    const store = repository()
    const result = await new DriverOperationsEngine(store).startShift(
      '2026-01-01T08:00:00.000Z',
      12000,
    )

    expect(result.ok).toBe(true)
    expect(store.saveShift).toHaveBeenCalledOnce()
    expect(store.saveShift).toHaveBeenCalledWith(
      expect.objectContaining({
        driverState: 'idle',
        stateEnteredAt: '2026-01-01T08:00:00.000Z',
        pickupLegStartedAt: '2026-01-01T08:00:00.000Z',
        activeTripId: null,
      }),
      expect.any(String),
    )
  })

  it('does not start a second active shift', async () => {
    const store = repository(makeShift())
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

  it('rejects invalid start odometer readings before storage', async () => {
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

  it('rejects a start odometer below the previous shift close', async () => {
    const previous = makeShift({
      id: 'previous' as never,
      status: 'completed',
      endedAt: '2026-01-01T18:00:00.000Z',
      endOdometerKm: 12000,
    })
    const store = repository(null, previous)
    const result = await new DriverOperationsEngine(store).startShift(
      '2026-01-02T08:00:00.000Z',
      11999,
    )
    expect(result).toEqual({
      ok: false,
      reason: 'start-odometer-before-previous-close',
    })
    expect(store.saveShift).not.toHaveBeenCalled()
  })

  it('does not start a trip while Idle', async () => {
    const store = repository(makeShift())
    const result = await new DriverOperationsEngine(store).startTrip(
      '2026-01-01T08:20:00.000Z',
    )
    expect(result).toEqual({ ok: false, reason: 'not-at-pickup' })
    expect(store.saveTripTransition).not.toHaveBeenCalled()
  })

  it('does not record cancellation while Idle', async () => {
    const store = repository(makeShift())
    const result = await new DriverOperationsEngine(store).submitCancellation(
      { cancellationType: 'driver', feeAmount: 0 },
      '2026-01-01T08:15:00.000Z',
      '2026-01-01T08:15:00.000Z',
    )
    expect(result).toEqual({ ok: false, reason: 'not-at-pickup' })
    expect(store.saveCancellationTransition).not.toHaveBeenCalled()
  })

  it('returns latest completed shift', async () => {
    const completed = makeShift({
      id: 'previous' as never,
      endedAt: '2026-01-01T18:00:00.000Z',
      endOdometerKm: 12150,
      status: 'completed',
    })
    const store = repository(null, completed)

    await expect(
      new DriverOperationsEngine(store).getLatestCompletedShift(),
    ).resolves.toEqual(completed)
  })

  it('ends an active shift with a valid closing odometer', async () => {
    const store = repository(makeShift())
    const result = await new DriverOperationsEngine(store).endShift(
      '2026-01-01T18:00:00.000Z',
      12150,
    )

    expect(result.ok).toBe(true)
    expect(store.saveShift).toHaveBeenCalledOnce()
    expect(store.saveShift).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'shift-1',
        status: 'completed',
        endOdometerKm: 12150,
      }),
      expect.any(String),
    )
  })

  it('records an unfinished pickup as a zero-fee driver cancellation before ending the shift', async () => {
    const pickupLocation = {
      latitude: 19.07,
      longitude: 72.87,
      accuracyMeters: 9,
      capturedAt: '2026-01-01T08:05:00.000Z',
    }
    const shift = makeShift({
      driverState: 'going-to-pickup',
      stateEnteredAt: '2026-01-01T08:10:00.000Z',
      pickupLegStartedAt: '2026-01-01T08:05:00.000Z',
      pickupLocation,
    })
    const store = repository(shift)
    const endLocation = {
      latitude: 19.076,
      longitude: 72.8777,
      accuracyMeters: 10,
      capturedAt: '2026-01-01T18:00:00.000Z',
    }

    const result = await new DriverOperationsEngine(store).endShift(
      '2026-01-01T18:00:00.000Z',
      12150,
      endLocation,
    )

    expect(result).toMatchObject({
      ok: true,
      shift: {
        status: 'completed',
        driverState: 'idle',
        endOdometerKm: 12150,
        endLocation,
      },
    })
    expect(store.saveCancellationTransition).toHaveBeenCalledOnce()
    expect(store.saveCancellationTransition).toHaveBeenCalledWith(
      expect.objectContaining({
        driverState: 'idle',
        stateEnteredAt: '2026-01-01T18:00:00.000Z',
        pickupLocation: null,
        pickupArrivalLocation: null,
        endLocation,
      }),
      expect.objectContaining({
        shiftId: shift.id,
        pickupLegStartedAt: '2026-01-01T08:05:00.000Z',
        cancellationType: 'driver',
        feeAmount: 0,
        eventAt: '2026-01-01T18:00:00.000Z',
        recordedAt: '2026-01-01T18:00:00.000Z',
        location: null,
        pickupLocation,
        pickupArrivalLocation: null,
      }),
      expect.any(String),
    )
    expect(store.saveShift).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'completed',
        driverState: 'idle',
        endedAt: '2026-01-01T18:00:00.000Z',
        endOdometerKm: 12150,
        endLocation,
      }),
      expect.any(String),
    )
  })

  it('does not complete a shift with an invalid closing odometer', async () => {
    const store = repository(makeShift())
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

  it('does not complete a shift while a passenger trip is active', async () => {
    const store = repository(
      makeShift({
        driverState: 'passenger-onboard',
        activeTripId: 'trip-1' as never,
      }),
    )
    const result = await new DriverOperationsEngine(store).endShift(
      '2026-01-01T18:00:00.000Z',
      12150,
    )

    expect(result).toEqual({ ok: false, reason: 'trip-in-progress' })
    expect(store.saveShift).not.toHaveBeenCalled()
  })

  it('does not complete a shift while fare entry is pending', async () => {
    const store = repository(
      makeShift({
        driverState: 'fare-pending',
        activeTripId: 'trip-1' as never,
      }),
    )
    const result = await new DriverOperationsEngine(store).endShift(
      '2026-01-01T18:00:00.000Z',
      12150,
    )

    expect(result).toEqual({ ok: false, reason: 'fare-pending' })
    expect(store.saveShift).not.toHaveBeenCalled()
  })

  it('starts a pickup leg from Idle', async () => {
    const store = repository(makeShift())
    const result = await new DriverOperationsEngine(store).startPickupLeg(
      '2026-01-01T08:05:00.000Z',
    )
    expect(result).toMatchObject({
      ok: true,
      outcome: 'started',
      shift: {
        driverState: 'going-to-pickup',
        stateEnteredAt: '2026-01-01T08:05:00.000Z',
        pickupLegStartedAt: '2026-01-01T08:05:00.000Z',
      },
    })
    expect(store.saveShift).toHaveBeenCalledOnce()
  })

  it('records pickup arrival', async () => {
    const shift = makeShift()
    const store = repository({ ...shift, driverState: 'going-to-pickup' })
    const result = await new DriverOperationsEngine(store).arriveAtPickup(
      '2026-01-01T08:10:00.000Z',
    )
    expect(result).toMatchObject({
      ok: true,
      outcome: 'arrived',
      shift: {
        driverState: 'at-pickup',
        stateEnteredAt: '2026-01-01T08:10:00.000Z',
        pickupLegStartedAt: '2026-01-01T08:00:00.000Z',
        activeTripId: null,
      },
    })
    expect(store.saveShift).toHaveBeenCalledOnce()
  })

  it('starts a passenger trip and persists the state transition', async () => {
    const store = repository(
      makeShift({
        driverState: 'at-pickup',
        stateEnteredAt: '2026-01-01T08:10:00.000Z',
        pickupLegStartedAt: '2026-01-01T08:00:00.000Z',
      }),
    )
    const result = await new DriverOperationsEngine(store).startTrip(
      '2026-01-01T08:20:00.000Z',
    )

    expect(result.ok).toBe(true)
    expect(store.saveTripTransition).toHaveBeenCalledOnce()
    expect(store.saveTripTransition).toHaveBeenCalledWith(
      expect.objectContaining({
        driverState: 'passenger-onboard',
        stateEnteredAt: '2026-01-01T08:20:00.000Z',
      }),
      expect.objectContaining({
        status: 'in-progress',
        pickupLegStartedAt: '2026-01-01T08:00:00.000Z',
        passengerStartedAt: '2026-01-01T08:20:00.000Z',
      }),
      expect.any(String),
    )
  })

  it('does not start a trip while fare entry is pending', async () => {
    const store = repository(
      makeShift({
        driverState: 'fare-pending',
        activeTripId: 'trip-1' as never,
      }),
    )
    const result = await new DriverOperationsEngine(store).startTrip(
      '2026-01-01T08:30:00.000Z',
    )

    expect(result).toEqual({ ok: false, reason: 'fare-pending' })
    expect(store.saveTripTransition).not.toHaveBeenCalled()
  })

  it('ends a passenger trip and moves the shift to fare pending', async () => {
    const trip = makeTrip()
    const store = repository(
      makeShift({
        driverState: 'passenger-onboard',
        stateEnteredAt: trip.passengerStartedAt,
        activeTripId: trip.id,
      }),
      null,
      trip,
    )
    const result = await new DriverOperationsEngine(store).endTrip(
      '2026-01-01T09:00:00.000Z',
    )

    expect(result.ok).toBe(true)
    expect(store.saveTripTransition).toHaveBeenCalledOnce()
    expect(store.saveTripTransition).toHaveBeenCalledWith(
      expect.objectContaining({
        driverState: 'fare-pending',
        stateEnteredAt: '2026-01-01T09:00:00.000Z',
        activeTripId: trip.id,
      }),
      expect.objectContaining({
        id: trip.id,
        status: 'awaiting-fare',
        endedAt: '2026-01-01T09:00:00.000Z',
      }),
      expect.any(String),
    )
  })

  it('does not end a trip when no passenger trip is active', async () => {
    const store = repository(makeShift())
    const result = await new DriverOperationsEngine(store).endTrip(
      '2026-01-01T09:00:00.000Z',
    )

    expect(result).toEqual({ ok: false, reason: 'no-active-trip' })
    expect(store.saveTripTransition).not.toHaveBeenCalled()
  })

  it('does not end a trip before passenger boarding', async () => {
    const trip = makeTrip()
    const store = repository(
      makeShift({
        driverState: 'passenger-onboard',
        activeTripId: trip.id,
      }),
      null,
      trip,
    )
    const result = await new DriverOperationsEngine(store).endTrip(
      '2026-01-01T08:19:00.000Z',
    )

    expect(result).toEqual({ ok: false, reason: 'end-before-start' })
    expect(store.saveTripTransition).not.toHaveBeenCalled()
  })
  it('submits fare and resets pickup leg', async () => {
    const trip = makeTrip({
      endedAt: '2026-01-01T09:00:00.000Z',
      status: 'awaiting-fare',
    })
    const store = repository(
      makeShift({
        driverState: 'fare-pending',
        stateEnteredAt: trip.endedAt!,
        activeTripId: trip.id,
      }),
      null,
      trip,
    )
    const result = await new DriverOperationsEngine(store).submitFare(
      { fareAmount: 0, tollAmount: 25, parkingAmount: 10 },
      '2026-01-01T09:02:00.000Z',
    )

    expect(result.ok).toBe(true)
    expect(store.saveTripTransition).toHaveBeenCalledWith(
      expect.objectContaining({
        driverState: 'idle',
        stateEnteredAt: '2026-01-01T09:02:00.000Z',
        activeTripId: null,
      }),
      expect.objectContaining({
        status: 'completed',
        fareAmount: 0,
        tollAmount: 25,
        parkingAmount: 10,
        fareSubmittedAt: '2026-01-01T09:02:00.000Z',
      }),
      expect.any(String),
    )
  })

  it('rejects negative fare without changing the pending trip', async () => {
    const trip = makeTrip({
      endedAt: '2026-01-01T09:00:00.000Z',
      status: 'awaiting-fare',
    })
    const store = repository(
      makeShift({
        driverState: 'fare-pending',
        stateEnteredAt: trip.endedAt!,
        activeTripId: trip.id,
      }),
      null,
      trip,
    )
    const result = await new DriverOperationsEngine(store).submitFare(
      { fareAmount: -1, tollAmount: 0, parkingAmount: 0 },
      '2026-01-01T09:02:00.000Z',
    )

    expect(result).toEqual({ ok: false, reason: 'invalid-fare-amount' })
    expect(store.saveTripTransition).not.toHaveBeenCalled()
  })

  it('records cancellation and returns the driver to Idle', async () => {
    const store = repository(
      makeShift({
        driverState: 'at-pickup',
        stateEnteredAt: '2026-01-01T08:10:00.000Z',
        pickupLegStartedAt: '2026-01-01T08:00:00.000Z',
      }),
    )
    const result = await new DriverOperationsEngine(store).submitCancellation(
      { cancellationType: 'passenger', feeAmount: 0 },
      '2026-01-01T08:15:00.000Z',
      '2026-01-01T08:15:02.000Z',
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.cancellation).toMatchObject({
      shiftId: 'shift-1',
      pickupLegStartedAt: '2026-01-01T08:00:00.000Z',
      cancellationType: 'passenger',
      feeAmount: 0,
      eventAt: '2026-01-01T08:15:00.000Z',
      recordedAt: '2026-01-01T08:15:02.000Z',
    })
    expect(result.shift).toMatchObject({
      driverState: 'idle',
      stateEnteredAt: '2026-01-01T08:15:02.000Z',
      activeTripId: null,
    })
    expect(store.saveCancellationTransition).toHaveBeenCalledOnce()
    expect(store.saveTripTransition).not.toHaveBeenCalled()
  })

  it('rejects cancellation during an active passenger trip', async () => {
    const store = repository(
      makeShift({
        driverState: 'passenger-onboard',
        activeTripId: 'trip-1' as never,
      }),
    )
    const result = await new DriverOperationsEngine(store).submitCancellation(
      { cancellationType: 'driver', feeAmount: 10 },
      '2026-01-01T08:30:00.000Z',
      '2026-01-01T08:30:00.000Z',
    )
    expect(result).toEqual({ ok: false, reason: 'not-at-pickup' })
    expect(store.saveCancellationTransition).not.toHaveBeenCalled()
  })

  it('rejects early cancellation and negative fee', async () => {
    const store = repository(
      makeShift({
        driverState: 'at-pickup',
        stateEnteredAt: '2026-01-01T08:10:00.000Z',
        pickupLegStartedAt: '2026-01-01T08:00:00.000Z',
      }),
    )
    const early = await new DriverOperationsEngine(store).submitCancellation(
      { cancellationType: 'driver', feeAmount: 0 },
      '2026-01-01T08:09:00.000Z',
      '2026-01-01T08:09:01.000Z',
    )
    expect(early).toEqual({
      ok: false,
      reason: 'cancellation-before-pickup-leg',
    })
    const negative = await new DriverOperationsEngine(store).submitCancellation(
      { cancellationType: 'driver', feeAmount: -1 },
      '2026-01-01T08:15:00.000Z',
      '2026-01-01T08:15:00.000Z',
    )
    expect(negative).toEqual({
      ok: false,
      reason: 'invalid-cancellation-fee',
    })
    expect(store.saveCancellationTransition).not.toHaveBeenCalled()
  })
  it('records a correction through the repository', async () => {
    const completedTrip = makeTrip({
      status: 'completed',
      endedAt: '2026-01-01T09:00:00.000Z',
      fareAmount: 250,
      tollAmount: 0,
      parkingAmount: 0,
      fareSubmittedAt: '2026-01-01T09:01:00.000Z',
    })
    const store = repository()
    vi.mocked(store.getAllTrips).mockResolvedValue([completedTrip])
    const result = await new DriverOperationsEngine(store).recordCorrection(
      {
        targetType: 'trip',
        targetId: completedTrip.id,
        field: 'fareAmount',
        previousValue: 250,
        correctedValue: 275,
        reason: 'Receipt verified',
      },
      '2026-01-01T10:00:00.000Z',
    )

    expect(result.ok).toBe(true)
    expect(store.saveCorrection).toHaveBeenCalledWith(
      expect.objectContaining({
        targetType: 'trip',
        targetId: completedTrip.id,
        field: 'fareAmount',
        previousValue: 250,
        correctedValue: 275,
        reason: 'Receipt verified',
      }),
      expect.any(String),
    )
  })

  it('rejects a stale correction before persistence', async () => {
    const completedTrip = makeTrip({
      status: 'completed',
      endedAt: '2026-01-01T09:00:00.000Z',
      fareAmount: 250,
      tollAmount: 0,
      parkingAmount: 0,
      fareSubmittedAt: '2026-01-01T09:01:00.000Z',
    })
    const store = repository()
    vi.mocked(store.getAllTrips).mockResolvedValue([completedTrip])
    const result = await new DriverOperationsEngine(store).recordCorrection(
      {
        targetType: 'trip',
        targetId: completedTrip.id,
        field: 'fareAmount',
        previousValue: 200,
        correctedValue: 275,
        reason: 'Receipt verified',
      },
      '2026-01-01T10:00:00.000Z',
    )

    expect(result).toEqual({
      ok: false,
      reason: 'correction-stale-value',
    })
    expect(store.saveCorrection).not.toHaveBeenCalled()
  })
})
