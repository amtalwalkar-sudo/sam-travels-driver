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

## Delivery 2 responsibility boundaries

The completed extraction keeps Android lifecycle ownership in `DriverOverlayService` while moving independently testable work out of the service:

- `OverlayDraftStore` owns app-private fare/cancellation AtomicFile JSON storage, initial-state restoration, synchronous writes, and draft cleanup only after a confirmed engine commit. It migrates the matching v16 SharedPreferences namespace on first read and clears that legacy namespace only after the AtomicFile write succeeds.
- `OverlayGesturePolicy` owns pure tap/drag/swipe classification, docking choice, and bubble bounds. Existing thresholds and WindowManager calls remain unchanged in the service.
- The service continues to own foreground-service lifecycle, WindowManager add/remove, WebView creation/ownership, command dispatch, and state/timer presentation. Those responsibilities were not split into speculative controllers.
- The fuel form is a PWA feature, not an overlay shortcut. Its controlled presentation now lives in `FuelEntryForm`; orchestration remains in `FuelShortcut`.

## GPS and offline guarantees

GPS is best-effort and must never block an operational save. The PWA requests
one-shot snapshots at shift start/end, pickup-leg start, pickup arrival,
passenger trip start/end, cancellation, and fuel save. The Android overlay reads
a recent cached Android LocationManager fix (no older than two minutes) for
swipe and cancellation commands; it does not wait for a fresh hardware fix. If
permission or a usable fix is unavailable, the engine receives null and still
commits the operational action. No continuous tracking or network access is
required.

The overlay service captures GPS directly through Android's
LocationManager. Its snapshot envelope includes a unique ID and pending status,
matching the PWA capture contract. The main app's shared address-enrichment
lifecycle discovers these persisted overlay snapshots when the app starts or
returns to the foreground; the private overlay WebView does not create a second
geocoding manager or background geocoding loop.

Shift start/end and pickup-arrival snapshots are represented in the domain
records and Android SQLite schema, including a versioned migration. Trip and
cancellation history retain pickup-arrival snapshots, and the timeline displays
available coordinates, accuracy, and capture timestamps. The signed emulator
update verified the populated v12 database migration to v13 and preservation of
operational records, active workflow, and legacy fare/cancellation drafts.
Freshness/provider behavior and real capture timestamps still require physical
Android hardware verification.

## Delivery 2 verification record — 2026-12-28

Verified code commit: `e3a78cd8446f038f97df989e888c413abaf63f80`.

- Push CI `52221396100`, push Android Build `52221396117`, PR CI `52221401039`, and PR Android Build `52221401089` all completed successfully on this exact code SHA.
- Android instrumentation main suite passed **24/24**. Host-controlled fare draft process death passed (PID `2768 → 2863`); cancellation draft process death passed (PID `3180 → 3271`); active passenger-trip process death passed (PID `3487 → 3583`); emulator reboot restored the overlay through `BOOT_COMPLETED` (service PID `1891`).
- The cancellation draft path merges current form edits through a ref-backed draft before calling the native bridge, and the host test confirms the exact zero-fee value in app-private preferences before terminating the process.
- The push signed-release gate verified the published app signature and package/version metadata, then PackageManager accepted the in-place update from published version 16 to version 940.

These are CI/emulator results. Physical Android phone acceptance and populated-operational-database update preservation remain unverified and deferred.

## Software verification and physical acceptance

At verified Delivery 1 code commit `c268b8ebe5faa7803f3028f72f5372a5123d955b` (2026-12-28), all four exact-SHA
workflows passed: push CI `52213948392`, push Android Build `52213948390`,
PR CI `52213950442`, and PR Android Build `52213950438`. The push Android
workflow also completed the signed APK build and emulator in-place package
update from the published v16 APK.

Android instrumentation reported **22/22 tests passing**, covering the
historical SQLite upgrades (v8→v13 and v12→v13), failed migration rollback,
transaction rollback, operation idempotency/replay, active workflow-state
recovery, and overlay fare/cancellation form regressions.

The host-controlled lifecycle script then passed separate fare and cancellation
draft scenarios: it created each draft through the real shared WebView form,
terminated the app process without clearing app data, verified a new process ID
and sticky foreground-service recovery (fare PID `2774 → 2870`,
cancellation PID `3219 → 3318`), reopened each form in a fresh instrumentation
invocation, submitted once, and asserted one business record and one durable
receipt. Fare recovery crossed PID `2774 → 2870`: the exact
`123.45` preference survived process death and app launch, and the restored
Save Fare action was enabled before one trip/receipt was committed. Cancellation
recovery crossed PID `3219 → 3318`: the restored driver/zero-fee draft enabled
Save cancellation and committed one cancellation/receipt. The cancellation
test uses the explicit `No fee — ₹0` action because WebView accessibility does
not reliably expose numeric input values; non-zero fee entry remains additional
regression coverage. The run also verified committed passenger-trip recovery
after app-process death (PID `3575 → 3670`) and overlay restoration after
emulator reboot through `BOOT_COMPLETED` (service PID `1838`).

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

## Delivery 3 verification record — 2026-12-28

Verified code commit: `55721b8b73dc2ae2c7eb8ac79d1ac0c30644e102`.

- Push CI `52354226383`, PR CI `52354238407`, push Android Build `52354226397`, and PR Android Build `52354238425` all passed on this code SHA.
- Android instrumentation passed **30/30**. The host lifecycle harness verified fare and cancellation AtomicFile JSON on disk before process termination, immediately after termination, and after sticky-service recovery. Both forms restored in a fresh process and submitted once.
- Emulator reboot restored the overlay through `BOOT_COMPLETED`.
- Signed gate `161931883546` installed release artifact `18075845946` (versionCode `1154`, versionName `1.0.1154`) over published v16. It preserved the populated operational database, upgraded schema v12→v13, retained active workflow and both draft types, and migrated the v16 SharedPreferences drafts into the new AtomicFile JSON stores.
- Physical phone acceptance is still outstanding: gesture feel/docking over other apps, keyboard/IME handoff, actual GPS permission/provider/freshness, and physical process/reboot/update behavior.
