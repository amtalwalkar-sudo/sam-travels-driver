# Driver workflow specification

Status: confirmed product workflow
Scope: first-release single-driver, single-vehicle workflow
Last updated: 2026-12-28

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

## 2. App startup and shift start in the PWA

On supported Android devices, collect the system **Display over other apps** permission during app startup, before entering the operational workspace:

- Explain that the floating bar is shown only during an active shift, can be minimized to a timer bubble, and closes after a successfully saved shift end.
- Provide a direct action to open Android's overlay-permission settings. Android owns the actual permission screen; the app must not imitate or bypass it.
- If permission is declined or unavailable, allow the driver to continue using the app. Shift start, trips, fares, cancellations, and shift end must remain usable without the overlay.
- If the driver skips permission, offer the setup again on a later app startup. Do not leave a permission/setup panel or floating-bar controls in the active driver workspace.
- Once permission is granted, remember the OS permission state and do not ask again unless Android permission is revoked.

1. The driver opens the app. Android overlay permission setup is handled at startup as described above; it does not consume space in the operational workspace.
2. Before starting a shift, the driver must enter the starting odometer.
3. On the second and later shifts, prefill the value from the previous shift's closing odometer. The prefilled value is a suggestion, not an automatic confirmation.
4. The driver must explicitly confirm the prefilled value or edit it before starting.
5. The driver submits Start Shift. The odometer and shift-start event are committed locally before success is shown.
6. The shift start timestamp is recorded. The app does not display a continuously running shift timer.
7. The native overlay appears automatically after the shift has successfully started. It must not appear as an active shift overlay before this point.
8. The first operational state is Going to Pickup. Its timer begins at the shift/first-leg start and its location snapshot is requested at the transition.

A missing or inaccurate GPS fix must not prevent shift start. The odometer remains mandatory.

## 3. Driver states and transitions

The operational workflow has three distinct driver-facing screens. Fare Entry and Cancellation Entry are contextual forms, not additional operational states.

### Going to Pickup

Meaning: the driver is travelling from the garage at the beginning of the shift, or from the previous completed trip/cancellation location, towards the next passenger pickup.

Available action:

- Swipe **Arrived at Pickup** only after reaching the pickup. This records arrival and enters At Pickup; it does not start the passenger trip.

The pickup-leg timer begins when this state is entered. After a completed trip or submitted cancellation, a fresh Going to Pickup state and timer begin for the next pickup journey. End Shift is also available from Going to Pickup and At Pickup. The driver must enter the closing odometer and explicitly confirm that the unfinished pickup will be recorded as a zero-fee driver cancellation. When ending from At Pickup, preserve the arrival timestamp and arrival GPS snapshot in the cancellation record. The cancellation is durably recorded before shift completion; if the final shift-end write fails, the shift remains active in Idle and can be ended again without creating a second cancellation.

### At Pickup

Meaning: the driver has reached the pickup location and is waiting for the passenger/ride to proceed.

Available actions:

- Swipe **Start Trip** when the passenger has boarded and the actual passenger ride is beginning.
- Select **Cancel Pickup** if the ride will not proceed. Cancellation is available only in this state, before the passenger trip starts.
- Select **End Shift** from the PWA if the driver is finishing work. This requires explicit confirmation and records a zero-fee driver cancellation, preserving the pickup-arrival timestamp and GPS snapshot.

The At Pickup timer begins on the successful Arrived at Pickup transition. Cancellation is recorded as a separate cancellation record, not as a completed passenger trip. A successful cancellation submission returns to Going to Pickup with a fresh timer.

### Passenger Trip

Meaning: the passenger has boarded and the actual ride is in progress.

Entry:

- The driver swipes Start Trip from At Pickup.
- The transition captures the trip start event time and requests a GPS snapshot.

Available action:

- Swipe **End Trip** when the passenger ride is complete.

The passenger-trip timer stops at the End Trip event. The End Trip action opens Fare Entry. Cancellation is not available after the passenger trip starts, and the driver cannot end the shift while a passenger trip is active.

### Fare Entry

End Trip records the ride end time and requests a GPS snapshot at the destination, then opens the fare form.

Required fare form:

- Fare amount: mandatory; zero is valid.
- Toll: optional.
- Parking: optional.

On successful local submission, the completed trip and its fare/toll/parking entries are committed consistently, and the driver returns to Going to Pickup with a new timer. The UI must not show success before the local transaction is durable.

### Cancellation Entry

Cancellation is opened only from At Pickup, before Start Trip.

Required cancellation form:

- Cancellation type: Driver or Passenger; the driver selects one.
- Cancellation fee: required, non-negative, and zero is valid to represent no fee received.

On successful local submission:

- The cancellation is recorded separately from passenger trips against the current pickup attempt.
- The cancellation event time and location snapshot are retained where available.
- The driver returns to Going to Pickup with a fresh timer for the next pickup journey.

Cancellation submission atomically stores the cancellation and the next-pickup state. A cancellation is never represented as a completed passenger trip.

## 4. Shift end in the PWA

- Shift end is initiated only from the PWA, not from the overlay.
- **Go Offline and End Shift are the same action.** This action is available from domain Idle, Going to Pickup, and At Pickup. From either pickup state, it requires explicit confirmation that the unfinished pickup will be recorded as a zero-fee driver cancellation. Ending at At Pickup preserves the arrival timestamp and GPS snapshot. The cancellation is committed before shift completion; if shift completion then fails, the active shift is left in Idle for a safe retry. An uncertain shift-end bridge response is reconciled by reading the stable shift ID before the driver is asked to retry. End Shift remains unavailable during a passenger trip or pending fare/cancellation entry. The app never silently closes an unfinished pickup.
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
- Persist actual event timestamps independently of display timers. Business timestamps are formatted and displayed in Asia/Kolkata (IST, UTC+05:30), independent of the device timezone. Store an offset-aware timestamp and compare timestamps as parsed instants, never by raw string equality. Keep event time distinct from record creation/commit time.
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

Capture one best-effort, point-in-time GPS snapshot at each meaningful event:

- Shift start and shift end.
- Idle to Going to Pickup (pickup-leg departure, including the next pickup after a completed trip or cancellation).
- Going to Pickup to At Pickup (arrival at the passenger pickup point).
- At Pickup to Passenger Trip (passenger boarding).
- End Trip (passenger destination).
- Cancellation at pickup.
- CNG fuel refill.

A PWA action uses browser geolocation. A floating-overlay swipe or cancellation uses Android `LocationManager`. These are alternative acquisition paths for their respective action surfaces, not two captures for one action. Both produce the same canonical pending snapshot shape: `id`, `addressStatus`, `latitude`, `longitude`, `accuracyMeters`, and `capturedAt`. The parent shift, trip, cancellation, or fuel record supplies the business relationship; the snapshot does not duplicate parent or transition identifiers.

If no usable fix is available, preserve the business event with a null/unavailable location. Never invent coordinates or locality names. GPS is descriptive context and must never block an operational event. Poor or missing accuracy does not invalidate the capture or business event; any resolved address must be explicitly presented as approximate, with the original GPS coordinates remaining authoritative.

## Reverse geocoding

- Coordinates are persisted locally with the parent business record before any network request.
- Address enrichment is optional secondary work. The normalized address and pending/resolved status are stored inside the existing snapshot.
- Geoapify is the initial provider behind a provider-independent adapter. Replacing it must not change capture, domain, persistence, or Timeline contracts.
- The single shared Address Enrichment Manager discovers pending snapshots from existing parent-record stores. There is no separate geocoding database, outbox, queue table, or per-feature manager.
- PWA captures can request processing after their parent record commits. Native-overlay captures are discovered by the main app's manager on the next app launch/foreground or another legitimate connectivity/lifecycle trigger; the overlay WebView does not start another manager.
- Process pending work on new PWA capture, connectivity becoming available, application launch, and foreground return. Online state is only a hint; the actual provider request is the reachability check.
- Processing is bounded (12 snapshots per batch, concurrency 3, maximum 60 per trigger) and deduplicated by snapshot ID while in flight. Distinct captures are never merged by matching coordinates.
- Failed or unresolved snapshots remain pending. There is no polling, cache, persisted retry timestamp, retry scheduler, exponential backoff, separate queue, or permanent background geocoding service. A later legitimate trigger may try again.
- Enrichment updates only address metadata on the exact existing snapshot. Coordinates, accuracy, capture timestamp, parent business values, and operation identity remain unchanged.
- Timeline automatically refreshes from persisted address updates. It shows the agreed primary road/locality/place and secondary neighbourhood/city lines, optional full address in details, and required Geoapify/OpenStreetMap attribution. Coordinates remain the fallback while pending or unresolved.
- Never present a provider-matched address as a verified GPS point. Poor or unavailable GPS accuracy must be clearly qualified as approximate.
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
- Reverse geocoding and provider-independent address presentation.
- Overlay presentation, docking, minimization, and gestures.
- PWA presentation.
- Shared application use cases and persistence adapters.

The PWA and overlay may have different presentation code, but must not duplicate domain rules or operational persistence. Changes to visual styling must not require rewriting business rules; changes to GPS/geocoding must not affect trip commits; and changes to fare fields must not alter shift lifecycle behavior.

## 10. Acceptance checks before calling the workflow complete

- Starting odometer is mandatory; previous closing odometer is prefilled on later shifts and requires explicit confirmation.
- On Android startup, request the overlay permission outside the driver workspace; declining it must not block offline operations.
- When permission is granted, a successful Start Shift commit starts the overlay automatically; a successful End Shift commit closes it.
- No floating-bar permission or manual start/stop panel appears in the active shift viewport.
- Starting a shift from PWA opens the overlay only after local commit.
- PWA and overlay show the same state and HH:MM:SS timer without manual refresh.
- Going to Pickup timer starts at the start of the leg and restarts after completed/cancelled work.
- Start Trip begins only when the passenger has boarded; its timer ends at End Trip.
- Cancellation is available only from At Pickup, records selected cancellation type and required fee, and returns to a fresh Going to Pickup state.
- End Trip records destination/time, requires fare, allows optional toll and parking, and returns to Going to Pickup.
- Go Offline / End Shift is available from Idle, Going to Pickup, and At Pickup. Both pickup states require explicit confirmation and a recorded zero-fee driver cancellation; ending at At Pickup also preserves the arrival timestamp and GPS snapshot. Passenger Trip and Fare Pending remain unavailable.
- Closing odometer is mandatory and checked against the starting odometer.
- Shift timestamps are stored but no shift timer is displayed.
- Every meaningful transition attempts a GPS snapshot without blocking the workflow.
- Offline snapshots retain a pending status inside their existing parent records and are discovered on later legitimate connectivity/lifecycle triggers; no separate queue or background retry service exists.
- Process death/restart restores the active state and timer without inventing completion.
- Duplicate taps and uncertain retries cannot create duplicate business records.

---

## 11. State-conscious screens and driver-first form design (authoritative UX clarification)

This section supersedes the earlier three-state presentation wording wherever it conflicts. The driver workflow must be presented as separate, purpose-built screens for each operational step. It is not one generic screen that merely changes its heading or button.

### 11.1 Separate screens and transitions

1. **Going to Pickup screen** — shown immediately after a successful shift start and after every successful fare/cancellation submission. It is the idle/travelling state. Show the prominent state title "GOING TO PICKUP", the elapsed pickup-leg timer, and a large swipe control labelled "ARRIVED AT PICKUP" with a short instruction to swipe only after reaching the pickup. This swipe records arrival; it must not start a passenger trip.
2. **At Pickup screen** — shown after the arrival swipe. Show "AT PICKUP", the time spent at pickup, one dominant "START TRIP" swipe control, and a clearly visible secondary "CANCEL PICKUP" action. Cancellation is available only on this screen, before a passenger trip starts.
3. **Passenger Trip screen** — shown after the Start Trip swipe. Show "TRIP IN PROGRESS", the passenger-trip timer, and one dominant "END TRIP" swipe control. Do not show cancellation here.
4. **Fare Entry form surface** — appears as a focused pop-up immediately after End Trip commits. It is visually separate from the Passenger Trip screen, but does not need to behave like a normal navigation destination. It may expand to full-screen when space or keyboard visibility requires it.
5. **Cancellation Entry form surface** — appears as a focused pop-up from At Pickup. It is visually separate from the At Pickup screen, but does not need to behave like a normal navigation destination. It may expand to full-screen when space or keyboard visibility requires it.

A successful fare or cancellation commit returns to the Going to Pickup screen with a fresh pickup-leg timer. A failed commit stays on its form, preserves all entered values, and clearly explains that the operation was not confirmed. The UI must not optimistically navigate away before the durable local commit succeeds.

The native overlay mirrors the active operational screen/state and offers only the valid actions for that state. The PWA remains the control centre for shift start/end. All transitions still pass through the Driver Operations Engine; screen components are presentation-only.

### 11.2 Fare Entry — fast, one-hand completion

Design for a driver who has just ended a ride and may be entering values with one thumb:

- Use a focused, uncluttered pop-up form surface with a compact header ("TRIP ENDED" / "ADD FARE"), a clear trip-end time, and no unrelated shift summary, navigation clutter, or decorative cards. The form may expand to full-screen when needed, especially inside the Android overlay.
- Put the required **Fare (₹)** field first, visually largest, and focus it as the primary task when safe to do so. Use a decimal numeric keyboard and a large touch target.
- Show **Toll (₹)** and **Parking (₹)** as compact, clearly labelled optional amount rows beneath Fare. Empty/zero optional values must not require extra navigation or a separate page. Do not hide them behind accordions.
- Use decimal input semantics, sensible non-negative validation, and a visible ₹ prefix/suffix. Do not use spinner controls that make precise amount entry difficult.
- Provide an obvious "Save fare" primary action. The action must remain visible above the on-screen keyboard; it must never sit underneath the keyboard or require the driver to scroll to find it.
- The layout must respond to Android keyboard/IME resizing and safe-area insets. Use a compact form, a keyboard-aware bottom action area, and focused-field visibility handling. On small screens, reduce nonessential header/spacing before allowing required fields or Submit to disappear. No essential field or submit control may be clipped.
- The driver should be able to enter Fare, optionally enter Toll/Parking, and submit in one short vertical composition. No horizontal scrolling, tabs, multi-step wizard, or unnecessary confirmation dialog.
- Preserve the draft incrementally. A failed save retains all values and keeps the form visible for retry. Prevent duplicate submission while a save is in progress.
- After durable success, show a brief confirmation and return to Going to Pickup.

### 11.3 Cancellation Entry — two quick decisions

- Use a focused pop-up form surface with a compact "CANCEL PICKUP" heading and pickup context. The form may expand to full-screen when needed, especially inside the Android overlay.
- Present **Driver cancellation** and **Passenger cancellation** as two large, thumb-friendly selectable options (not a tiny dropdown).
- Present **Cancellation fee (₹)** immediately below. Zero is valid. Include a one-tap "No fee — ₹0" choice; when a fee was received, the driver can enter the amount in the adjacent/next visible decimal numeric field. Do not force typing a zero just to record no fee.
- Keep the primary "Save cancellation" action visible above the keyboard, using the same keyboard-aware layout rules as Fare Entry.
- Keep the form to one screen and avoid scrolling for the reason, fee, or submit action. Preserve draft values incrementally and retain them after failed persistence.
- On successful local commit, return to Going to Pickup with a fresh timer. Cancellation remains a separate business record, never a completed passenger trip.

### 11.4 Shared ergonomic and visual hierarchy rules

- Design for one-handed thumb reach: primary action and submit controls in the lower reachable region, large touch targets (aim for at least 48 dp; primary swipe/submit controls larger), generous spacing, and no precision-only gestures.
- One dominant action per screen. Secondary actions must be visually quieter but still easy to find; cancellation on At Pickup must not compete visually with Start Trip.
- State title and current timer are the strongest context. Next action is the most prominent control. Supporting metadata is quiet and limited to what helps the immediate task.
- Use high-contrast text and restrained navy/graphite, neutral surfaces, and blue action accents. Avoid dense cards, unnecessary gradients, small icons, and excessive animation.
- Keep the screen stable while the keyboard opens. The submit action must be anchored in the visible, keyboard-safe viewport, accounting for Android edge-to-edge/system navigation and safe-area insets. Test with the actual Android numeric keyboard and smallest supported viewport, not just desktop browser screenshots.
- Do not claim "no scrolling" based only on CSS intent: add viewport/keyboard layout tests and verify on a physical Android device. If the keyboard leaves insufficient height, compact the header and gaps and let only the form content area adjust; the submit control must remain visible.
- The same shared React form components, field contract, validation behavior, and business commands must be used in the browser and Android overlay. The two surfaces may use different presentation containers (PWA modal/contextual surface versus the overlay's own WebView form surface), but primary field and submit-target placement must remain predictable. Neither surface may duplicate form logic or records.

### 11.5 Updated acceptance checks

- Shift start opens the Going to Pickup screen; its swipe means Arrived at Pickup, not Start Trip.
- Arrival opens a distinct At Pickup screen with Start Trip and Cancel Pickup.
- Start Trip opens a distinct Passenger Trip screen with End Trip.
- End Trip opens the Fare Entry pop-up form; fare is mandatory, toll/parking optional, and Submit remains visible with the numeric keyboard open.
- Cancel Pickup opens the Cancellation Entry pop-up form; cancellation type is easy to select, zero fee is quick to record, and Submit remains visible with the numeric keyboard open.
- Successful fare/cancellation commits return to Going to Pickup with a new timer; failed commits preserve the form and its draft.
- Screen changes, forms, and timers restore correctly after process death/relaunch and remain consistent between PWA and overlay.
- Automated tests cover each screen/state, valid/invalid transitions, keyboard/viewport layout, draft recovery, duplicate submission, and persistence failure. Physical Android acceptance verifies the actual IME and overlay behavior before merge.

## 12. Odometer verification and 4:00 AM operational-day boundary

### 12.1 Starting odometer — first shift

- On the first-ever shift, no previous closing reading exists. The driver must enter the current odometer manually.
- Validate that the reading is numeric, finite, and non-negative.
- The driver must deliberately confirm the entered reading before Start Shift becomes available.

### 12.2 Starting odometer — every subsequent shift

- Prefill the previous completed shift's closing odometer as the suggested starting reading.
- Keep that previous closing reading visibly labelled as the reference value while the driver verifies the current vehicle odometer.
- Prefill is never equivalent to confirmation. Start Shift remains disabled until the driver performs an explicit verification action.
- Provide a clear confirmation control (for example, an unchecked "I have checked the odometer" checkbox) alongside the visible reference reading.
- If the actual odometer differs, the driver edits the value. The edited value must also be explicitly confirmed before Start Shift.
- Do not use a forced last-two-digit overwrite as the only confirmation mechanism; it is error-prone with a numeric keyboard and can encourage muscle-memory entry.
- Validate the confirmed reading against the previous closing odometer. It must not be lower. A higher reading is allowed and the difference is retained as actual usage; do not silently change it.
- If the driver changes the odometer after checking the confirmation control, clear the confirmation and require the driver to check it again.
- Persist and display the actual confirmed starting reading. Do not enter an active shift or start the overlay until the local shift commit succeeds.

### 12.3 Ending a shift — closing odometer

- Go Offline / End Shift is one action, initiated from the PWA while the driver is in Idle, Going to Pickup, or At Pickup. Either pickup state requires explicit confirmation and a zero-fee driver cancellation record; ending at At Pickup preserves the arrival timestamp and GPS snapshot. If shift-end persistence fails after cancellation, the shift remains active in Idle for retry. An uncertain bridge response is reconciled by reading the stable shift ID before asking the driver to retry.
- The end-shift screen must display the shift's starting odometer prominently as a sanity-check reference.
- The driver enters the current closing odometer. The reference starting reading remains visible while entering it.
- Validate that the closing reading is numeric, finite, non-negative, and not lower than the shift's starting odometer. Also apply the prior-odometer continuity checks where relevant; never silently rewrite a reading.
- The driver submits End Shift. Only after the closing odometer and shift-end event are durably committed locally is the shift closed and the overlay stopped.
- On validation or persistence failure, keep the shift active, preserve the entered closing reading, and explain the problem. Never show the shift as ended before the local commit succeeds.

### 12.4 Operational day boundary — 4:00 AM

- The operational/business day boundary is **04:00 local time**.
- Events before 04:00 belong to the operational day that began at 04:00 on the previous calendar date; events at or after 04:00 belong to the operational day beginning on the current calendar date.
- Define this as a shared, centralized business-date calculation, not separate date logic scattered across screens or reports.
- Store actual event timestamps independently and preserve UTC instants plus the applicable local timezone context. Derive the operational business date from the event timestamp and the configured local 04:00 boundary.
- Crossing 04:00 does not automatically end, split, or restart an active shift. Shift lifecycle remains controlled by the driver's explicit Start Shift and End Shift actions.
- Use the 04:00 operational-day boundary as a stable foundation for future financial grouping and calculations. Do not introduce financial calculations or reports into the current driver-workflow scope solely because this boundary is being established.
- Add tests around 03:59:59, 04:00:00, midnight, date changes, and timezone/daylight-saving behavior where applicable. The boundary is local-time based and must not be implemented as a fixed UTC offset.

### 12.5 Acceptance checks

- First-ever shift requires manual starting odometer entry and deliberate confirmation.
- Later shifts prefill the previous closing odometer, visibly show the reference, and require explicit confirmation.
- Editing a prefilled reading clears any prior confirmation; a changed value must be rechecked.
- A reading lower than the previous closing value cannot start a shift.
- Go Offline / End Shift is available only in Idle, Going to Pickup, and At Pickup; either pickup state requires explicit cancellation confirmation. Passenger Trip and Fare Pending remain blocked.
- End Shift displays the starting odometer while the driver enters the closing reading.
- Closing odometer validation and local persistence must succeed before the shift is considered closed or the overlay is stopped.
- Persistence failure leaves the shift active and preserves the entered closing reading.
- Operational-day calculation assigns 03:59:59 to the prior operational date and 04:00:00 to the new operational date.
- Crossing 04:00 does not automatically end or split an active shift.

## 13. Android floating overlay interaction

- The normal floating overlay uses a full-width swipe bar with the same state labels, valid actions, timer context, and state colours as the PWA.
- The normal overlay is translucent enough to retain visibility of the underlying app while keeping its text and controls readable.
- The bar can be dragged vertically. Dragging it above the upper screen edge minimizes it into a timer bubble.
- The bubble displays the current state's timer and state colour. It can be dragged and docked against either the left or right screen edge; tapping it restores the full-width bar.
- The overlay offers only actions valid for the authoritative current state. Going to Pickup swipe records arrival; At Pickup swipe starts the trip; Passenger Trip swipe ends the trip; Cancel Pickup is available only at At Pickup. All commands use the headless shared TypeScript Driver Operations Engine and the same local SQLite repository; they must not foreground MainActivity.
- Fare Entry and Cancellation Entry are launched directly from the overlay workflow. The full-width bar yields to the overlay's own opaque, keyboard-aware form surface, which renders the same shared React FareEntryForm and CancellationEntryForm components used by the PWA. The overlay does not foreground MainActivity or create native-only business forms. This preserves one form implementation, one validation contract, and one persistence path.
- After a form commits, the native bridge requests expansion of the existing overlay service. The timer bubble is replaced by the full-width swipe bar, which reads the latest committed state from the shared local database. This is a presentation-only restoration; it does not create another business transition or record.
- The bubble remains visible while a form is open or a save is pending/failed. A failed save keeps the form and its values available for retry. Overlay expansion failure must never turn a successful database commit into a failed business operation.
- Dismissing a form without saving should restore the full-width bar when the native overlay is still running and no other form remains active.
- The overlay appears automatically on successful shift start and closes automatically on successful shift end.
- Android may stop the process. A foreground service and platform lifecycle handling may be used, but the product must rely on durable state and restoration, not a promise that Android will never stop it.
- Verify actual Android overlay permission behavior, drag thresholds, top-edge minimization, docking, translucency, keyboard/IME resizing, successful-save expansion, failed-save bubble retention, and form dismissal on the physical device before release.

## 14. Fuel entry and partial-fill-aware mileage

Fuel is a global operational utility, not a competing driver state or a navigation destination.

- Keep a compact **Fuel** shortcut available in the PWA app header in every driver state, including Passenger Trip and while Fare Entry is pending.
- Fuel is available from the PWA header only. Do not show a Fuel shortcut or control in the native overlay.
- Opening Fuel from the PWA must preserve the current shift, driver state, trip, timer, and any pending operational form.
- The exact current shift, driver state, trip, timer origin, and pending fare/cancellation form remain unchanged while Fuel is opened and closed.
- Fuel remains available offline and must never require network access.

The initial CNG fuel record contains:

- Actual odometer reading at refuelling (entered manually).
- Price per kilogram (entered manually).
- Refill amount in rupees (entered manually).
- Quantity in kilograms, calculated automatically as refill amount ÷ price per kg and rounded to 0.001 kg.
- Partial Tank Fill boolean.
- Fuel event timestamp and separate record/commit timestamp.
- Optional association with the active shift; the record is also allowed outside a shift.
- Best-effort background GPS snapshot (latitude, longitude, accuracy when available, and capture timestamp). No manual location field or continuous tracking; location failure never blocks the local fuel save.

Validation and persistence:

- Refill amount and price per kg must be finite and greater than zero.
- Quantity is calculated automatically as amount ÷ price per kg and rounded to 0.001 kg; the entered refill amount remains the authoritative rupee total.
- Odometer must not be lower than the previous recorded fuel odometer or the active shift's starting odometer.
- The active shift association is informational. Saving fuel must not update the shift, trip, driver state, timer, or trip records.
- Use an atomic, idempotent local write in browser IndexedDB and Android SQLite. Show success only after the durable write completes.
- On validation failure, keep the fuel form available for correction. Before dispatching a fuel write, persist its exact payload, event/record timestamps, GPS snapshot, entry ID, and operation ID in a temporary local retry journal. If the write result is uncertain, lock the values and retry that same command; restore it after app/WebView process recreation. Clear the journal only after confirmed success or a validation result proving no write occurred. If the journal is unreadable, block new fuel writes rather than risk a duplicate. Never report an uncertain write as saved.

Partial-fill-aware mileage foundation:

- A partial CNG refill is retained as a fuel input but does not create a full-tank mileage boundary.
- The first full fill establishes the starting boundary. Subsequent partial fills accumulate until the next full fill.
- Calculate mileage only across valid full-to-full intervals, using the distance between full-fill odometer readings divided by the accumulated kilograms filled within that interval (including the ending full fill).
- Partial fills before the first known full-fill boundary do not produce a mileage interval because the starting tank level is unknown.
- Keep raw fuel records intact; mileage intervals are derived data and must be recalculable from the source records.
- Physical Android testing must verify the shortcut works over every state, the form remains legible with the keyboard open, the timer bubble persists, and the exact prior workflow is restored after cancel/save.
