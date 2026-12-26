# Delivery roadmap

Status: active delivery plan for the first-release, single-driver / single-vehicle product.
Authority: [Decision register](./DECISION_REGISTER.md) records durable product and architecture decisions; [Driver workflow](./DRIVER_WORKFLOW.md) is the detailed workflow contract.
Updated: 2026-12-26.

Implementation is delivered in dependency-ordered, testable vertical slices. A checkbox means the implementation exists in the current reviewed branch; it does not mean physical-device acceptance, security acceptance, or release readiness unless explicitly stated.

## Current delivery checkpoint

- [x] PR #34 contains the original cancellation workflow and earlier fare/overlay reliability fixes.
- [x] PR #35 contains the five-step driver flow, explicit At Pickup persistence, odometer confirmation, the 04:00 operational-date helper, shared PWA/native overlay handoff, and startup permission setup.
- [x] Overlay lifecycle reconciliation runs on workspace restoration and app foreground/focus, serializes competing start/stop requests, and respects revoked permission without blocking the shift.
- [x] PWA Fuel shortcut and native overlay FUEL action open the same shared CNG entry form without changing the current shift, trip, driver state, or timer.
- [x] Fuel records persist locally in IndexedDB and Android SQLite with additive schema migrations, idempotent writes, event/record timestamps, odometer validation, and the Partial Tank Fill flag.
- [x] Full-to-full CNG mileage interval foundation accumulates partial refills without treating them as boundaries.
- [x] PR #36 corrects CNG entry to odometer + price/kg + refill amount, calculates quantity automatically, and captures an optional point-in-time GPS snapshot; PWA and Android CI passed.
- [x] Timeline read model projects existing shifts, pickup arrivals, trips, fares, cancellations, and fuel records from local source-of-truth storage; CSV export keeps event time separate from recorded time where available.
- [x] PR #38 adds append-only corrections with atomic IndexedDB v5→v6 and SQLite v8→v9 persistence, Driver Operations Engine validation, correction entry UI, corrected Timeline projections, and CSV audit events.
- [x] PWA CI passed on PR #38 head `3be3ad99945cc9ab67aae3eec6e607c973db582b` (run 51867003312); Android debug APK passed on the same functional code at ancestor `c3e8687101d8bdf1a6f70196e95feed16272c7d2` (run 51866518507).
- [x] PWA CI passed on PR #35 head `c0d0f376e64582782f41d0c906d29481c8315482` (run 51852867630: formatting, typecheck, lint, unit tests, and PWA build).
- [x] Android debug APK build passed on the same head (run 51852873508).
- [ ] Complete physical Android acceptance, including safe in-place upgrade from the existing app data and Fuel shortcut/form restoration in every driver state.
- [ ] Reconcile stacked branch ancestry before integration; PR #35 is currently two commits behind the updated #34 base.
- [ ] Integrate the stacked PRs and rerun all required gates on the final merge candidate. Do not merge before physical acceptance.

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
- [x] Go Offline / End Shift is available only from Idle after required work is resolved.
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
- [x] Fare and cancellation use the shared PWA form surface; no parallel native business forms.
- [x] Native expand command restores the full-width swipe bar after a successful local fare/cancellation commit.
- [x] Overlay expansion is best-effort and cannot change the result of a committed business save.
- [ ] Verify failure behavior: form remains open, values remain intact, bubble remains visible.
- [ ] Verify dismiss-without-save behavior and overlay restoration.
- [ ] Verify Android keyboard/IME, safe areas, translucency, gesture thresholds, and PWA/overlay state synchronization on the physical device.
- [ ] Verify service/process recreation and timer continuity on the physical device.

## Phase 4 — Fuel, timeline, corrections, and export

- [x] Fuel domain record and validation, including manually entered odometer, price/kg and refill amount, calculated quantity, event/record timestamps, Partial Tank Fill flag, and optional GPS snapshot.
- [x] Atomic offline fuel persistence adapters for IndexedDB and Android SQLite with additive schema migrations (Android v7 adds optional GPS snapshot columns) and idempotent operation receipts.
- [x] Global Fuel shortcut in the PWA header and native overlay, handing off to the same PWA form without changing active driver state.
- [x] Full-to-full CNG mileage interval foundation that accumulates partial refills and does not treat them as boundaries.
- [x] CNG refill amount is entered directly; quantity is calculated to 0.001 kg. Best-effort point-in-time GPS is captured without delaying the save.
- [ ] Verify fuel entry and state preservation on physical Android devices, including keyboard/IME and overlay restoration.
- [ ] Physically verify the SQLite v8→v9 correction migration, offline correction writes, retry behavior, and corrected Timeline/CSV without uninstalling or clearing existing data.

- [x] Build a chronological operational timeline from local records, preserving separate event and record timestamps where the source record contains both; do not infer missing record times or pickup arrival timestamps.
- [x] Export a human-readable CSV of the timeline, available offline.
- [x] Implement append-only correction records with a supported-field allowlist, original/effective value checks, mandatory reason and timestamp, and deterministic corrected projections.
- [x] Persist corrections atomically and idempotently in IndexedDB v5→v6 and Android SQLite v8→v9; reject stale, no-op, invalid, backdated, and odometer-order-breaking corrections.
- [x] Route correction commands through the Driver Operations Engine; Timeline and CSV show effective corrected values plus separate audit events; the Timeline provides a correction form for trip fares/tolls/parking, cancellation fees, and fuel amount/price/odometer.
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

## Phase 6 — Backup and recovery

- [ ] Implement one central Backup and Recovery Engine for the complete application dataset.
- [ ] Schedule daily encrypted backups by default and appropriate important-change backups.
- [ ] Queue backup work offline with bounded retries; backup failure must never block operational records.
- [ ] Integrate encrypted Dropbox backup and restore.
- [ ] Implement six-digit PIN-based recovery without storing the PIN or exposing encryption secrets.
- [ ] Support multiple verified backup generations, integrity and compatibility checks, and fresh-install recovery.
- [ ] Restore through a safe staged process that preserves the previous usable database if validation fails.
- [ ] Provide backup health, history, and diagnostics.
- [ ] Physically verify backup, fresh-install restore, and recovery without risking the existing app data.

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
