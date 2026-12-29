import type { DriverOperationsEngine } from '../application/driver-operations/DriverOperationsEngine'
import type { CancellationSubmission } from '../domain/trip/Cancellation'
import type { FareSubmission } from '../domain/trip/Trip'
import {
  canonicalizeGeoLocationCapture,
  type GeoLocationCapture,
  type GeoLocationSnapshot,
} from '../domain/shared/GeoLocation'

export type OverlayCommand =
  | {
      action: 'swipe'
      location?: GeoLocationCapture | GeoLocationSnapshot | null
    }
  | { action: 'submitFare'; payload: FareSubmission }
  | {
      action: 'submitCancellation'
      payload: CancellationSubmission
      location?: GeoLocationCapture | GeoLocationSnapshot | null
    }

export type OverlayCommandResult = {
  ok: boolean
  reason?: string
  nextAction?: 'open-fare-form' | 'refresh-overlay'
  outcome?: string
}

/**
 * Routes every floating operational action through the canonical application
 * engine. Native Android supplies raw coordinates; this boundary assigns the
 * one snapshot identity and canonical pending shape before persistence.
 */
export async function executeOverlayCommand(
  engine: DriverOperationsEngine,
  command: OverlayCommand,
  now: string,
): Promise<OverlayCommandResult> {
  if (command.action === 'submitFare') {
    const result = await engine.submitFare(command.payload, now)
    return result.ok
      ? { ok: true, outcome: result.outcome, nextAction: 'refresh-overlay' }
      : { ok: false, reason: result.reason }
  }

  const location = canonicalizeGeoLocationCapture(command.location)

  if (command.action === 'submitCancellation') {
    const result = await engine.submitCancellation(
      command.payload,
      now,
      now,
      location,
    )
    return result.ok
      ? { ok: true, outcome: result.outcome, nextAction: 'refresh-overlay' }
      : { ok: false, reason: result.reason }
  }

  const shift = await engine.getActiveShift()
  if (!shift) return { ok: false, reason: 'shift-not-active' }

  switch (shift.driverState) {
    case 'idle': {
      const result = await engine.startPickupLeg(now, location)
      return result.ok
        ? { ok: true, outcome: result.outcome, nextAction: 'refresh-overlay' }
        : { ok: false, reason: result.reason }
    }
    case 'going-to-pickup': {
      const result = await engine.arriveAtPickup(now, location)
      return result.ok
        ? { ok: true, outcome: result.outcome, nextAction: 'refresh-overlay' }
        : { ok: false, reason: result.reason }
    }
    case 'at-pickup': {
      const result = await engine.startTrip(now, location)
      return result.ok
        ? { ok: true, outcome: result.outcome, nextAction: 'refresh-overlay' }
        : { ok: false, reason: result.reason }
    }
    case 'passenger-onboard': {
      const result = await engine.endTrip(now, location)
      return result.ok
        ? { ok: true, outcome: result.outcome, nextAction: 'open-fare-form' }
        : { ok: false, reason: result.reason }
    }
    case 'fare-pending':
      return { ok: true, nextAction: 'open-fare-form' }
    default:
      return { ok: false, reason: 'unsupported-driver-state' }
  }
}
