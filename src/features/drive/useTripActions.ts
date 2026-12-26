import { useState } from 'react'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import { driverOperations } from '../../app/driverOperations'
import { captureLocationSnapshot } from '../../infrastructure/platform/LocationSnapshot'

interface Options {
  setActiveShift: (shift: Shift | null) => void
  setPendingFareTrip: (trip: Trip | null) => void
  setMessage: (message: string) => void
}

export function useTripActions(options: Options) {
  const [tripBusy, setTripBusy] = useState(false)

  async function startPickupLeg() {
    options.setMessage('')
    setTripBusy(true)
    try {
      const location = await captureLocationSnapshot()
      const result = await driverOperations.startPickupLeg(
        new Date().toISOString(),
        location,
      )
      if (result.ok) {
        options.setActiveShift(result.shift)
        options.setMessage('Pickup leg started.')
      } else if (result.reason === 'shift-not-active') {
        options.setMessage('Start a shift before going to pickup.')
      } else {
        options.setMessage('Go to Pickup is only available while Idle.')
      }
    } catch {
      options.setMessage(
        'The pickup leg could not be saved. Your shift remains unchanged.',
      )
    } finally {
      setTripBusy(false)
    }
  }

  async function startTrip() {
    options.setMessage('')
    setTripBusy(true)
    try {
      const location = await captureLocationSnapshot()
      const result = await driverOperations.startTrip(
        new Date().toISOString(),
        location,
      )
      if (result.ok) {
        options.setActiveShift(result.shift)
        options.setMessage('Passenger trip started.')
      } else if (result.reason === 'shift-not-active')
        options.setMessage('Start a shift before starting a passenger trip.')
      else if (result.reason === 'trip-already-active')
        options.setMessage('A passenger trip is already active.')
      else if (result.reason === 'fare-pending')
        options.setMessage(
          'Submit the previous fare before starting another trip.',
        )
      else if (result.reason === 'event-before-state')
        options.setMessage(
          'The trip start time is earlier than the current pickup leg.',
        )
      else if (result.reason === 'invalid-event-time')
        options.setMessage('The trip start time is invalid.')
      else options.setMessage('Start the ride only while Going to Pickup.')
RUN  v3.2.4 /home/runner/work/sam-travels-driver/sam-travels-driver
✓ src/features/drive/restoreDriveWorkspace.test.ts (7 tests) 10ms
✓ src/application/driver-operations/DriverOperationsEngine.workflow.test.ts (1 test) 10ms
✓ src/application/driver-operations/DriverOperationsEngine.test.ts (28 tests) 77ms
✓ src/application/driver-operations/DriverOperationsEngine.failure.test.ts (5 tests) 18ms
✓ src/domain/corrections/Correction.test.ts (7 tests) 6ms
✓ src/domain/fuel/FuelEntry.test.ts (9 tests) 5ms
✓ src/app/surfaces/SurfaceComposition.test.tsx (5 tests) 15ms
✓ src/app/shell/ArchitectureComposition.integration.test.tsx (2 tests) 23ms
✓ src/app/navigation/NavigationRegistry.test.ts (6 tests) 6ms
❯ src/domain/timeline/Timeline.test.ts (1 test | 1 failed) 311ms
  × buildTimeline > projects operational records in event-time order without inventing record times 309ms
    → expected 'Started travelling to the pickup' to contain 'GPS 19.07600, 72.87770'
✓ src/app/layout/ResponsiveLayout.test.tsx (11 tests) 14ms
✓ src/app/shell/ShellComposition.test.tsx (4 tests) 12ms
✓ src/domain/shift/Shift.test.ts (10 tests) 4ms
✓ src/domain/trip/Trip.test.ts (6 tests) 4ms
✓ src/app/surfaces/SurfaceDefinition.test.ts (3 tests) 5ms
✓ src/app/components/AppNavigation.test.tsx (3 tests) 6ms
✓ src/features/drive/components/DriverStatePanel.test.tsx (4 tests) 14ms
✓ src/features/drive/overlayLifecycle.test.ts (6 tests) 5ms
✓ src/features/drive/cancellationDraft.test.ts (3 tests) 4ms
✓ src/app/features/FeatureDefinition.test.ts (6 tests) 6ms
✓ src/app/AppShell.test.tsx (1 test) 13ms
✓ src/app/layout/LayoutRegion.test.tsx (2 tests) 13ms
✓ src/features/drive/components/CancellationEntryForm.test.tsx (1 test) 20ms
✓ src/features/drive/components/ShiftSetupForm.test.tsx (1 test) 28ms
✓ src/features/drive/components/FareEntryForm.test.tsx (1 test) 18ms
✓ src/app/components/SwipeAction.test.tsx (2 tests) 3ms
✓ src/domain/shift/operationalDate.test.ts (4 tests) 3ms
✓ src/application/shared/OperationId.test.ts (2 tests) 3ms
✓ src/features/drive/useDriveController.test.ts (1 test) 3ms
FAIL  src/domain/timeline/Timeline.test.ts > buildTimeline > projects operational records in event-time order without inventing record times
❯ src/domain/timeline/Timeline.test.ts:115:7
   113|     expect(
   114|       entries.find((entry) => entry.type === 'pickup-leg-started')?.de…
   115|     ).toContain('GPS 19.07600, 72.87770')
      |       ^
   116|     expect(
   117|       entries.find((entry) => entry.type === 'trip-started')?.detail,
Test Files  1 failed | 28 passed (29)
     Tests  1 failed | 141 passed (142)
  Start at  01:19:40
  Duration  3.62s (transform 710ms, setup 0ms, collect 1.74s, tests 660ms, environment 11ms, prepare 2.64s)
❯ src/domain/timeline/Timeline.test.ts:115:7
    } catch {
      options.setMessage(
        'The trip could not be saved. Your shift remains unchanged.',
      )
    } finally {
      setTripBusy(false)
    }
  }

  async function endTrip() {
    options.setMessage('')
    setTripBusy(true)
    try {
      const location = await captureLocationSnapshot()
      const result = await driverOperations.endTrip(
        new Date().toISOString(),
        location,
      )
      if (result.ok) {
        options.setActiveShift(result.shift)
        options.setPendingFareTrip(result.trip)
        options.setMessage('Trip ended. Fare entry is now required.')
      } else if (result.reason === 'shift-not-active')
        options.setMessage('There is no active shift.')
      else if (result.reason === 'no-active-trip')
        options.setMessage('There is no passenger trip to end.')
      else if (result.reason === 'trip-not-found')
        options.setMessage('The active trip record could not be found.')
      else if (result.reason === 'end-before-start')
        options.setMessage('Trip end time cannot be before passenger boarding.')
      else
        options.setMessage(
          'The trip could not be ended with the supplied time.',
        )
    } catch {
      options.setMessage(
        'The trip could not be saved. Your current state is unchanged.',
      )
    } finally {
      setTripBusy(false)
    }
  }

  return { tripBusy, startPickupLeg, startTrip, endTrip }
}
