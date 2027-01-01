import { createContext, useContext, type ReactNode } from 'react'
import type { DriverOperationsEngine } from '../application/driver-operations/DriverOperationsEngine'
import type { PendingGeoLocationSnapshot } from '../domain/shared/GeoLocation'

type DriverOperations = Pick<
  DriverOperationsEngine,
  | 'getActiveShift'
  | 'getActiveTrip'
  | 'getLatestCompletedShift'
  | 'getLatestFuelEntry'
  | 'getTimelineSource'
  | 'getTimelineCorrections'
  | 'recordCorrection'
  | 'startShift'
  | 'endShift'
  | 'startPickupLeg'
  | 'arriveAtPickup'
  | 'startTrip'
  | 'endTrip'
  | 'submitFare'
  | 'submitCancellation'
  | 'recordFuel'
>

interface OverlayPort {
  getStatus(): Promise<{
    supported: boolean
    permissionGranted: boolean
    running: boolean
  }>
  start(): Promise<{ started: boolean }>
  stop(): Promise<{ stopped: boolean }>
  consumePendingAction(): Promise<{ action: string | null }>
  minimize(): Promise<void>
  restoreSwipeBarAfterFormSubmit(): Promise<void>
}

export interface DriverRuntime {
  operations: DriverOperations
  overlay: OverlayPort
  getLatestLocationSnapshot(): PendingGeoLocationSnapshot | null
  captureLocationSnapshot(): Promise<PendingGeoLocationSnapshot | null>
  requestAddressEnrichment(): void
  isNativePlatform(): boolean
}

const DriverRuntimeContext = createContext<DriverRuntime | null>(null)

export function DriverRuntimeProvider({
  value,
  children,
}: {
  value: DriverRuntime
  children: ReactNode
}) {
  return (
    <DriverRuntimeContext.Provider value={value}>
      {children}
    </DriverRuntimeContext.Provider>
  )
}

export function useDriverRuntime(): DriverRuntime {
  const runtime = useContext(DriverRuntimeContext)
  if (!runtime) throw new Error('Driver runtime is not available.')
  return runtime
}
