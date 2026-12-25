# Delivery roadmap

Each stage must be implemented as a small, testable vertical slice. Acceptance criteria are refined when that stage begins.

## 1. Repository foundation

- [x] Establish TypeScript, React, Vite, and Capacitor configuration.
- [x] Establish strict type checking, linting, unit tests, and CI workflow.
- [x] Add initial application shell and shift-domain validation.
- [ ] Verify CI on a GitHub-triggered run and commit the resolved lockfile.

## 2. Shared PWA and Android foundation

- [ ] Generate and configure the native Android project.
- [ ] Establish the shared application/repository contracts.
- [ ] Prove PWA and native overlay observe the same persisted workflow state.
- [ ] Prove native bridge communication, process recreation, and restoration.
- [ ] Build a GitHub-hosted debug APK for device testing.

## 3. Shift lifecycle

- [ ] Start shift with odometer and event timestamp.
- [ ] Restore active shift after app/process/device interruption.
- [ ] End shift with odometer, unresolved-work checks, and summary.
- [ ] Preserve active shift overnight unless explicitly ended.

## 4. Trip lifecycle and overlay

- [ ] Start, update, complete, cancel, and recover trips.
- [ ] Implement compact draggable swipe bar and swipeable trip events.
- [ ] Expand the overlay to the fare form and collapse after successful submission.
- [ ] Ensure overlay and PWA share the same trip state and validation.

## 5. Fare and cancellation

- [ ] Support fare and cancellation submissions.
- [ ] Validate inputs and prevent duplicate submissions.
- [ ] Make commit/retry behavior safe when the network disappears or confirmation is interrupted.
- [ ] Preserve drafts through navigation, keyboard, and process lifecycle events.

## 6. Fuel and odometer

- [ ] Record quantity, price, amount, odometer, and event time.
- [ ] Support partial and full refills.
- [ ] Support traceable corrections and missed/delayed entries.

## 7. Timeline and history

- [ ] Present one chronological operational timeline.
- [ ] Separate event time from record creation time.
- [ ] Provide history and human-readable export.

## 8. Offline resilience and recovery

- [ ] Verify offline shift, trip, fare, fuel, timeline, and draft workflows.
- [ ] Verify transaction recovery, integrity checks, and storage failure handling.
- [ ] Add versioned migrations with rollback/preservation behavior.

## 9. Backup and release

- [ ] Implement encrypted Dropbox backup and PIN-based recovery.
- [ ] Verify fresh-install restore and multiple verified generations.
- [ ] Build and sign APK through GitHub Actions.
- [ ] Verify upgrade installation preserves existing data.
- [ ] Publish one stable latest-APK download URL.

## Deferred

Financial intelligence, multi-vehicle/fleet support, multi-driver support, continuous GPS tracking, cloud sync, predictive analytics, and recommendations remain future work.
