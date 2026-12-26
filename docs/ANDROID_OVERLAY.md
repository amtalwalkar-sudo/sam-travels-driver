# Native Android floating overlay

## Architecture and workflow

The Android floating overlay is a native presentation layer over the same local
operational data and the same TypeScript Driver Operations Engine used by the
PWA. It must not implement separate business rules or create duplicate records.

- The foreground service owns overlay presentation, swipe/drag gestures, timer
  display, and lifecycle only.
- A private, headless WebView runs the compiled TypeScript engine and routes
  operational commands through the shared repository contract to the same SQLite
  database used by the Android app.
- Overlay actions do not launch or foreground MainActivity. Shift administration
  (start/end and odometer confirmation) remains in the PWA.
- A successful shift start starts the overlay; a successful shift end stops it.
- The overlay has no Fuel shortcut or Fuel form.
- Fare and cancellation submissions use the shared engine and local database.
  The native presentation may differ slightly from the PWA, but primary control
  placement and interaction patterns must remain predictable.

## Required state sequence

1. **Idle** — swipe to start Going to Pickup.
2. **Going to Pickup** — swipe means Arrived at Pickup. It must not start a
   passenger trip and must not offer Cancel Pickup.
3. **At Pickup** — swipe means Start Trip. Cancel Pickup is available only in
   this state.
4. **Passenger Trip** — swipe means End Trip; a successful end opens Fare Entry.
5. **Fare Pending** — fare is required (₹0 is valid); toll and parking are
   optional. A successful save returns to Idle/Going to Pickup.
6. **Cancellation Entry** — driver/passenger type plus fee (₹0 is valid). A
   successful save returns to Idle/Going to Pickup.

Every transition is validated and committed by the shared Driver Operations
Engine. A failed write must leave the current state/form intact and must not
show success.

## Cancellation draft recovery

The native cancellation form persists the selected cancellation type and fee as
the driver edits them. The draft is keyed to the active shift and pickup leg,
restored when the form is reopened or the service is recreated, retained after a
failed save or dismissal, and cleared only after the engine confirms a
successful cancellation commit. PWA cancellation drafts are persisted separately
in browser storage for the same workflow.

## Overlay presentation and lifecycle

- The expanded overlay uses a full-width swipe bar.
- Dragging upward beyond the top edge minimizes it to a timer bubble; the bubble
  shows the current state/timer and can be docked left or right.
- The expanded bar is translucent while remaining readable. Operational forms
  may occupy an opaque full-screen surface when necessary.
- The timer is derived from the authoritative state-entry timestamp, not a
  separate overlay timer.
- The service must re-read durable state after recreation and must not assume
  Android will keep it alive indefinitely.
- Overlay permission is optional for core operations and must be checked before
  service start. The startup permission prompt must not block offline driver
  operations when declined.

## GPS and offline guarantees

GPS is best-effort and must never block an operational save. The target behavior
is one timestamped snapshot at each applicable event (pickup leg start, pickup
arrival, passenger trip start/end, cancellation, fuel, and shift start/end where
supported), with an explicit unavailable value when the provider or permission
is unavailable. No continuous tracking is required. Offline operation and local
persistence must work without network access.

The overlay's current headless command path does not yet prove that all of these
snapshots are captured and persisted. In particular, pickup-arrival and
shift-boundary snapshots, and Android overlay GPS capture, remain software
release blockers until their data model, persistence mapping, and tests are
verified.

## Software and physical acceptance

Software checks must cover command routing, valid/invalid transitions,
shared-engine persistence, idempotent retries, draft recovery, and offline
operation. A successful Android compile is not proof of runtime overlay
behavior.

Physical-device checks are still required for:
- overlay permission prompt/revocation and service lifecycle;
- full-width swipe gestures, top-edge minimization, bubble docking, and
  translucency;
- overlay operation without foregrounding MainActivity;
- keyboard visibility, form recovery, and submit behavior;
- process recreation and synchronization with the PWA;
- actual GPS permission/provider behavior and snapshot timestamps.
