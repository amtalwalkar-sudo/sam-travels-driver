import { describe, expect, it, vi } from 'vitest'
import type { DriverOperationsEngine } from '../application/driver-operations/DriverOperationsEngine'
import { executeOverlayCommand } from './commands'

const activeShift = {
  id: 'shift-1',
  startedAt: '2026-12-26T08:00:00.000Z',
  startOdometerKm: 100,
  endedAt: null,
  endOdometerKm: null,
  status: 'active' as const,
  driverState: 'idle' as const,
  stateEnteredAt: '2026-12-26T08:00:00.000Z',
  pickupLegStartedAt: '2026-12-26T08:00:00.000Z',
  activeTripId: null,
}

function engineDouble(overrides: Record<string, unknown> = {}) {
  return {
    getActiveShift: vi.fn().mockResolvedValue(activeShift),
    startPickupLeg: vi.fn().mockResolvedValue({
      ok: true,
      outcome: 'started',
    }),
    arriveAtPickup: vi.fn().mockResolvedValue({ ok: true, outcome: 'arrived' }),
    startTrip: vi.fn().mockResolvedValue({ ok: true, outcome: 'started' }),
    endTrip: vi.fn().mockResolvedValue({ ok: true, outcome: 'ended' }),
    submitFare: vi.fn().mockResolvedValue({ ok: true, outcome: 'submitted' }),
    submitCancellation: vi
      .fn()
      .mockResolvedValue({ ok: true, outcome: 'submitted' }),
    ...overrides,
  } as unknown as DriverOperationsEngine
}

describe('headless overlay command routing', () => {
  const now = '2026-12-26T08:10:00.000Z'

  it('starts the pickup leg and forwards its GPS snapshot when Idle', async () => {
    const engine = engineDouble()
    const location = {
      latitude: 19.076,
      longitude: 72.8777,
      accuracyMeters: 12,
      capturedAt: now,
    }
    const result = await executeOverlayCommand(
      engine,
      { action: 'swipe', location },
      now,
    )

    expect(engine.startPickupLeg).toHaveBeenCalledWith(
      now,
      expect.objectContaining({
        ...location,
        id: expect.any(String),
        addressStatus: 'pending',
      }),
    )
    expect(result).toEqual({
      ok: true,
      outcome: 'started',
      nextAction: 'refresh-overlay',
    })
  })

  it('records pickup arrival before starting a trip', async () => {
    const location = {
      latitude: 19.077,
      longitude: 72.878,
      accuracyMeters: 10,
      capturedAt: now,
    }
    const arriving = engineDouble({
      getActiveShift: vi.fn().mockResolvedValue({
        ...activeShift,
        driverState: 'going-to-pickup',
      }),
      arriveAtPickup: vi.fn().mockResolvedValue({
        ok: true,
        outcome: 'arrived',
      }),
    })
    const arrivalResult = await executeOverlayCommand(
      arriving,
      { action: 'swipe', location },
      now,
    )
    expect(arriving.arriveAtPickup).toHaveBeenCalledWith(
      now,
      expect.objectContaining({
        ...location,
        id: expect.any(String),
        addressStatus: 'pending',
      }),
    )
    expect(arriving.startTrip).not.toHaveBeenCalled()
    expect(arrivalResult).toEqual({
      ok: true,
      outcome: 'arrived',
      nextAction: 'refresh-overlay',
    })

    const atPickup = engineDouble({
      getActiveShift: vi.fn().mockResolvedValue({
        ...activeShift,
        driverState: 'at-pickup',
      }),
    })
    await executeOverlayCommand(atPickup, { action: 'swipe', location }, now)
    expect(atPickup.startTrip).toHaveBeenCalledWith(
      now,
      expect.objectContaining({
        ...location,
        id: expect.any(String),
        addressStatus: 'pending',
      }),
    )
  })

  it('keeps arrival available when GPS is unavailable', async () => {
    const engine = engineDouble({
      getActiveShift: vi.fn().mockResolvedValue({
        ...activeShift,
        driverState: 'going-to-pickup',
      }),
    })

    const result = await executeOverlayCommand(engine, { action: 'swipe' }, now)

    expect(engine.arriveAtPickup).toHaveBeenCalledWith(now, null)
    expect(result).toMatchObject({ ok: true, outcome: 'arrived' })
  })

  it('ends the passenger trip through the engine', async () => {
    const engine = engineDouble({
      getActiveShift: vi.fn().mockResolvedValue({
        ...activeShift,
        driverState: 'passenger-onboard',
        activeTripId: 'trip-1',
      }),
    })
    const result = await executeOverlayCommand(engine, { action: 'swipe' }, now)

    expect(engine.endTrip).toHaveBeenCalledWith(now, null)
    expect(result).toEqual({
      ok: true,
      outcome: 'ended',
      nextAction: 'open-fare-form',
    })
  })

  it('opens fare entry without writing state when fare is pending', async () => {
    const engine = engineDouble({
      getActiveShift: vi.fn().mockResolvedValue({
        ...activeShift,
        driverState: 'fare-pending',
        activeTripId: 'trip-1',
      }),
    })
    const result = await executeOverlayCommand(engine, { action: 'swipe' }, now)

    expect(engine.submitFare).not.toHaveBeenCalled()
    expect(result).toEqual({ ok: true, nextAction: 'open-fare-form' })
  })

  it('submits fare through the engine', async () => {
    const engine = engineDouble()
    const payload = { fareAmount: 120, tollAmount: 0, parkingAmount: 0 }
    await executeOverlayCommand(engine, { action: 'submitFare', payload }, now)

    expect(engine.submitFare).toHaveBeenCalledWith(payload, now)
  })

  it('submits cancellation through the engine', async () => {
    const engine = engineDouble()
    const payload = { cancellationType: 'passenger' as const, feeAmount: 0 }
    const location = {
      latitude: 19.076,
      longitude: 72.8777,
      accuracyMeters: 12,
      capturedAt: now,
    }
    await executeOverlayCommand(
      engine,
      { action: 'submitCancellation', payload, location },
      now,
    )

    expect(engine.submitCancellation).toHaveBeenCalledWith(
      payload,
      now,
      now,
      expect.objectContaining({
        ...location,
        id: expect.any(String),
        addressStatus: 'pending',
      }),
    )
  })

  it('returns engine validation failures without trying a native write', async () => {
    const engine = engineDouble({
      arriveAtPickup: vi.fn().mockResolvedValue({
        ok: false,
        reason: 'not-at-pickup',
      }),
      getActiveShift: vi.fn().mockResolvedValue({
        ...activeShift,
        driverState: 'going-to-pickup',
      }),
    })
    const result = await executeOverlayCommand(engine, { action: 'swipe' }, now)

    expect(result).toEqual({ ok: false, reason: 'not-at-pickup' })
  })
})
