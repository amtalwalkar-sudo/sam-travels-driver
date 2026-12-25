# Delivery roadmap

Each stage is delivered as a small, testable vertical slice. Acceptance criteria are refined when implementation begins.

## 1. Repository foundation

- [x] Establish TypeScript, React, Vite, Capacitor, and the initial application shell.
- [x] Establish strict type checking, linting, unit tests, formatting checks, and GitHub Actions CI.
- [x] Commit the dependency lockfile.
- [x] Verify successful PWA CI and Android build runs on GitHub Actions.
- [ ] Keep the latest main-branch CI green after every merge.

## 2. Shared PWA and Android foundation

- [x] Generate and configure the native Android project.
- [x] Establish shared application and repository contracts.
- [x] Add browser IndexedDB and native Android SQLite repository adapters.
- [x] Add the Capacitor bridge to the Android SQLite coordinator.
- [x] Add the native floating-overlay service.
- [x] Verify that the overlay reads the active-shift status from the same SQLite database used by the PWA.
- [ ] Verify full shared workflow updates, timers, process recreation, and restoration on a physical Android device.
- [ ] Establish stable Android signing and increasing release version codes for safe in-place updates.

## 3. Confirmed driver workflow

- [x] Agree and document shift start/end, odometer confirmation, trip/cancellation transitions, state timers, Uber-style swipe bar, and GPS snapshot/geocoding behavior.
- [x] Freeze the confirmed product workflow in [Driver Workflow](./DRIVER_WORKFLOW.md).

## 4. Installation, recovery, and readiness

- [x] Restore the locally persisted active shift when the app opens.
- [ ] Distinguish first launch, normal launch, app update, reinstallation, and backup restoration.
- [ ] Check declared input-data prerequisites and Android permissions/capabilities at startup.
- [ ] Guide the driver through missing essential information while keeping non-essential permissions non-blocking.
- [ ] Integrate verified backup recovery for fresh installations when the Backup and Recovery Engine is implemented.

No vehicle or driver profile fields are mandatory yet. The readiness design must allow future requirements to be added without redesigning startup.

## 5. Shift lifecycle

- [x] Start a shift locally with a mandatory starting odometer and event timestamp.
- [x] Prevent a second active shift.
- [x] Prefill the previous completed shift's closing odometer and require explicit confirmation or editing.
- [x] Restore the active shift when the app reopens and re-establish the overlay when permission is available.
- [x] End a shift from the PWA with a mandatory closing odometer and validation.
- [x] Prevent shift end during a passenger trip or while fare entry is pending.
- [x] Close the overlay only after the local end-shift commit succeeds.
- [x] Preserve active shifts overnight unless the driver explicitly ends them.
- [ ] Verify process-death, device-restart, and end-to-end Android restoration on a physical device.

## 6. Trip state and timers

- [x] Persist Going to Pickup → Start Trip → End Trip transitions through the Driver Operations Engine.
- [x] Store state-entry timestamps and derive HH:MM:SS timers rather than persisting a ticking counter.
- [x] Show the shared driver state and timer in the PWA and native overlay.
- [x] Add PWA swipe actions for Start Trip and End Trip.
- [x] Complete the required fare form after End Trip and return to Going to Pickup after its local commit.
- [x] Persist fare, optional toll and parking amounts with the completed trip in one local transaction.
- [x] Restore the pending trip and fare form after app restart; allow a zero fare when no fare was collected.
- [ ] Persist fare-form drafts incrementally before submission.
- [x] Add cancellation type and fee submission, stored separately from completed trips, then return to Going to Pickup with a fresh timer.
- [ ] Implement native overlay swipe commands through the same authoritative workflow path.
- [ ] Verify trip state, timer continuity, and overlay synchronization on a physical Android device.

## 7. Fuel, odometer, timeline, history, and export

- [ ] Record fuel quantity, price, amount, odometer, and event time; support partial and full refills.
- [ ] Present one chronological operational timeline and separate event time from record creation time.
- [ ] Support traceable corrections, missed/delayed entries, history, and human-readable export.

## 8. Offline resilience and recovery

- [ ] Verify offline shift, trip, fare, fuel, timeline, and draft workflows.
- [ ] Verify transaction recovery, integrity checks, and storage-failure handling.
- [ ] Add versioned migrations with rollback and preservation behavior.
- [ ] Verify PWA and Android recovery after process recreation and device restart.

## 9. Backup and release

- [ ] Implement the central Backup and Recovery Engine.
- [ ] Enable daily automatic encrypted Dropbox backups by default, with safe offline queuing and retry.
- [ ] Add appropriate important-change backups, manual backup, and visible backup health.
- [ ] Implement six-digit PIN-based recovery and multiple verified backup generations.
- [ ] Verify fresh-install restore without risking the existing database.
- [ ] Build distributable APKs with a stable protected signing key and increasing version codes.
- [ ] Verify that an APK update installs over the previous signed version and preserves local data.
- [ ] Publish one stable latest-APK download URL.

## Deferred

The Financial Intelligence Engine, multi-vehicle/fleet support, multi-driver support, continuous GPS tracking, live cloud sync, predictive analytics, and recommendations remain future work.
