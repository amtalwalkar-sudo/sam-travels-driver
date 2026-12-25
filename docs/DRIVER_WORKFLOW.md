# Driver workflow specification

Status: confirmed product workflow
Scope: first-release single-driver, single-vehicle workflow
Last updated: 2026-12-25

This document is the product reference for shift, trip, overlay, timer, and event-location behavior. Detailed screen styling and gesture thresholds may be refined later without changing the business rules below.

## 1. Product interaction principles

- The PWA is the control centre for starting and ending a shift.
- The native Android overlay is the driver's companion during an active shift.
- The PWA and overlay are two presentation surfaces over one authoritative, locally persisted Driver Operations Engine state.
- Both surfaces use the same commands, validation, transitions, records, and timers. Neither surface may maintain a competing workflow or write operational records directly.
- Both surfaces update automatically when the shared state changes. The driver must not manually refresh either surface.
- The driver-facing interaction uses an Uber-style swipe bar in both PWA and native overlay. The visual design should be simple and focused; modern visual styling can be refined after behavior is proven.
- Show only information and actions relevant to the current state.
- All core actions work offline. A GPS or geocoding failure must never block a shift, trip, cancellation, or fare operation.

## 2. Shift start in the PWA

1. The driver opens the PWA.
2. Before starting a shift, the driver must enter the starting odometer.
3. On the second and later shifts, prefill the value from the previous shift's closing odometer. The prefilled value is a suggestion, not an automatic confirmation.
4. The driver must explicitly confirm the prefilled value or edit it before starting.
5. The driver submits Start Shift. The odometer and shift-start event are committed locally before success is shown.
6. The shift start timestamp is recorded. The app does not display a continuously running shift timer.
7. The native overlay appears automatically after the shift has successfully started. It must not appear as an active shift overlay before this point.
8. The first operational state is Going to Pickup. Its timer begins at the shift/first-leg start and its location snapshot is requested at the transition.

A missing or inaccurate GPS fix must not prevent shift start. The odometer remains mandatory.

## 3. Driver states and transitions

There are three driver-facing operational states. The state timer is displayed in HH:MM:SS and measures elapsed time since entering the current state.

### Going to Pickup

Meaning: the driver is travelling from the garage at the beginning of the shift, or from the previous trip/cancellation location, towards the next passenger pickup.

Available actions:

- Swipe to Start Trip when the passenger has boarded and the actual passenger ride is beginning.
- Cancel the ride when the driver reaches the pickup and the ride is not proceeding.

The timer begins when this state is entered. After a completed trip or submitted cancellation, a fresh Going to Pickup state and timer begin for the next pickup journey.

### Start Trip (passenger onboard / ride in progress)

Meaning: the passenger has boarded and the actual ride has started. The state timer measures travel with the passenger.

Entry:

- The driver swipes from Going to Pickup to Start Trip.
- The transition captures the pickup/start event time and requests a GPS snapshot.

Available action:

- Swipe End Trip when the passenger ride is complete.

The state timer stops at the End Trip event. The End Trip action opens the fare form. The driver cannot end the shift while in this state.

### End Trip (completion action)

End Trip is the driver's completion action from the passenger-onboard state. It records the ride end time and requests a GPS snapshot at the destination, then opens the fare form.

Required fare form:

- Fare amount: mandatory. A genuine zero value must be distinguishable from a missing value and should be accepted only if business validation allows it.
- Toll: optional.
- Parking: optional.

On successful local submission, the completed trip and its fare/toll/parking entries are committed consistently, and the driver returns to Going to Pickup with a new timer. The UI must not show success before the local transaction is durable.

### Cancellation

Cancellation is available while in Going to Pickup, after the driver reaches the pickup and before the passenger ride starts. It is not an action during an active passenger ride.

Required cancellation form:

- Cancellation type: driver cancellation or passenger cancellation; the driver selects one.
- Cancellation fee: required field, with zero allowed to represent no fee received.

On successful local submission:

- The cancellation is recorded separately from passenger trips against the current pickup attempt.
- The cancellation event time and location snapshot are retained.
- The driver returns to Going to Pickup with a fresh timer for the next pickup journey.

The cancellation record retains event time separately from record time. Zero cancellation fees are valid. Cancellation submission atomically stores the cancellation and the next-pickup state.

The cancellation record retains event time separately from record time. Zero cancellation fees are valid. Cancellation submission atomically stores the cancellation and the next-pickup state.

A cancellation is not a completed passenger trip and must not be represented as one.

## 4. Shift end in the PWA

- Shift end is initiated only from the PWA, not from the overlay.
- Shift end is allowed only while the driver is in Going to Pickup, with no active passenger trip and no unresolved required fare/cancellation submission.
- The driver enters the closing odometer. The starting odometer is shown as a sanity-check reference.
- Closing odometer is mandatory and must not be lower than the shift starting odometer. Additional consistency checks may compare it with known odometer entries, without silently changing user data.
- The driver confirms End Shift. The closing odometer and shift-end timestamp are committed locally.
- The overlay is stopped/closed after the shift-end commit succeeds.
- The app records shift start and end timestamps for history and future calculations, but does not display a shift-duration timer.
- An active shift is never automatically ended because of app closure, Android process death, reboot, or loss of internet.

## 5. State timers and timestamps

- Each state has its own elapsed timer, displayed as HH:MM:SS.
- Going to Pickup measures the current journey towards a pickup.
- Start Trip measures the passenger-onboard ride.
- A completed or cancelled attempt ends its current state interval; the next Going to Pickup interval starts after the successful completion/cancellation commit.
- Timers derive from persisted state-entry timestamps and a reliable current clock. They must not depend on a screen being open, a JavaScript interval surviving, or the overlay remaining visible.
- Minimize/reopen, PWA/overlay switching, process recreation, and device restart must not reset a timer.
- Persist actual event timestamps independently of display timers. Store UTC timestamps and retain local timezone context for interpretation/display.
- Also distinguish event time from record creation/commit time.
- If device time changes, preserve the stored event timestamps and avoid rewriting history. Clock uncertainty can be surfaced diagnostically rather than silently fabricating elapsed time.

## 6. Overlay presentation and gestures

The overlay is a native Android floating surface, not a second workflow engine.

Presentation modes:

- Expanded swipe bar: current state, HH:MM:SS timer, and the relevant next action(s).
- Compact bar: reduced information while retaining current state and timer.
- Edge bubble: small minimized bubble docked to either the left or right screen edge, displaying the current state's HH:MM:SS timer.

Gestures and behavior:

- Uber-style swipe interactions are required in both PWA and overlay.
- The driver can drag the overlay horizontally and dock it to the left or right edge.
- Dragging it beyond the upper screen boundary minimizes it into the edge bubble.
- Tapping the bubble restores the overlay.
- The timer continues while minimized.
- Important actions must have clear labels, intentional swipe thresholds, and protection against accidental or duplicate submissions.
- After fare or cancellation submission, the bar returns to Going to Pickup.
- The overlay appears automatically on successful shift start and closes automatically on successful shift end.
- Android may stop the process. A foreground service and platform lifecycle handling may be used, but the product must rely on durable state and restoration, not a promise that Android will never stop it.

The exact visual appearance, dimensions, animation, swipe distance, and haptic feedback are design details to refine during implementation. They must not change the workflow semantics.

## 7. GPS snapshots and reverse geocoding

Capture a GPS snapshot at each meaningful state transition:

- Shift start / initial Going to Pickup departure.
- Going to Pickup to Start Trip (pickup/start point).
- End Trip (passenger destination).
- Cancellation at pickup.
- Entry into the next Going to Pickup leg after a completed trip or cancellation, where a distinct transition snapshot is available.

A snapshot should include:

- Stable snapshot ID.
- Latitude and longitude.
- Capture timestamp.
- Accuracy in metres.
- Provider/source metadata and freshness.
- Related shift, trip or cancellation, and transition/event IDs.
- Reverse-geocoding status.
- Resolved locality and state when available.

Location is descriptive context, not a prerequisite for the operational event. If permission is denied, the fix is unavailable, or accuracy is poor, record the appropriate status and continue the business operation. Never invent coordinates or locality names.

Reverse geocoding:

- Coordinates are saved locally immediately, even while offline.
- Locality and state names are descriptive metadata resolved later from the saved coordinates.
- If internet is unavailable, create a small durable pending geocoding task. Process it when connectivity becomes available.
- Use connectivity-aware, constraint-based background work with bounded retries/backoff. Do not poll GPS, repeatedly wake the device, hold a wake lock, or keep a service alive solely to geocode.
- Cache successful coordinate-to-place resolutions where appropriate and avoid duplicate requests.
- A geocoding failure leaves the original coordinates intact and can be retried later.
- Geocoding, network, or background-task failure never rolls back or blocks a committed shift/trip/cancellation/fare operation.
- Do not introduce continuous GPS tracking in this release.

## 8. Offline, recovery, and integrity rules

- The local device database is the source of truth. Internet is not required for any workflow in this document.
- Every state transition and business submission is durably saved before it is presented as successful.
- Use stable record IDs and operation IDs with transactional, idempotent writes.
- Repeated taps/retries must not create duplicate trips, cancellations, fares, or state transitions.
- Persist drafts incrementally, especially fare and cancellation forms.
- On app/overlay closure, process death, or reboot, restore the active shift, active state, timer start, and recoverable draft from local storage.
- Never infer that a trip ended or a shift ended from process death or elapsed wall-clock time.
- If a commit result is uncertain after interruption, query the operation ID and return the already-committed result or restore the draft; do not blindly create a second record.
- PWA and overlay must observe the same committed state through the shared application/persistence contracts. UI state is never the authority.

## 9. Modularity and change boundaries

Keep these responsibilities independently changeable behind stable contracts:

- Shift lifecycle and odometer rules.
- Trip lifecycle and state-transition rules.
- Fare and cancellation records/forms.
- State timer/time calculations.
- GPS capture and snapshot persistence.
- Reverse geocoding and its retry queue.
- Overlay presentation, docking, minimization, and gestures.
- PWA presentation.
- Shared application use cases and persistence adapters.

The PWA and overlay may have different presentation code, but must not duplicate domain rules or operational persistence. Changes to visual styling must not require rewriting business rules; changes to GPS/geocoding must not affect trip commits; and changes to fare fields must not alter shift lifecycle behavior.

## 10. Acceptance checks before calling the workflow complete

- Starting odometer is mandatory; previous closing odometer is prefilled on later shifts and requires explicit confirmation.
- Starting a shift from PWA opens the overlay only after local commit.
- PWA and overlay show the same state and HH:MM:SS timer without manual refresh.
- Going to Pickup timer starts at the start of the leg and restarts after completed/cancelled work.
- Start Trip begins only when the passenger has boarded; its timer ends at End Trip.
- Cancellation is available from Going to Pickup, records selected cancellation type and required fee, and returns to a fresh Going to Pickup state.
- End Trip records destination/time, requires fare, allows optional toll and parking, and returns to Going to Pickup.
- Shift end is unavailable during an active passenger ride and is available in Going to Pickup only after required work is resolved.
- Closing odometer is mandatory and checked against the starting odometer.
- Shift timestamps are stored but no shift timer is displayed.
- Every meaningful transition attempts a GPS snapshot without blocking the workflow.
- Offline snapshots are queued for later reverse geocoding; the queue does not continuously wake the device or drain battery through polling.
- Process death/restart restores the active state and timer without inventing completion.
- Duplicate taps and uncertain retries cannot create duplicate business records.
