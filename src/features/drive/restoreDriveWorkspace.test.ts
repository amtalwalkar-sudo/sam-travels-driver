import { describe, expect, it, vi } from 'vitest'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import { restoreDriveWorkspace } from './restoreDriveWorkspace'

const activeShift: Shift = {
  id: 'shift-active' as never,
  startedAt: '2026-12-25T08:00:00.000Z',
  startOdometerKm: 12000,
  endedAt: null,
  endOdometerKm: null,
  status: 'active',
  driverState: 'going-to-pickup',
  stateEnteredAt: '2026-12-25T08:00:00.000Z',
  activeTripId: null,
}

const pendingShift: Shift = {
  ...activeShift,
  driverState: 'fare-pending',
  activeTripId: 'trip-pending' as never,
}

const pendingTrip: Trip = {
  id: 'trip-pending' as never,
  shiftId: pendingShift.id,
  pickupLegStartedAt: '2026-12-25T08:00:00.000Z',
  passengerStartedAt: '2026-12-25T08:15:00.000Z',
  endedAt: '2026-12-25T08:45:00.000Z',
  status: 'awaiting-fare',
  fareAmount: null,
  tollAmount: null,
  parkingAmount: null,
  fareSubmittedAt: null,
}

function stateSink() {
  return {
    setActiveShift: vi.fn(),
    setPendingFareTrip: vi.fn(),
    setPreviousShift: vi.fn(),
    setOdometer: vi.fn(),
    setOdometerConfirmed: vi.fn(),
    setWorkspaceRestored: vi.fn(),
    setMessage: vi.fn(),
    setLoading: vi.fn(),
  }
}

describe('restoreDriveWorkspace', () => {
  it('restores the active shift before the overlay readiness gate is released', async () => {
    const state = stateSink()
    const operations = {
      getActiveShift: vi.fn(async () => activeShift),
      getActiveTrip: vi.fn(async () => null),
      getLatestCompletedShift: vi.fn(async () => null),
    }

    await restoreDriveWorkspace(operations, state)

    expect(state.setActiveShift).toHaveBeenCalledWith(activeShift)
    expect(state.setWorkspaceRestored).toHaveBeenCalledWith(true)
    expect(state.setLoading).toHaveBeenCalledWith(false)
    expect(operations.getLatestCompletedShift).not.toHaveBeenCalled()
  })

  it('clears a stale fare form after the overlay has completed the trip', async () => {
    const state = stateSink()
    const operations = {
      getActiveShift: vi.fn(async () => activeShift),
      getActiveTrip: vi.fn(async () => null),
      getLatestCompletedShift: vi.fn(async () => null),
    }

    await restoreDriveWorkspace(operations, state)

    expect(state.setPendingFareTrip).toHaveBeenCalledWith(null)
    expect(operations.getActiveTrip).not.toHaveBeenCalled()
  })

  it('restores the fare-pending trip together with its active shift', async () => {
    const state = stateSink()
    const operations = {
      getActiveShift: vi.fn(async () => pendingShift),
      getActiveTrip: vi.fn(async () => pendingTrip),
      getLatestCompletedShift: vi.fn(async () => null),
    }

    await restoreDriveWorkspace(operations, state)

    expect(state.setActiveShift).toHaveBeenCalledWith(pendingShift)
    expect(state.setPendingFareTrip).toHaveBeenCalledWith(pendingTrip)
    expect(state.setWorkspaceRestored).toHaveBeenCalledWith(true)
  })

  it('prefills the next shift odometer from the previous completed shift', async () => {
    const previous = {
      ...activeShift,
      status: 'completed' as const,
      endedAt: '2026-12-25T18:00:00.000Z',
      endOdometerKm: 12125,
    }
    const state = stateSink()
    const operations = {
      getActiveShift: vi.fn(async () => null),
      getActiveTrip: vi.fn(async () => null),
      getLatestCompletedShift: vi.fn(async () => previous),
    }

    await restoreDriveWorkspace(operations, state)

    expect(state.setPreviousShift).toHaveBeenCalledWith(previous)
    expect(state.setOdometer).toHaveBeenCalledWith('12125')
    expect(state.setOdometerConfirmed).toHaveBeenCalledWith(false)
    expect(state.setWorkspaceRestored).toHaveBeenCalledWith(true)
  })

  it('keeps the workspace usable when only previous-shift lookup fails', async () => {
    const state = stateSink()
    const operations = {
      getActiveShift: vi.fn(async () => null),
      getActiveTrip: vi.fn(async () => null),
      getLatestCompletedShift: vi.fn(async () => {
        throw new Error('read failed')
      }),
    }

    await restoreDriveWorkspace(operations, state)

    expect(state.setMessage).toHaveBeenCalledWith(
      'The previous closing odometer could not be loaded.',
    )
    expect(state.setWorkspaceRestored).toHaveBeenCalledWith(true)
    expect(state.setLoading).toHaveBeenCalledWith(false)
  })

  it('preserves the active shift and reports a failed pending-trip restore', async () => {
    const state = stateSink()
    const operations = {
      getActiveShift: vi.fn(async () => pendingShift),
      getActiveTrip: vi.fn(async () => {
        throw new Error('trip read failed')
      }),
      getLatestCompletedShift: vi.fn(async () => null),
    }

    await restoreDriveWorkspace(operations, state)

    expect(state.setActiveShift).toHaveBeenCalledWith(pendingShift)
    expect(state.setPendingFareTrip).not.toHaveBeenCalled()
    expect(state.setMessage).toHaveBeenCalledWith(
      'Local storage unavailable; existing data is unchanged.',
    )
    expect(state.setWorkspaceRestored).not.toHaveBeenCalled()
    expect(state.setLoading).toHaveBeenCalledWith(false)
  })

  it('reports active-shift storage failure without releasing restoration readiness', async () => {
    const state = stateSink()
    const operations = {
      getActiveShift: vi.fn(async () => {
        throw new Error('storage unavailable')
      }),
      getActiveTrip: vi.fn(async () => null),
      getLatestCompletedShift: vi.fn(async () => null),
    }

    await restoreDriveWorkspace(operations, state)

    expect(state.setActiveShift).not.toHaveBeenCalled()
    expect(state.setWorkspaceRestored).not.toHaveBeenCalled()
    expect(state.setMessage).toHaveBeenCalledWith(
      'Local storage unavailable; existing data is unchanged.',
    )
    expect(state.setLoading).toHaveBeenCalledWith(false)
  })

  it('does not publish asynchronous results after the screen unmounts', async () => {
    const state = stateSink()
    const operations = {
      getActiveShift: vi.fn(async () => activeShift),
      getActiveTrip: vi.fn(async () => null),
      getLatestCompletedShift: vi.fn(async () => null),
    }

    await restoreDriveWorkspace(operations, state, () => false)

    expect(state.setActiveShift).not.toHaveBeenCalled()
    expect(state.setWorkspaceRestored).not.toHaveBeenCalled()
    expect(state.setLoading).not.toHaveBeenCalled()
  })
})
