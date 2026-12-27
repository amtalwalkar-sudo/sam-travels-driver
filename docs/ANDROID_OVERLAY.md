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

## Software and physical acceptance

At application commit `03342a327936` (2026-12-27), the PWA CI and Android Build
workflows passed. Android instrumentation reported 4/4 tests passing, covering
fare submission with the keyboard open, fare draft recovery, zero-fee
cancellation, and database migration behavior. These checks establish software
verification only; they do not establish physical-device acceptance.

The following still require physical-device verification:

- overlay permission prompt/revocation and service lifecycle;
- full-width swipe gestures, top-edge minimization, bubble docking, and
  translucency;
- overlay operation without foregrounding MainActivity;
- keyboard visibility, form recovery, and submit behavior;
- process recreation and synchronization with the PWA;
- actual GPS permission/provider behavior and snapshot timestamps.
