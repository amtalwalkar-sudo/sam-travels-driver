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
- Fare and cancellation use the same shared React `FareEntryForm` and
  `CancellationEntryForm` components and form contract as the PWA. The overlay
  renders them in its own WebView form surface; it does not bring MainActivity
  forward or create native-only business forms.
- The PWA may host the forms in a modal/contextual surface while the overlay
  uses an opaque full-screen surface. Primary field and submit-target placement,
  validation, draft behavior, and business commands remain shared and predictable.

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

GPS is best-effort and must never block an operational save. The PWA requests
one-shot snapshots at shift start/end, pickup-leg start, pickup arrival,
passenger trip start/end, cancellation, and fuel save. The Android overlay reads
a recent cached Android LocationManager fix (no older than two minutes) for
swipe and cancellation commands; it does not wait for a fresh hardware fix. If
permission or a usable fix is unavailable, the engine receives null and still
commits the operational action. No continuous tracking or network access is
required.

Shift start/end and pickup-arrival snapshots are represented in the domain
records and Android SQLite schema, including a versioned migration. Trip and
cancellation history retain pickup-arrival snapshots, and the timeline displays
available coordinates, accuracy, and capture timestamps. Remaining GPS checks
are freshness/provider behavior on real Android hardware and verification that
the migration preserves existing user data.

## Software verification and physical acceptance

At verified Delivery 1 code commit `553161f35289890eaf162dda6c7d4721e338aa76` (2026-12-28), all four exact-SHA
workflows passed: push CI `52210857156`, push Android Build `52210857191`,
PR CI `52210861034`, and PR Android Build `52210860994`. The push Android
workflow also completed the signed APK build and emulator in-place package
update from the published v16 APK.

Android instrumentation reported **22/22 tests passing**, covering the
historical SQLite upgrades (v8→v13 and v12→v13), failed migration rollback,
transaction rollback, operation idempotency/replay, active workflow-state
recovery, and overlay fare/cancellation form regressions.

The host-controlled lifecycle script then passed separate fare and cancellation
draft scenarios: it created each draft through the real shared WebView form,
terminated the app process without clearing app data, verified a new process ID
and sticky foreground-service recovery (fare PID `2784 → 2878`,
cancellation PID `3225 → 3317`), reopened each form in a fresh instrumentation
invocation, submitted once, and asserted one business record and one durable
receipt. The tests address the actual form inputs by contract IDs
`fare-amount` and `cancellation-fee`, and wait for the durable SQLite commit
before checking the result. The run also verified committed passenger-trip
recovery after app-process death (PID `3570 → 3664`) and overlay restoration
after emulator reboot through `BOOT_COMPLETED` (service PID `1870`).

These results establish automated emulator/software verification only. They do
not establish physical-device acceptance or prove preservation of populated
operational data during an in-place update. The cancellation process-death
scenario covers the valid zero-fee path; dedicated non-zero fee entry coverage
remains additional regression work.

The following still require physical-device verification:

- overlay permission prompt/revocation and service lifecycle;
- full-width swipe gestures, top-edge minimization, bubble docking, and
  translucency;
- overlay operation without foregrounding MainActivity;
- keyboard visibility, form recovery, and submit behavior;
- process recreation and synchronization with the PWA;
- actual GPS permission/provider behavior and snapshot timestamps.
