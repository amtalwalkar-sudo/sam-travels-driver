import { describe, expect, it, vi } from 'vitest'
import type { DriverStateRepository } from '../ports/DriverStateRepository'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import type { Cancellation } from '../../domain/trip/Cancellation'
import { DriverOperationsEngine } from './DriverOperationsEngine'

describe('complete driver workflow regression', () => {
  it('persists the full driver workflow with pickup arrival', async () => {
    let activeShift: Shift | null = null
    let latestCompletedShift: Shift | null = null
    let savedTrip: Trip | null = null
    const savedCancellations: unknown[] = []
    const startLocation = {
      latitude: 19.075,
      longitude: 72.877,
      accuracyMeters: 18,
      capturedAt: '2026-12-25T07:59:59.000Z',
    }
    const endLocation = {
      latitude: 19.1,
      longitude: 72.9,
      accuracyMeters: 20,
      capturedAt: '2026-12-25T18:00:00.000Z',
    }
    const cancellationArrivalLocation = {
      latitude: 19.077,
      longitude: 72.878,
      accuracyMeters: 9,
      capturedAt: '2026-12-25T08:09:00.000Z',
    }
    const pickupArrivalLocation = {
      latitude: 19.078,
      longitude: 72.879,
      accuracyMeters: 8,
      capturedAt: '2026-12-25T08:19:00.000Z',
    }
    const pickupLocation = {
      latitude: 19.076,
      longitude: 72.8777,
      accuracyMeters: 12,
      capturedAt: '2026-12-25T08:04:59.000Z',
    }
    const rideStartedLocation = {
      latitude: 19.08,
      longitude: 72.88,
      accuracyMeters: 10,
      capturedAt: '2026-12-25T08:19:59.000Z',
    }
    const rideEndedLocation = {
      latitude: 19.09,
      longitude: 72.89,
      accuracyMeters: 14,
      capturedAt: '2026-12-25T08:59:59.000Z',
    }
    const cancellationLocation = {
      latitude: 19.07,
      longitude: 72.87,
      accuracyMeters: 15,
      capturedAt: '2026-12-25T08:10:00.000Z',
    }
    const receipt = {
      operationId: 'operation-workflow-test' as never,
      committedAt: '2026-12-25T00:00:00.000Z',
      outcome: 'committed' as const,
    }
    const repository: DriverStateRepository = {
      getActiveShift: vi.fn(async () => activeShift),
      getLatestCompletedShift: vi.fn(async () => latestCompletedShift),
      getShiftById: vi.fn(async () => latestCompletedShift),
      getCancellationById: vi.fn(async () => null),
      getAllShifts: vi.fn(async () => (activeShift ? [activeShift] : [])),
      getAllTrips: vi.fn(async () => (savedTrip ? [savedTrip] : [])),
      getAllCancellations: vi.fn(async () => []),
      getAllFuelEntries: vi.fn(async () => []),
      getAllCorrections: vi.fn(async () => []),
      getLatestFuelEntry: vi.fn(async () => null),
      saveFuelEntry: vi.fn(async () => receipt),
      saveCorrection: vi.fn(async () => receipt),
      saveCancellationTransition: vi.fn(async (shift, cancellation) => {
        activeShift = shift
        savedCancellations.push(cancellation)
        return receipt
      }),
      getTripById: vi.fn(async (id) =>
        savedTrip?.id === id ? savedTrip : null,
      ),
      saveShift: vi.fn(async (shift) => {
        if (shift.status === 'active') activeShift = shift
        else {
          activeShift = null
          latestCompletedShift = shift
        }
        return receipt
      }),
      saveTripTransition: vi.fn(async (shift, trip) => {
        activeShift = shift
        savedTrip = trip
        return receipt
      }),
    }
    const engine = new DriverOperationsEngine(repository)

    const started = await engine.startShift(
      '2026-12-25T08:00:00.000Z',
      12000,
      startLocation,
    )
    expect(started.ok).toBe(true)
    if (!started.ok) return
    expect(started.shift.driverState).toBe('idle')
    expect(started.shift.startLocation).toEqual(startLocation)

    const pickup = await engine.startPickupLeg(
      '2026-12-25T08:05:00.000Z',
      pickupLocation,
    )
    const prematureCancellation = await engine.submitCancellation(
      { cancellationType: 'driver', feeAmount: 0 },
      '2026-12-25T08:04:59.000Z',
      '2026-12-25T08:05:00.000Z',
    )
    expect(prematureCancellation).toEqual({
      ok: false,
      reason: 'not-at-pickup',
    })
    const prematureTrip = await engine.startTrip('2026-12-25T08:05:00.000Z')
    expect(prematureTrip).toEqual({ ok: false, reason: 'not-at-pickup' })

    expect(pickup.ok).toBe(true)
    if (!pickup.ok) return
    expect(pickup.shift.driverState).toBe('going-to-pickup')

    const arrivedForCancellation = await engine.arriveAtPickup(
      '2026-12-25T08:09:00.000Z',
      cancellationArrivalLocation,
    )
    expect(arrivedForCancellation.ok).toBe(true)

    const cancellation = await engine.submitCancellation(
      { cancellationType: 'driver', feeAmount: 0 },
      '2026-12-25T08:10:00.000Z',
      '2026-12-25T08:10:01.000Z',
      cancellationLocation,
    )
    expect(cancellation.ok).toBe(true)
    if (!cancellation.ok) return
    expect(cancellation.shift.driverState).toBe('idle')
    expect(cancellation.cancellation.pickupArrivedAt).toBe(
      '2026-12-25T08:09:00.000Z',
    )
    expect(cancellation.cancellation.location).toEqual(cancellationLocation)
    expect(cancellation.cancellation.pickupLocation).toEqual(pickupLocation)
    expect(cancellation.cancellation.pickupArrivalLocation).toEqual(
      cancellationArrivalLocation,
    )
    expect(cancellation.shift.pickupLocation).toBeNull()
    expect(cancellation.shift.pickupArrivalLocation).toBeNull()

    const nextPickup = await engine.startPickupLeg(
      '2026-12-25T08:15:00.000Z',
      pickupLocation,
    )
    expect(nextPickup.ok).toBe(true)
    if (!nextPickup.ok) return
    const arrivedForTrip = await engine.arriveAtPickup(
      '2026-12-25T08:19:00.000Z',
      pickupArrivalLocation,
    )
    expect(arrivedForTrip.ok).toBe(true)
    if (!arrivedForTrip.ok) return
    expect(arrivedForTrip.shift.driverState).toBe('at-pickup')

    const tripStarted = await engine.startTrip(
      '2026-12-25T08:20:00.000Z',
      rideStartedLocation,
    )
    expect(tripStarted.ok).toBe(true)
    if (!tripStarted.ok) return
    expect(tripStarted.shift.driverState).toBe('passenger-onboard')
    expect(tripStarted.shift.pickupLocation).toBeNull()
    expect(tripStarted.shift.pickupArrivalLocation).toBeNull()
    expect(tripStarted.trip.pickupArrivedAt).toBe('2026-12-25T08:19:00.000Z')
    expect(tripStarted.trip.locationSnapshots).toEqual({
      pickup: pickupLocation,
      pickupArrived: pickupArrivalLocation,
      rideStarted: rideStartedLocation,
      rideEnded: null,
    })

    const fuel = await engine.recordFuel(
      {
        amountPaid: 273,
        pricePerKg: 78,
        location: null,
        odometerKm: 12020,
        partialTankFill: true,
      },
      '2026-12-25T08:40:00.000Z',
      '2026-12-25T08:40:01.000Z',
    )
    expect(fuel.ok).toBe(true)
    expect(activeShift).toMatchObject({ driverState: 'passenger-onboard' })

    const tripEnded = await engine.endTrip(
      '2026-12-25T09:00:00.000Z',
      rideEndedLocation,
    )
    expect(tripEnded.ok).toBe(true)
    if (!tripEnded.ok) return
    expect(tripEnded.shift.driverState).toBe('fare-pending')
    expect(tripEnded.trip.status).toBe('awaiting-fare')
    expect(tripEnded.trip.locationSnapshots?.rideEnded).toEqual(
      rideEndedLocation,
    )

    const fareSubmitted = await engine.submitFare(
      { fareAmount: 0, tollAmount: 20, parkingAmount: 0 },
      '2026-12-25T09:02:00.000Z',
    )
    expect(fareSubmitted.ok).toBe(true)
    if (!fareSubmitted.ok) return
    expect(fareSubmitted.shift.driverState).toBe('idle')
    expect(fareSubmitted.trip.status).toBe('completed')
    expect(fareSubmitted.trip.fareAmount).toBe(0)

    const ended = await engine.endShift(
      '2026-12-25T18:00:00.000Z',
      12150,
      endLocation,
    )
    expect(ended.ok).toBe(true)
    if (!ended.ok) return
    expect(ended.shift.status).toBe('completed')
    expect(ended.shift.endOdometerKm).toBe(12150)
    expect(ended.shift.endLocation).toEqual(endLocation)
    expect(activeShift).toBeNull()
    expect(latestCompletedShift).toEqual(ended.shift)
    expect(savedTrip).toEqual(fareSubmitted.trip)
    expect(repository.saveShift).toHaveBeenCalledTimes(6)
    expect(repository.saveTripTransition).toHaveBeenCalledTimes(3)
    expect(repository.saveCancellationTransition).toHaveBeenCalledOnce()
    expect(savedCancellations).toHaveLength(1)
  })

  it('ends from both pickup states and records each cancellation', async () => {
    let activeShift: Shift | null = null
    let completedShift: Shift | null = null
    const cancellations: Cancellation[] = []
    const receipt = {
      operationId: 'operation-end-pickup-test' as never,
      committedAt: '2026-12-25T12:00:00.000Z',
      outcome: 'committed' as const,
    }
    const repository = {
      getActiveShift: vi.fn(async () => activeShift),
      getLatestCompletedShift: vi.fn(async () => null),
      saveShift: vi.fn(async (shift: Shift) => {
        if (shift.status === 'active') activeShift = shift
        else {
          activeShift = null
          completedShift = shift
        }
        return receipt
      }),
      saveCancellationTransition: vi.fn(
        async (shift: Shift, cancellation: Cancellation) => {
          activeShift = shift
          cancellations.push(cancellation)
          return receipt
        },
      ),
    } as unknown as DriverStateRepository
    const engine = new DriverOperationsEngine(repository)

    const started = await engine.startShift('2026-12-25T08:00:00.000Z', 12000)
    expect(started.ok).toBe(true)
    const pickupStartLocation = {
      latitude: 19.076,
      longitude: 72.8777,
      accuracyMeters: 12,
      capturedAt: '2026-12-25T08:10:00.000Z',
    }
    const closingLocation = {
      latitude: 19.08,
      longitude: 72.88,
      accuracyMeters: 15,
      capturedAt: '2026-12-25T12:00:00.000Z',
    }
    const pickup = await engine.startPickupLeg(
      '2026-12-25T08:10:00.000Z',
      pickupStartLocation,
    )
    expect(pickup.ok).toBe(true)

    const endedDuringPickup = await engine.endShift(
      '2026-12-25T12:00:00.000Z',
      12050,
      closingLocation,
    )
    expect(endedDuringPickup.ok).toBe(true)
    expect(cancellations).toHaveLength(1)
    expect(cancellations[0]).toMatchObject({
      cancellationType: 'driver',
      feeAmount: 0,
      pickupLegStartedAt: '2026-12-25T08:10:00.000Z',
      pickupArrivedAt: null,
      eventAt: '2026-12-25T12:00:00.000Z',
      pickupLocation: pickupStartLocation,
      location: null,
    })
    expect(completedShift).toMatchObject({
      status: 'completed',
      driverState: 'idle',
      endOdometerKm: 12050,
      pickupLocation: null,
      pickupArrivalLocation: null,
      endLocation: closingLocation,
    })
    expect(activeShift).toBeNull()

    const nextShift = await engine.startShift('2026-12-26T08:00:00.000Z', 12050)
    expect(nextShift.ok).toBe(true)
    const nextPickupStartLocation = {
      latitude: 19.075,
      longitude: 72.876,
      accuracyMeters: 10,
      capturedAt: '2026-12-26T08:10:00.000Z',
    }
    const nextPickup = await engine.startPickupLeg(
      '2026-12-26T08:10:00.000Z',
      nextPickupStartLocation,
    )
    expect(nextPickup.ok).toBe(true)
    const arrivalLocation = {
      latitude: 19.076,
      longitude: 72.8777,
      accuracyMeters: 8,
      capturedAt: '2026-12-26T08:20:00.000Z',
    }
    const arrived = await engine.arriveAtPickup(
      '2026-12-26T08:20:00.000Z',
      arrivalLocation,
    )
    expect(arrived.ok).toBe(true)

    const secondClosingLocation = {
      latitude: 19.09,
      longitude: 72.89,
      accuracyMeters: 14,
      capturedAt: '2026-12-26T12:00:00.000Z',
    }
    const endedAtPickup = await engine.endShift(
      '2026-12-26T12:00:00.000Z',
      12100,
      secondClosingLocation,
    )
    expect(endedAtPickup.ok).toBe(true)
    expect(cancellations).toHaveLength(2)
    expect(cancellations[1]).toMatchObject({
      cancellationType: 'driver',
      feeAmount: 0,
      pickupLegStartedAt: '2026-12-26T08:10:00.000Z',
      pickupArrivedAt: '2026-12-26T08:20:00.000Z',
      pickupArrivalLocation: arrivalLocation,
      pickupLocation: nextPickupStartLocation,
      location: null,
      eventAt: '2026-12-26T12:00:00.000Z',
    })
    expect(completedShift).toMatchObject({
      status: 'completed',
      endOdometerKm: 12100,
      pickupLocation: null,
      pickupArrivalLocation: null,
      endLocation: secondClosingLocation,
    })
    expect(activeShift).toBeNull()
  })
})
