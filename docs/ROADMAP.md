# Delivery roadmap

Status: active delivery plan for the first-release, single-driver / single-vehicle product.
Authority: [Decision register](./DECISION_REGISTER.md) records durable product and architecture decisions; [Driver workflow](./DRIVER_WORKFLOW.md) is the detailed workflow contract.
Updated: 2026-12-27.

Implementation is delivered in dependency-ordered, testable vertical slices. A checkbox means the implementation exists in the current reviewed branch; it does not mean physical-device acceptance, security acceptance, or release readiness unless explicitly stated.

## Current delivery checkpoint — 2026-12-27

Branch: `feature/driver-acceptance-final`

Application code commit: `640378a12df4c55fda768736a9d514326c551769`\n\nDocumentation update commit: `ca53ae29078694b9a69422cd5d840986faf46bd8` (CI run 52051230443 was cancelled while successive documentation commits were being pushed; a fresh run is required).

Pull request: [#42 — Revise driver workflow and resolve Android/PWA acceptance blockers](https://github.com/amtalwalkar-sudo/sam-travels-driver/pull/42) — open, not merged.

### Software verification on the current commit

PWA CI passed on commit `640378a12df4` (run 52049023881). Android Build passed on the same commit (run 52049023909). Both runs completed successfully. This confirms automated checks for this commit; it does not verify the new local recovery vault, which is not implemented yet.

Fare and cancellation share the same React form components and form contract in PWA and overlay. The overlay hosts the shared components in its own WebView form surface; it does not open MainActivity to show the form. Fare/cancellation drafts are persisted and restored; a successful commit returns the workflow to Going to Pickup.

End Shift behavior is intentionally unchanged: it is available only in domain Idle and is rejected in Going to Pickup, At Pickup, Passenger Trip, Fare Pending, and Cancellation Pending.

Verified runs for the application code commit: [PWA CI — run 52049023881](https://github.com/amtalwalkar-sudo/sam-travels-driver/actions/runs/52049023881) and [Android Build — run 52049023909](https://github.com/amtalwalkar-sudo/sam-travels-driver/actions/runs/52049023909).

### Still not physically verified on the current build

Native overlay gesture feel, bubble docking/restoration, and operation without foregrounding MainActivity remain to be verified on the phone.

Shift ending and active-work recovery remain to be verified on the phone.

Real-device GPS permission/provider behavior and visible snapshot timestamps remain to be verified.

Fuel entry, GPS capture, keyboard behavior, and preservation of the active workflow state remain to be verified.

In-place update/data preservation and process/service recreation remain to be verified.

CI green means automated software checks passed. It does not mean physical Android acceptance passed or that the release is ready. Do not ask the user to uninstall the app or clear its data. Keep PR #42 open until the remaining acceptance gates are addressed and the user has completed the required physical checks.

## Phase 1 — Product and architecture foundation

- [x] Modular monolith: Presentation → Application → Domain → Repository Contracts → Infrastructure → local persistence.
- [x] Keep domain logic independent of React, Capacitor, and Android APIs.
- [x] Keep one Driver Operations Engine authoritative for PWA and native-overlay commands.
- [x] Use local browser IndexedDB / Android SQLite adapters behind repository contracts.
- [x] Establish stable identifiers, additive schema migrations, transactional writes, idempotency, and traceable correction boundaries.
- [x] Keep technical operation diagnostics separate from the business timeline.
- [x] Keep the first release focused on one driver and one vehicle; reserve extension points without implementing speculative fleet infrastructure.

## Phase 2 — Driver shift and trip workflow

- [x] First shift uses a manually entered, deliberately confirmed starting odometer.
- [x] Later shifts prefill the previous closing odometer, visibly show the reference, and require explicit confirmation; editing resets confirmation.
- [x] Reject a starting odometer below the previous closing reading.
- [x] Go Offline / End Shift is available only from domain Idle after required work is resolved; Going to Pickup is explicitly not eligible.
- [x] Closing odometer is mandatory, shown against the start reading, and cannot be lower.
- [x] Implement distinct Going to Pickup, At Pickup, and Passenger Trip screens.
- [x] Arrival at pickup is a separate persisted transition; it does not start the passenger trip.
- [x] Start Trip and cancellation are restricted to At Pickup; cancellation is unavailable after passenger-trip start.
- [x] Fare and cancellation are contextual forms, not navigation destinations.
- [x] Fare and cancellation commit through the shared engine and return to a fresh Going to Pickup state.
- [x] Fare/cancellation draft retention and save-failure handling are implemented.
- [x] Central 04:00 local operational-day boundary is implemented and unit-tested; crossing it never auto-ends a shift.
- [ ] Complete end-to-end physical-device workflow acceptance.

## Phase 3 — Android floating overlay and form handoff

- [x] Full-width state-aware swipe bar with timer and state colours.
- [x] Vertical repositioning, top-edge minimization, timer bubble, and left/right docking.
- [x] Native overlay actions hand off to the shared PWA Driver Operations Engine.
- [x] Fare and cancellation use the same shared React form components and form contract in PWA and overlay; the overlay renders them in its own WebView form surface.
- [x] Native expand command restores the full-width swipe bar after a successful local fare/cancellation commit.
- [x] Overlay expansion is best-effort and cannot change the result of a committed business save.
- [ ] Verify failure behavior: form remains open, values remain intact, bubble remains visible.
- [ ] Verify dismiss-without-save behavior and overlay restoration.
- [ ] Verify Android keyboard/IME, safe areas, translucency, gesture thresholds, and PWA/overlay state synchronization on the physical device.
- [ ] Verify service/process recreation and timer continuity on the physical device.

## Phase 4 — Fuel, timeline, and corrections

- [x] Fuel domain record and validation, including manually entered odometer, price/kg and refill amount, calculated quantity, event/record timestamps, Partial Tank Fill flag, and optional GPS snapshot.
- [x] Atomic offline fuel persistence adapters for IndexedDB and Android SQLite with additive schema migrations (Android v7 adds optional GPS snapshot columns) and idempotent operation receipts.
- [x] Global Fuel shortcut in the PWA header, available across driver states without changing active driver state; Fuel is not exposed in the native overlay.
- [x] Full-to-full CNG mileage interval foundation that accumulates partial refills and does not treat them as boundaries.
- [x] CNG refill amount is entered directly; quantity is calculated to 0.001 kg. Best-effort point-in-time GPS is captured without delaying the save.
- [ ] Verify fuel entry and state preservation on physical Android devices, including keyboard/IME and overlay restoration.
- [ ] Physically verify the SQLite v8→v9 correction migration, offline correction writes, retry behavior, and corrected Timeline/CSV without uninstalling or clearing existing data.

- [x] Build a chronological operational timeline from local records, preserving separate event and record timestamps where the source record contains both; do not infer missing record times or pickup arrival timestamps.
- [x] Keep the operational timeline available offline; CSV export is not part of the current driver interface.
- [x] Implement append-only correction records with a supported-field allowlist, original/effective value checks, mandatory reason and timestamp, and deterministic corrected projections.
- [x] Persist corrections atomically and idempotently in IndexedDB v5→v6 and Android SQLite v8→v9; reject stale, no-op, invalid, backdated, and odometer-order-breaking corrections.
- [x] Route correction commands through the Driver Operations Engine; Timeline shows effective corrected values plus separate audit events; the Timeline provides a correction form for trip fares/tolls/parking, cancellation fees, and fuel amount/price/odometer.
- [ ] Physically verify correction writes, offline behavior, and v8→v9 Android migration without uninstalling or clearing existing data.
- [ ] Support explicit missed/delayed entry workflows and correction history.
- [ ] Verify offline operation, drafts, duplicate prevention, and data integrity.

## Phase 5 — Installation readiness, resilience, and diagnostics

- [ ] Distinguish first launch, normal launch, app update, reinstall, and backup restoration.
- [ ] Validate essential app prerequisites at startup; keep nonessential permissions optional and non-blocking.
- [ ] Verify offline operation for shift, trip, fare, cancellation, fuel, timeline, and drafts.
- [ ] Verify transaction recovery, uncertain-commit handling, storage-full/write-failure behavior, and database integrity.
- [ ] Verify app process death, device restart, timer restoration, and active-work recovery.
- [ ] Provide useful diagnostics without exposing secrets or sensitive data.

## Phase 6 — Automatic local state preservation and recovery

- [ ] Add Android SAF folder selection and durable persisted URI-permission handling.
- [ ] Add a transactionally durable preservation outbox/sequence to the authoritative SQLite database; every business operation and its preservation task commit atomically.
- [ ] Implement automatic append-only, checksummed vault records and periodic consistent snapshots; no daily schedule or cloud dependency.
- [ ] Implement startup integrity inspection and automatic staged recovery only when the primary SQLite database is missing or invalid; never replace a healthy newer database.
- [ ] Implement encrypted vault storage with a recovery key that remains usable after app data clearing; finalize the recovery credential UX before shipping.
- [ ] Make preservation asynchronous and non-blocking; retain/retry pending tasks if the SAF folder is unavailable.
- [ ] Test duplicate replay, interrupted commits, kill points between SQLite commit and vault write, corrupted/incomplete generations, schema incompatibility, storage-full and URI-revocation cases.
- [ ] Physically verify process death, reboot, app update, Clear Data, and reinstall behavior on the actual Android device. Clear Data must never be used as a test prerequisite on the user's existing installation.

## Phase 7 — Security and release acceptance

- [ ] Verify OPAQUE end-to-end across Worker, browser, and Android WebView.
- [ ] Implement and test PIN registration, login, and recovery flows.
- [ ] Verify ARK bootstrap, device enrollment, and restore compatibility.
- [ ] Verify security failure paths remain fail-closed.
- [ ] Keep signing material protected; never put signing secrets in source control or chat.
- [ ] Verify signed APK in-place upgrade and database preservation; never require uninstall/data clearing as the normal update path.
- [ ] Run all required CI gates on the final merge candidate and verify the exact commit.
- [ ] Complete physical Android acceptance before declaring the driver workflow release-ready.

## Phase 8 — Financial intelligence (deferred until operational data is reliable)

- [ ] Add revenue, fuel, and operating expense records only after the operational workflow and data integrity are stable.
- [ ] Separate operating profitability, cash flow, and ownership economics.
- [ ] Add loan/payment and other financial calculations behind independent domain/application modules.
- [ ] Use the 04:00 operational-day boundary consistently for future financial grouping.
- [ ] Validate calculations against traceable source records and user-verifiable reports.

## Phase 9 — Future expansion (deliberately deferred)

- [x] Best-effort point-in-time GPS snapshot attached to CNG fuel records when available; location failure never blocks saving.
- [ ] Optional GPS snapshots at other meaningful workflow transitions and queued reverse geocoding; no continuous tracking.
- [ ] Multi-driver, multi-vehicle, and fleet workflows.
- [ ] Optional cloud sync and additional external integrations.
- [ ] Advanced reporting and analytics.
- [ ] Predictive analytics and recommendations only after sufficient trustworthy operational data exists.

## Release discipline

- Never equate a successful compile or CI run with physical-device acceptance.
- Never merge the current stacked workflow PRs until the user completes the physical Android acceptance checklist.
- Never ask the user to uninstall the existing app or clear app data to test an update.
- Never claim a backup, restore, security flow, or integration is complete without an end-to-end test.
- Keep the first release operationally small; future capabilities must not destabilize the offline driver workflow.
