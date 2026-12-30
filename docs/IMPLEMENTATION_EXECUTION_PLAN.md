# Frozen implementation execution plan

Status: **FROZEN — execution contract**
Applies to: `feature/driver-acceptance-final`, PR #42
Baseline reviewed: `46c5374ca3aae1d1de6bd9bffaa567ea78c6caf5` (2026-12-27)
Scope: reliability and maintainability of the existing single-driver application.
Delivery 5 is a separately approved additive feature; all other new features and
changes to the accepted driver workflow remain out of scope.

This document is the implementation authority for the work described here. If an implementation idea is not required by a listed acceptance criterion, it is not part of this plan unless the user explicitly approves a change.

## 1. Mission

Make the existing driver application dependable under normal operation and failure/recovery conditions, then simplify its internal dependencies without changing what the driver sees or how the accepted workflow behaves.

The work has five engineering deliveries followed by physical Android
acceptance:

1. Persistence and recovery foundation.
2. Architecture uncoupling, protected by the reliability tests from Delivery 1.
3. End-to-end fuel/GPS/overlay reliability and release integrity.
4. Architecture boundary hardening, approved by the user on 2026-12-29
   (software-only).
5. GPS reverse-geocoded address enrichment, approved by the user on 2026-12-29.
6. Physical-device acceptance (a separate proof stage, not implied by CI).

Use the largest cohesive implementation slices that can be reviewed and tested as one unit. Do not split work into artificial tiny batches, but do not combine unrelated changes merely to increase batch size.

## 2. Non-negotiable rules

### 2.1 Preserve product behavior

- The accepted driver workflow is frozen. Preserve its state transitions, action availability, forms, fields, focus, layout, gestures, timers, and submission behavior.
- The `DriverOperationsEngine` remains the single business authority. Do not fork, replace, or duplicate its transition/business rules.
- PWA and Android overlay remain presentation surfaces over the same operational state and application-facing contracts.
- A persistence failure must not advance the workflow, close a form, clear entered values, or report success.
- A successful business action requires a confirmed durable local commit.
- SQLite remains the sole authoritative Android operational database. Do not add a second database, SAF recovery vault, local restore PIN, or manual restore path.
- Clear Data and uninstall/reinstall recovery remain deferred to a future cloud-backup phase. Never ask the user to clear app data or uninstall for testing.

### 2.2 The extraction rule (critical scope guard)

Architectural extraction is allowed during Delivery 1 **only when it directly enables a demonstrated persistence/recovery fix or makes that exact behavior testable**.

Before extracting code, state:

1. The concrete persistence/recovery defect or untestable boundary.
2. Why the current boundary prevents a reliable fix or proof.
3. The smallest extraction that removes that obstacle.
4. The regression tests that prove behavior is unchanged.

If those four points cannot be answered, defer the extraction to Delivery 2 or do not do it.

Do not refactor unrelated code because a file is already open. Do not split classes merely because they are large. Do not introduce abstractions for hypothetical future requirements.

### 2.3 Keep the system deliberately small

Do not introduce microservices, message brokers, full event sourcing, a second live database, cloud sync, multi-driver/fleet support, continuous GPS tracking, predictive features, financial intelligence, or speculative plugin frameworks as part of this plan.

Do not replace working infrastructure merely to use a preferred pattern. Reuse the existing SQLite database, operation receipts/idempotency model, repository contracts, application engine, and test infrastructure wherever they satisfy the requirement.

## 3. Delivery 1 — Persistence and recovery foundation

### Objective

Prove and close the real gaps in durable writes, retries, database upgrades, draft preservation, and restoration. Keep the existing architecture in place unless a narrowly scoped extraction is necessary under Section 2.2.

### Work package 1A — Establish the reliability test baseline

Inspect the current implementation and tests before adding new mechanisms. Reuse existing test fixtures and helpers.

Cover these invariants:

- A business record and its operation receipt commit atomically.
- A failed transaction leaves no partial business records or receipts.
- Repeating the same operation ID returns the prior committed outcome and does not create duplicate records.
- A failure or uncertain result is never presented as success.
- A retry does not replay a committed action or advance the workflow twice.
- The active workflow remains unchanged after a failed write.
- Corrections preserve original records and apply only through the existing supported correction rules.
- PWA and overlay observe the same committed operational state.

Extend existing tests where possible; do not create duplicate test frameworks for the same boundary.

### Work package 1B — Android SQLite migrations

The current Android database implementation is in `android/app/src/main/java/com/samtravels/driver/DriverStateDatabase.kt`; the current schema version is 13.

- Inspect the actual migration code and historical schema definitions before writing fixtures.
- Add real upgrade-path tests for representative supported historical versions, including v8→v13 and v12→v13 where those versions are supported by the migration chain.
- Fixtures must represent the historical schema, not a newly created current-version database with a renamed version number.
- Seed representative business records and operation receipts before upgrade.
- Verify all supported records, identifiers, timestamps, relationships, corrections, and operation receipts survive migration.
- Verify migration is safe to reopen and does not duplicate data.
- Exercise migration failure/rollback behavior where the database API permits it.
- Keep migrations additive and preserve the current database identity. Do not change schema version or production migration code without a demonstrated requirement.

The existing fresh-database/idempotency test is not evidence of a historical migration. Report fresh-schema and historical-upgrade coverage separately.

### Work package 1C — Draft persistence and recovery

Fare and cancellation drafts use app-private AtomicFile JSON stores (`files/driver-fare-drafts.json` and `files/driver-cancellation-drafts.json`) owned by `OverlayDraftStore`; they are keyed by the active shift and trip/pickup context. The host process-death harness must inspect these exact files, not the legacy SharedPreferences names.

- Inspect current draft formats, lifecycle, association fields, and clearing conditions.
- Ensure drafts are associated with the correct active shift/trip/pickup context.
- Preserve drafts after failed or uncertain commits.
- Clear a draft only after the corresponding business write is confirmed committed.
- Handle malformed, stale, or wrong-context drafts safely without attaching them to another trip.
- Keep PWA draft behavior consistent with the existing `fareDraft` and `cancellationDraft` feature logic.
- Extract a focused draft-store class only if doing so directly enables correct persistence, context validation, or process-death testing. Do not refactor the entire overlay service in this delivery.

### Work package 1D — Prove real process-death recovery

A database close/reopen test or an in-process service restart is not proof of process death.

Use a host-controlled, two-phase Android test:

1. Launch the app and create a real fare or cancellation draft in the real app-private storage.
2. Terminate the application process without clearing app data.
3. Relaunch the app in a new process.
4. Verify the original draft values and the correct active driver context are restored.
5. Submit once and verify exactly one business operation and one durable receipt exist.
6. Repeat for the other draft type and relevant active workflow state.

Reuse the existing lifecycle host harness only after verifying that it truly crosses a process boundary. If it does not, repair or replace only the harness needed to establish that proof. Do not label an in-process test as process-death coverage.

### Delivery 1 exit gate

Delivery 1 is complete only when:

- Transaction rollback and idempotency cases pass.
- Historical migration fixtures and upgrade assertions pass.
- Fare and cancellation drafts survive the real process-death scenario.
- Active committed driver state is restored without replaying a committed action.
- Existing driver workflow and form regression tests pass unchanged.
- Required TypeScript and Android CI workflows complete successfully on the exact delivery commit.

No unrelated architecture cleanup is an exit criterion.

### Delivery 1 verified completion record — 2026-12-28

**Status: COMPLETE for the frozen software/persistence acceptance scope.** The documentation close commit and its CI verification remain the mandatory stage boundary before Delivery 2 begins.

- **Code completion commit:** `c268b8ebe5faa7803f3028f72f5372a5123d955b`
- **Push CI:** run `52213948392` — completed, success.
- **Push Android Build:** run `52213948390` — completed, success, including the signed release build and emulator in-place package-update gate.
- **PR CI:** run `52213950442` — completed, success.
- **PR Android Build:** run `52213950438` — completed, success. The signed-release job is intentionally skipped on pull-request events by its workflow condition; the push run executed and passed it.

Verified automated evidence on that code commit:

- Android instrumentation main suite: **22/22 passed**. Coverage includes fresh schema, v8→v13 and v12→v13 historical SQLite fixtures, failed v8 migration rollback, transaction rollback across shift/trip/fuel writes, operation-receipt atomicity, duplicate/replayed shift/trip/fare/cancellation/fuel/correction commands, active workflow-state recovery, and overlay form regressions.
- Historical migration fixtures preserved the supported legacy records, IDs, timestamps, relationships, location snapshots, corrections (v12), and operation receipts. Reopening the upgraded database did not duplicate records.
- Host-controlled fare recovery used the real shared overlay form and app-private draft store. Fare PID `2774 → 2870` was terminated with SIGKILL without clearing app data; the exact `123.45` draft value was verified in app-private preferences before and after app launch, and the restored real form's Save Fare action was enabled. Submission completed the trip, returned the shift to Idle, and produced exactly one durable operation receipt. The test locates the fare field by its stable form-contract ID and checks the persisted value plus form readiness because WebView accessibility does not reliably expose `input[type=number]` text.
- Host-controlled cancellation recovery used the real shared overlay form and app-private draft store. Cancellation PID `3219 → 3318` was terminated with SIGKILL without clearing app data; the selected driver-cancellation type and zero-fee value were restored in a fresh process. The real Save cancellation action was enabled; submission produced exactly one cancellation record and one durable operation receipt. The test uses the explicit `No fee — ₹0` action instead of relying on WebView numeric-input accessibility; non-zero fee entry remains additional regression coverage.
- The committed passenger-trip state was exercised across app-process death (PID `3575 → 3670`) and Android emulator reboot. The run verified `BOOT_COMPLETED` overlay restoration in service PID `1838`.
- TypeScript typecheck, lint, tests, and production build passed in both push and PR CI. Android debug APK builds and emulator instrumentation passed in both events.

**Scope and deferred proof:** No production application code, schema version, database identity, accepted workflow, or user-facing form behavior was changed for this Delivery 1 test/recovery work. The work remained within test fixtures and host-controlled verification. Physical-phone acceptance remains outstanding and is not implied by emulator CI. The process-death cancellation scenario uses the valid zero-fee path; dedicated non-zero cancellation-fee entry coverage remains additional regression work. The signed emulator gate proves package/signature update acceptance from published v16, not physical-device update or preservation of a populated operational database.

Delivery 2 is authorized only after this stage-close documentation commit is committed and its required CI is verified green; no Delivery 2 implementation may begin before that gate passes.

## 4. Delivery 2 — Architecture uncoupling, behavior preserved

### Objective

Reduce real coupling in the database, persistence bridges, overlay service, and fuel feature. The reliability tests from Delivery 1 become mandatory regression protection.

This delivery is not a rewrite. Retain the same business engine, database, commands, persisted data, user-visible workflow, and platform behavior.

### Work package 2A — Database responsibility boundaries

Only after Delivery 1 proves the existing database behavior:

- Identify cohesive responsibilities currently mixed into `DriverStateDatabase.kt` (schema/migrations, transaction coordination, operation receipts, record mapping, query/read paths, integrity checks).
- Extract only boundaries that have independent responsibilities and can be tested without exposing SQLite implementation details.
- Keep the existing database facade/API as the stable entry point during extraction.
- Keep transaction ownership explicit. A transaction spanning multiple tables must remain one transaction on the same database connection.
- Do not create multiple database helpers/connections that weaken atomicity.
- Do not change schema or data representation just to make extraction easier.

A class-size reduction by itself is not a reason to extract.

### Work package 2B — Persistence bridge boundaries

Compare the actual method names, payload schemas, errors, receipts, and return values of:

- `src/infrastructure/persistence/native/NativeDriverStateRepository.ts`
- `src/overlay-engine/NativeOverlayDriverStateRepository.ts`
- `android/app/src/main/java/com/samtravels/driver/DriverStatePlugin.kt`
- The overlay JavaScript-interface bridge.

Then:

- Preserve one application-facing repository contract.
- Share only behavior that is demonstrably identical (command mapping, receipt/error interpretation, validation common to both transports).
- Keep Capacitor and overlay JavaScript-interface transport adapters separate where their mechanics differ.
- Preserve compatibility with the existing SQLite coordinator and operation IDs.
- Do not force a shared `BridgeDriverStateRepository` if the transports do not have a clean common contract. The abstraction is optional; correctness and clarity are mandatory.

### Work package 2C — Overlay service responsibility boundaries

The overlay service currently owns lifecycle, WindowManager, gestures, WebView/forms, draft handling, state display/timers, and command dispatch.

Extract only the responsibilities that can be independently owned and tested:

- Window placement/add/remove and docking.
- Gesture recognition and drag/swipe state.
- Form lifecycle and submission coordination.
- State/timer presentation.
- Draft storage (only if not already extracted in Delivery 1).

Keep `DriverOverlayService.kt` as the lifecycle/composition coordinator. Preserve foreground-service behavior, restart policy, manifest declarations, overlay permissions, WebView ownership, and all accepted gestures/forms. Do not redesign the UI or change gesture thresholds as part of structural extraction.

### Work package 2D — Fuel feature boundaries

`src/features/fuel/FuelShortcut.tsx` currently crosses presentation, operations, location capture, and overlay behavior.

- Keep fuel calculation and business validation in the existing domain/application engine.
- Separate form presentation from orchestration where this reduces direct infrastructure imports.
- Put location capture behind a narrow capability/provider boundary only if that makes GPS failure handling and tests independent of the form.
- Let the caller/orchestrator own overlay minimize/restore behavior; the fuel form should not directly own unrelated overlay lifecycle.
- Preserve the existing fuel fields, calculation rules, offline save, active shift/trip state, and UI behavior.
- Do not introduce a generic dependency-injection framework for this one feature.

### Delivery 2 exit gate

- All Delivery 1 persistence and recovery tests remain green.
- Existing PWA and Android workflow/form tests pass.
- No duplicate business rules or second source of state has been introduced.
- Database transaction boundaries and operation receipt semantics are unchanged.
- Both persistence transports still use the same Android SQLite database.
- Extracted units have focused tests at their real boundaries.
- Required CI workflows complete successfully on the exact delivery commit.

### Delivery 2 verified completion record — 2026-12-28

**Status: COMPLETE for the frozen architecture-uncoupling scope.** This record closes Delivery 2 only; Delivery 3 and physical Android acceptance have not started.

- **Code completion commit:** `e3a78cd8446f038f97df989e888c413abaf63f80`
- **Push CI:** run `52221396100` — completed, success.
- **Push Android Build:** run `52221396117` — completed, success, including the signed APK and in-place update gate.
- **PR CI:** run `52221401039` — completed, success.
- **PR Android Build:** run `52221401089` — completed, success.
- All four workflow runs used the exact code completion SHA above.

**Verified boundary changes:**

- **2A — SQLite operation receipts:** moved operation-receipt lookup, insertion, receipt construction, and payload hashing from `DriverStateDatabase.kt` into `DriverOperationReceipts.kt`. The existing database facade remains the entry point. Every helper receives the caller's active `SQLiteDatabase` connection; transaction begin/commit/rollback ownership remains in the database facade. No second connection, helper-owned transaction, schema change, or data representation change was introduced.
- **2B — Persistence bridges:** compared the two TypeScript implementations against `DriverStateRepository` and the native/overlay bridge paths. Both repository adapters retain the same application-facing contract. The Capacitor plugin is an asynchronous typed plugin transport; the overlay WebView uses a JavaScript-interface JSON transport and service dispatch. Those mechanics are not identical, so no forced shared bridge adapter was added. Existing TypeScript typecheck verifies both implementations against the repository contract. Native SQLite remains the one Android source of truth.
- **2C — Overlay responsibilities:** extracted app-private fare/cancellation draft restore, durable persistence, and post-commit cleanup into `OverlayDraftStore.kt`; the real overlay form now merges each edit into a ref-backed latest draft before persisting, preventing rapid field updates from overwriting one another with stale React closures. The process-death test waits only on the actual durable preference value with a bounded deadline after the WebView callback. Two focused instrumentation tests cover fare/cancellation draft round trips and zero-fee restoration. Extracted pure drag/swipe thresholds, tap classification, docking, and bubble geometry into `OverlayGesturePolicy.kt`, with focused unit tests. `DriverOverlayService.kt` remains the lifecycle/composition coordinator for foreground-service, WindowManager, WebView, and state/timer ownership; no speculative service framework or user-visible gesture change was introduced.
- **2D — Fuel feature:** extracted the controlled fuel form into `FuelEntryForm.tsx`. `FuelShortcut.tsx` remains the orchestrator for Driver Operations Engine calls, location snapshot capture, business timestamps, and overlay minimize/restore. The form receives explicit state and callbacks and does not directly own persistence, GPS, or overlay lifecycle. Three focused server-rendered component tests cover its fields, reference context, busy/failure presentation, and closed state.

**Automated evidence on the exact code commit:**

- PWA typecheck, lint, unit tests, and production build passed in both push and PR CI.
- Android debug APK builds passed in both push and PR workflows.
- Android instrumentation main suite: **24/24 passed**, including the Delivery 1 migration, rollback, idempotency, workflow recovery, and overlay regressions plus the two new `OverlayDraftStoreTest` cases.
- The pure overlay gesture policy unit tests passed in the Android test build.
- The real overlay host-controlled fare draft process-death path passed: process PID `2768 → 2863`; the app-private draft was restored in the fresh process and the operation submitted once.
- The real overlay host-controlled cancellation draft process-death path passed: process PID `3180 → 3271`; driver/zero-fee draft was restored in the fresh process and the operation submitted once. The test polls the durable preference with a bounded deadline after the WebView callback; it still asserts the exact stored values before process termination.
- Active passenger-trip state recovery passed across process death (PID `3487 → 3583`), and emulator reboot restored the overlay through `BOOT_COMPLETED` (service PID `1891`).
- The push signed-release gate verified the signing certificate matches the published app, package identity and increasing version code, downloaded/verified published v16, and accepted the signed in-place update from version 16 to version 940. This is package-manager update acceptance only; it does not prove preservation of a populated operational database.

**Behavior and deferred boundaries:** no business rules, command payloads, repository contract methods, database schema/version, database identity, transaction boundaries, persisted record shapes, fuel fields/calculation, accepted workflow transitions, UI layout, focus, or gesture thresholds were intentionally changed. No forced common bridge was introduced where transport mechanics differ. Android WindowManager/WebView/service lifecycle and state/timer composition remain in the service because their ownership is tied to Android lifecycle callbacks; no independent lifecycle owner was justified by this delivery. Physical Android phone acceptance remains outstanding. Emulator process-death/reboot and signed package-update evidence must not be described as physical-device acceptance or populated-database preservation.

Delivery 3 is **COMPLETE for the frozen software and automated release-integrity scope** on code commit `55721b8b73dc2ae2c7eb8ac79d1ac0c30644e102`. Exact-SHA PWA/Android CI, host-controlled lifecycle recovery, and signed in-place update compatibility passed. Physical Android phone acceptance remains a separate, outstanding final proof stage.

## 5. Delivery 3 — End-to-end operational reliability and release integrity

### Objective

Prove complete driver operations across normal, offline, permission, retry, lifecycle, and release/update conditions.

### Work package 3A — Fuel and GPS

Test the real fuel operation end to end:

- Correct quantity/amount calculations and rounding.
- Partial tank fill and full-to-full interval behavior.
- Manual odometer validation and active workflow preservation.
- Offline local save and durable receipt.
- GPS available, permission denied, provider unavailable, timeout, stale timestamp, and malformed location result.
- GPS failure never blocks or rolls back a valid fuel save.
- Retried/duplicate fuel submission creates one record.
- Persist the exact pending fuel command envelope (payload, event/record times, GPS snapshot, entry ID, operation ID) before dispatch; restore and replay the same operation after app/WebView process recreation. If the envelope is unreadable, fail closed rather than risk a duplicate.
- GPS timestamps are parsed as instants; equivalent offset representations are not treated as different events.

Keep GPS point-in-time and best-effort. Do not add continuous tracking.

### Work package 3B — Overlay and lifecycle

Verify:

- Swipe/drag/dock/minimize/restore behavior.
- Fare and cancellation form open, close, dismiss, validation, failure, retry, and success paths.
- Keyboard/IME interaction and form value preservation.
- Overlay bubble/service lifecycle and state restoration.
- App process death, service recreation, device reboot, and in-place app update recovery.
- Overlay operation does not unexpectedly foreground MainActivity.
- Timers derive from persisted timestamps and do not depend on process lifetime.
- User-approved End Shift from Going to Pickup and At Pickup requires explicit confirmation and a durable zero-fee driver cancellation before shift completion. When ending at At Pickup, preserve arrival time/location in the cancellation. If the final shift-end write fails, leave the active shift in Idle for retry; Passenger Trip and Fare Pending remain blocked. Reconcile a possibly committed shift-end write by reading the shift ID before asking the driver to retry.

Automated tests should cover deterministic behavior. Physical-device-only behavior must remain explicitly marked as pending until tested on the actual phone.

### Work package 3C — State synchronization and polling

The current one-second polling in `src/features/drive/useDriveWorkspace.ts` may compensate for overlay writes occurring outside the main WebView.

- Do not remove polling at the start of this work.
- First inspect all write paths and event delivery lifecycle.
- If a native post-commit notification is the simplest reliable mechanism, publish only after the SQLite transaction commits.
- Deliver the event to the main WebView and update the relevant application state.
- Test events from both main app and overlay writes.
- Test listener registration/removal, app foregrounding, service restart, event loss, and stale/out-of-order notifications.
- Keep startup/foreground reconciliation as a fallback so a missed event cannot leave the UI permanently stale.
- Remove or reduce polling only after the notification path and fallback are proven. If the simpler reliable choice is to retain polling, retain it and document why.

**Implementation decision:** retain the bounded one-second poll while the PWA is visible and a shift is active. Startup/focus/visibility reconciliation, stale-refresh generation checks, and the active-shift guard remain in place. The PWA and native overlay use separate WebViews; a new cross-surface event-delivery subsystem would add lifecycle and missed-event failure modes without improving the current shared-SQLite correctness boundary.

Do not introduce a message broker or cross-process event infrastructure for an in-process app unless actual process boundaries require it.

### Work package 3D — Release integrity

- Build the intended release APK using the repository's actual signing configuration.
- Keep signing secrets out of source control and chat.
- Verify APK signature and package/version metadata.
- Verify versionCode/versionName upgrade compatibility.
- Verify an in-place upgrade preserves the existing app-private SQLite database and active workflow.
- Verify migrations run on upgrade without duplicate records or lost drafts.
- Do not use uninstall or Clear Data as the normal upgrade test.
- Report signing/build verification separately from physical-device installation and update verification.

### Delivery 3 exit gate

- Fuel/GPS automated scenarios pass.
- Overlay lifecycle and synchronization regressions pass.
- Polling is removed only if the replacement has demonstrated equivalent or better correctness; otherwise it remains.
- Release APK build/signature/version checks pass.
- In-place upgrade and database-preservation evidence is recorded.
- Required CI workflows complete successfully on the exact delivery commit.

### Delivery 3 verified completion record — 2026-12-28

**Status: COMPLETE for the frozen software/automated acceptance scope.** This does not close the separate physical Android acceptance stage.

- **Code completion commit:** `55721b8b73dc2ae2c7eb8ac79d1ac0c30644e102`
- **Push CI:** run `52354226383` — completed, success (192 tests across 39 files, formatting, typecheck, lint, production build).
- **PR CI:** run `52354238407` — completed, success on the same code SHA.
- **Push Android Build:** run `52354226397` — completed, success, including debug APK, 30/30 instrumentation tests, host-controlled recovery, and signed in-place update gate.
- **PR Android Build:** run `52354238425` — completed, success. Its signed-release job is intentionally skipped for pull-request events; the push run executed the signed gate.
- **Signed APK/update job:** `161931883546` — completed, success. Artifact: `18075845946` (versionCode `1154`, versionName `1.0.1154`).

Verified automated evidence:

- Fare and cancellation form drafts were written through the real overlay WebView, survived actual app-process termination, were restored in a fresh process, and submitted once. The host harness verified the app-private AtomicFile JSON before termination, immediately after termination, and after sticky-service recovery.
- Android emulator verified sticky foreground-service recovery after process death and overlay restoration after reboot through `BOOT_COMPLETED`.
- Android instrumentation: **30/30 passed**, including fuel/GPS persistence, overlay swipe/form regressions, SQLite historical migration, and legacy draft migration coverage.
- Signed in-place update installed over the published v16 APK without uninstall or Clear Data. The existing populated operational database upgraded from schema v12 to v13; operational records, active workflow, and legacy fare/cancellation drafts were preserved. The v16 SharedPreferences drafts were migrated into the new per-form AtomicFile JSON stores before the old preference namespace was cleared.
- Fuel retry persistence keeps the exact command payload, timestamps, GPS snapshot, entry ID, and operation ID; uncertain retries replay the same command identity. GPS remains best-effort and cannot block a valid fuel save.
- End Shift is supported from Idle, Going to Pickup, and At Pickup. Either pickup state requires explicit confirmation and a zero-fee driver cancellation; At Pickup preserves arrival time/location. Passenger Trip and Fare Pending remain blocked. Uncertain shift-end commits are reconciled by stable shift ID.
- The bounded one-second poll remains while the PWA is visible and a shift is active. Startup/focus/visibility reconciliation, stale-refresh generation checks, and the active-shift guard remain the reliability fallback; no unproven cross-WebView event bus was introduced.

**Deferred physical-device proof:** overlay gesture feel/docking over other apps, actual GPS provider/permission behavior and capture timestamps, keyboard/IME handoff on the physical phone, physical process-death/reboot recovery, and physical in-place update/data preservation. Emulator CI is not physical-device acceptance. Non-zero cancellation-fee process-death coverage remains additional regression work; the host-controlled recovery proof uses the valid zero-fee path.

## 6. Delivery 4 — Architecture boundary hardening (approved 2026-12-29)

### Objective

Close the concrete feature-to-platform coupling found in the current Drive action hooks and add executable regression protection for the dependency direction already required by this architecture. This is a software-only stage. Physical Android acceptance remains a separate subsequent proof stage.

### Work package 4A — Remove feature-owned overlay presentation dependency

Current evidence at the approved starting commit: `src/features/drive/useFareActions.ts` and `src/features/drive/useCancellationActions.ts` import `nativeOverlay` directly and invoke `restoreSwipeBarAfterFormSubmit()` after a successful business commit. The feature action hooks therefore know about a platform-specific presentation adapter.

- Move ownership of post-submit overlay restoration to the Drive composition/coordinator boundary.
- Pass a narrow callback/capability into the fare and cancellation action hooks; keep those hooks unaware of the native overlay implementation.
- Preserve best-effort semantics: a successful durable business commit remains successful even if overlay expansion fails.
- Preserve the existing ordering and user-visible success/error behavior unless a test demonstrates an existing bug requiring a separately approved change.
- Do not move business commands or validation out of `DriverOperationsEngine`.

### Work package 4B — Executable dependency-boundary regression suite

- Inspect and codify the existing layer rules: domain is independent of application, infrastructure, React/UI, and platform; application depends inward on domain and ports, not infrastructure or presentation; shell/navigation/surface composition remains feature-agnostic; features do not import another feature's internals or reach directly into persistence/Android implementations.
- Reuse and strengthen the existing ESLint restrictions where they are the correct enforcement mechanism. Add a focused architecture test only for dependency rules that are not reliably enforced by the existing lint configuration.
- Check relative and aliased import forms and avoid false positives from test fixtures, type-only imports, or harmless shared contracts.
- Include a positive control proving legitimate application-facing contracts and shared domain imports remain allowed.
- Ensure the regression check itself is included in the normal test/lint CI path.

### Work package 4C — Evidence-based review of shared boundaries

- Trace the current shared `DriverStateRepository` contract and shared `driverOperations` instance through the active feature paths.
- Do not narrow or split either merely because it is broad or globally constructed. Make a change only if a concrete, reproducible dependency or testability problem is found and the smallest correction fits the existing modular-monolith architecture.
- Record findings and explicit non-changes when no defect is demonstrated.

### Work package 4D — Path-aware Android CI without losing required checks

Current evidence at the approved starting commit: `.github/workflows/android-ci.yml` declares no path filter for `push`, so every push to the feature branch starts the APK and emulator jobs. Its `paths` block is incorrectly nested under `workflow_dispatch` (manual dispatch is not a path-filtered event). The pull-request event has a workflow-level path filter, which can omit the workflow/check entirely for documentation-only PRs and risk leaving a required status check pending.

- Keep the Android workflow present for pushes and pull requests; do not use workflow-level path filters that make its required check disappear.
- Add a lightweight, always-running change-scope job that detects Android-relevant source, native project, build/dependency/configuration, and Android workflow/script changes.
- Gate APK compilation, emulator/database migration tests, and the signed update gate on that detection result. Manual workflow dispatch must explicitly run the Android jobs.
- For documentation-only (and other non-Android) changes, the scope job must complete successfully with a clear skip explanation; Android build/test jobs may be skipped, while the workflow itself completes without a missing required check.
- Keep PWA CI running for documentation changes and add/retain documentation validation there; do not skip general CI merely because the change is docs-only.
- Verify both sides: a docs-only PR/push does not create an APK artifact or start an emulator, while Android-relevant changes still run all existing Android checks and produce the expected artifact. Preserve PR and push coverage and signed-release gating semantics.

**Work package 4D workflow implementation record — 2026-12-29**

- **Final workflow code commit:** `f1f2074d35a07f97a4f5c57674b44cbaa76865c6`.
- **Push CI:** run `52373148575` — completed, success.
- **PR CI:** run `52373158623` — completed, success.
- **Push Android Build:** run `52373148564` — completed, success. Change detection, debug APK build/upload, emulator database migration/lifecycle tests, and signed APK/update compatibility gate all passed; signed gate job `161997122995` completed successfully.
- **PR Android Build:** run `52373158603` — completed, success. Change detection, debug APK build/upload, and emulator database migration/lifecycle tests passed; signed-release gate was skipped by its push-only condition as designed.
- **Detection semantics:** push events compare `github.event.before` with the pushed HEAD (all commits in that push); pull-request events explicitly check out the PR head and compare only that head commit with its first parent. Manual dispatch always enables full Android validation. The Android workflow remains present on every push/PR event, preserving the check; APK/emulator jobs are gated at job level.
- **False-start evidence:** the first path-filter implementation at `1de00b8c0ae0cabe3039fad7d92384cdb0aff363` correctly skipped Android on the documentation-only push run `52372258522`, but the PR event `52372266141` compared the whole PR diff and unnecessarily ran Android. This did not satisfy the acceptance criterion. It was replaced by the per-event Git diff implementation in `f1f2074d35a07f97a4f5c57674b44cbaa76865c6`.
- **Docs-only behavioral verification:** documentation-only commit `d1ba988f4023b7bff3904333b6fa9821aa63cd3b` completed successfully on both events. Push CI run `52375050562` and PR CI run `52375056925` both succeeded. Push Android Build run `52375050988` and PR Android Build run `52375056693` both completed successfully; each had successful change detection and skipped APK build, emulator migration tests, and signed-release jobs. This verifies the required workflow check remains present and green without producing an APK or starting an emulator for documentation-only changes.

**Work package 4D status: COMPLETE.** The path-aware Android workflow is implemented and verified for Android-relevant changes, documentation-only pushes, documentation-only PR updates, and manual dispatch configuration. Delivery 4 work packages 4A–4C remain NOT STARTED and may begin only after this documentation-close commit's required CI is green.

### Delivery 4 exit gate

- Fare and cancellation action hooks no longer import or call the native overlay implementation directly.
- The Drive coordinator owns best-effort post-submit overlay restoration, with tests proving restoration failure cannot reverse a committed business result.
- Automated dependency checks cover the actual layer and feature rules, including a negative prohibited-import case and a positive allowed-contract case.
- Existing fare/cancellation failure handling, draft retention/cleanup, command behavior, engine authority, transaction/idempotency semantics, forms, workflow transitions, and overlay behavior remain covered and unchanged.
- The broad repository contract/global engine are changed only if evidence demonstrates a concrete defect; otherwise the review is documented with no speculative refactor.
- Full TypeScript formatting/typecheck/lint/tests/production build and required Android tests/build pass. Required CI workflows are completed successfully on the exact code and documentation completion commit.
- Physical-device testing is not part of this delivery and remains the next separate proof stage.

**Status: DELIVERY 4 COMPLETE for the software-only scope (2026-12-29).** Work packages 4A–4D are implemented and verified. Physical Android acceptance remains a separate, outstanding user-performed proof stage.

### Delivery 4 verified completion record

- **Code completion commit:** `bdc659991e7a8fe4295e53e9fe4f2bf1c96f1fa9` on `feature/driver-acceptance-final`.
- **Push PWA CI:** run `52390502522` — completed, success (formatting, typecheck, lint, unit tests, PWA production build).
- **PR PWA CI:** run `52390509994` — completed, success on the same code SHA.
- **Push Android Build:** run `52390502468` — completed, success. Android change detection, debug APK build/upload, emulator database migration and lifecycle tests, and signed APK/update compatibility gate all passed. Signed gate job: `162056393242`.
- **PR Android Build:** run `52390510025` — completed, success. Android change detection, debug APK build/upload, and emulator database migration/lifecycle tests passed. The signed-release job was skipped under its push-only condition, as designed.
- All four required workflow runs completed successfully against the exact code completion SHA above.

**4A — Drive overlay coordination:** fare and cancellation action hooks no longer import or invoke `nativeOverlay`. The Drive coordinator owns the native adapter reference and injects a narrow restoration callback. `restoreOverlayAfterCommittedAction` treats overlay expansion as best-effort after the engine confirms a durable commit; its focused tests verify one restoration request and that a thrown presentation error cannot propagate as a business-save failure. The hooks retain their existing command, validation, draft, and message behavior.

**4B — Executable dependency boundaries:** ESLint restrictions now protect domain, application, shell/navigation/surface composition, and feature boundaries. The TypeScript architecture suite resolves actual production imports and checks relative and aliased paths, type-only/re-export/import-type/dynamic import forms, excludes test fixtures from the production graph, and includes both prohibited-import and allowed-contract controls. The actual production dependency graph is checked in the normal Vitest CI path.

**4C — Shared contracts and engine review:** traced `DriverStateRepository` through `DriverOperationsEngine` and the application composition instance in `src/app/driverOperations.ts`. The engine receives one platform-selected repository adapter; active feature operations use the shared engine instance rather than constructing competing engines or writing to persistence directly. The repository contract remains shared across shift, trip, fare, cancellation, fuel, timeline, and correction operations. No reproducible defect justified narrowing/splitting the contract or replacing the shared engine instance, so both were deliberately left unchanged.

**4D — Path-aware Android CI:** completed earlier at workflow commit `f1f2074d35a07f97a4f5c57674b44cbaa76865c6`, with docs-only push/PR proof on `d1ba988f4023b7bff3904333b6fa9821aa63cd3b` (runs and skip behavior recorded above). The current Delivery 4 code commit changed Android-relevant files, so its Android APK, emulator, and push signed-update checks ran rather than being skipped.

**Behavior and scope preserved:** no business rules, engine command semantics, operation IDs, idempotency behavior, transaction boundaries, database schema/identity, repository methods, workflow transitions, fare/cancellation form fields, or user-visible interaction behavior were intentionally changed. The final corrective change on this code head only dismisses the Android test keyboard before tapping the restored cancellation Save control; it does not change production behavior.

**Deferred proof:** physical-phone overlay interaction over other apps, gesture/docking feel, GPS hardware/provider/permission behavior, physical keyboard/IME handoff, physical process-death/reboot recovery, and physical in-place update/data preservation remain unverified. Emulator CI is not physical-device acceptance.

## 7. Physical Android acceptance — separate final proof

Automated CI and emulator tests do not prove physical-device behavior.

On the actual Android phone, verify and record:

- Install/update path without clearing app data.
- Start shift, pickup, trip, fare, cancellation, end shift, and odometer flow.
- Fare/cancellation form layout, keyboard, focus, gestures, and save-failure behavior.
- Overlay use over other apps, docking, minimizing, restoring, and service behavior.
- Fuel calculations, save, GPS permission/provider behavior, and active workflow preservation.
- Process termination and relaunch.
- Device reboot and recovery.
- In-place APK update and preservation of existing data.

Never claim a physical check was completed unless it was actually performed on a physical device. The user performs the physical-phone acceptance; report the exact checks still outstanding.

## 8. Required verification and reporting protocol

For every delivery:

1. Record the exact starting branch and commit.
2. Inspect relevant production code and existing tests before editing.
3. Make one cohesive change set tied to the delivery exit criteria.
4. Run focused tests first, then the full applicable TypeScript and Android test/build suite.
5. Push/commit to `feature/driver-acceptance-final` and verify the resulting exact head SHA.
6. Inspect GitHub Actions runs for that exact SHA.
7. Treat a workflow as green only when it is `completed` with conclusion `success`.
8. Fix failures before starting the next delivery.
9. Report changed files, behavior changed (if any), behavior deliberately unchanged, tests run, exact CI run IDs/conclusions, and remaining device-only proof.

Never infer green CI from a queued, in-progress, skipped, cancelled, or older-SHA run. Never describe emulator coverage as physical-device acceptance.

## 9. Scope-change and stop rules

Stop and ask the user before proceeding if:

- A requirement would change an accepted driver workflow or visible form behavior.
- A fix requires a new database, cloud dependency, data-loss risk, or destructive migration.
- The proposed abstraction cannot be justified by a current defect or test boundary.
- A test can pass only by weakening an existing workflow assertion.
- A production change would make a committed operation ambiguous or non-idempotent.
- The work requires expanding into cloud backup, multi-driver/fleet, continuous GPS, financial intelligence, or another deferred feature.

When a test fails:

- Identify whether the failure is a product defect, test setup defect, environment issue, or flaky synchronization.
- Fix the underlying cause.
- Do not hide it with sleeps, broad retries, relaxed assertions, or test deletion. A bounded retry is acceptable only when it addresses a demonstrated transient UI synchronization boundary and still asserts the final committed result.

When an extraction is proposed, apply Section 2.2. If it does not directly serve the current delivery's acceptance criteria, defer it.

## 10. Deferred scope (not authorized by this plan)

- Cloud backup and restore, including Clear Data/reinstall recovery.
- Multi-driver, multi-vehicle, and fleet management.
- Continuous GPS tracking or trip-by-trip location history.
- Cloud sync and external integrations.
- Advanced analytics, predictive learning, and recommendations.
- Financial intelligence or other unrelated product modules.
- UI redesign or changes to the accepted driver workflow.

These items require a separate explicit decision and plan.

## 11. Frozen decision

The user approved the following execution rule:

> Architectural extraction may happen during Delivery 1 only when it directly helps solve or test a demonstrated persistence problem. Do not refactor unrelated code just because it is already being touched.

This plan stays frozen until the user explicitly changes it. New ideas are evaluated against the mission, acceptance criteria, and stop rules above; they are not added automatically.

PR #42 remains **open, draft, and unmerged** throughout implementation and physical acceptance.

## Mandatory stage-close documentation gate

A stage is not complete merely because its code and tests pass. Before any work begins on the next delivery or phase, complete this documentation gate:

1. Update this execution plan's stage status and evidence, including what was completed, what was deliberately deferred, and any approved deviations.
2. Update `docs/ROADMAP.md` so its current checkpoint, completed/incomplete items, and next authorized stage match the verified repository state.
3. Update the relevant supporting documents affected by the completed stage (for example, architecture, persistence, testing, lifecycle, or release documentation). Change only documents whose facts or instructions were affected; do not create duplicate documentation for its own sake.
4. Record the exact completion commit SHA, relevant test commands/results, exact GitHub Actions run IDs and conclusions, and any remaining proof that belongs to a later stage. Distinguish automated, host/process-lifecycle, and physical-device evidence.
5. Inspect the documentation diff for accuracy and consistency with the implementation. Do not mark a stage complete or claim evidence that has not been verified.
6. Commit the documentation update before starting the next stage. If required CI for the documentation commit is still running or fails, wait/fix it before proceeding.

If a stage is only partially complete, document it as partial and do not advance the roadmap checkpoint. This gate applies after every defined stage/delivery and any separately gated substage that the plan explicitly treats as a completion boundary. It does not require a documentation-only commit after every small task within an active stage.

## Delivery 5 — GPS reverse-geocoded address enrichment (approved 2026-12-29)

Status: **COMPLETE — software and automated acceptance (2026-12-29).** Live provider validation and physical-phone acceptance remain separate outstanding checks.

This is a bounded additive feature; it does not alter existing driver workflows
or operational business rules.

### Objective

Enrich each newly captured GPS snapshot with a readable address after the
original GPS snapshot has already been durably saved. GPS coordinates, accuracy,
and capture timestamp remain authoritative and unchanged. Address enrichment is
optional secondary work and must never delay or fail a shift, trip,
cancellation, or fuel operation.

### Frozen product decisions

- Geoapify is the initial reverse-geocoding provider, isolated behind a
  provider-independent contract and replaceable adapter. No domain, GPS capture,
  repository, or UI code may depend directly on Geoapify response types or
  endpoints.
- The UI uses a consistent two-line address: primary line is the best available
  road/locality/recognisable place; secondary line is the best available
  neighbourhood/city. Do not force absent components. Optional full formatted
  address is reserved for location details.
- Original GPS coordinates remain the fallback while pending or after failure.
  Never imply a street-level result is exact when GPS accuracy does not support
  that precision.
- New GPS snapshots only. No historical backfill, continuous tracking, manual
  refresh, or recapture.
- All existing GPS capture paths are in scope: shift start/end, pickup leg
  start/arrival, trip start/end, fuel, cancellation, and any other currently
  implemented GPS snapshot path discovered during inspection.
- Each snapshot has a stable ID. Address/status are stored on that snapshot; no
  separate geocoding database, outbox, queue table, or per-feature manager.
- One shared Address Enrichment Manager discovers pending snapshots using
  bounded repository reads, uses bounded concurrency, prevents duplicate
  in-flight work, and updates only the exact source snapshot through a narrow
  repository method.
- Connectivity triggers are event-based: Capacitor Network status events on
  Android; browser online/offline events for PWA. navigator.onLine is a hint,
  not proof of provider reachability. A real geocoding request tests service
  reachability; no separate ping.
- Process pending snapshots on new capture, connectivity becoming available,
  application launch, and foreground return. Native overlay snapshots are
  persisted with the same pending envelope and are discovered by the main
  application lifecycle trigger on launch/foreground; the overlay WebView
  does not start a second geocoding manager. No periodic connectivity polling,
  retry timer, persisted retry timestamp, exponential backoff, or permanent
  background service.
- Failed requests remain pending and do not immediately self-retry. A later
  legitimate trigger may try again. A single failure must not block other
  snapshots.
- Address updates must not change coordinates, accuracy, timestamps, parent
  business values, operation IDs, or workflow state. Check that the exact
  snapshot still exists before applying a late response.
- PWA IndexedDB and Android SQLite remain the only local sources of truth.
  Existing records without address metadata remain readable.
- UI updates automatically from persisted snapshot changes; no navigation,
  refresh, or record reopening is required.

### Capture-path audit and canonical persistence boundary

The audit found two platform acquisition adapters, not two competing captures for one action:

- Normal PWA/Android-WebView actions (shift start/end, pickup start/arrival, trip start/end, cancellation, and fuel) call `captureLocationSnapshot` once from their owning action handler. A successful parent-record commit then requests enrichment.
- Floating-overlay swipe transitions and overlay cancellation use `DriverOverlayService` and Android `LocationManager`. `requestEngineCommand` obtains one native snapshot for a location-requiring command, passes it once to the headless WebView's `OverlayCommand`, and the shared `DriverOperationsEngine` writes it through the overlay repository bridge to the existing SQLite database.
- The native overlay does not call the browser capture helper after obtaining its native fix. The main Activity's pending-action handoff is not the persistence route for these current headless-engine overlay commands. Each surface owns its own invocation; no second coordinate is generated for the same command.
- Both adapters emit the same six-field pending snapshot envelope with a UUID identity. The browser adapter's return type makes ID and pending status mandatory for new captures. The native helper enforces valid coordinate, timestamp, and accuracy fields and is regression-tested against the same wire keys.
- A copied reference keeps the original ID; two separate acquisitions get different IDs even if coordinates match. Native and browser repositories deduplicate only by ID, never by coordinates.
- Both visible-app persistence adapters implement the same narrow enrichment contract. The native overlay and visible Capacitor app share one SQLite database; the main app's one Address Enrichment Manager discovers overlay-created pending snapshots through the native repository on the next approved app lifecycle trigger. The overlay engine does not start another manager.

### Provider credential and privacy boundary

Geoapify documents browser API keys as client-visible and recommends
referrer/origin restrictions; its documented restriction types do not provide a
native Android package/signing-certificate binding. Treat any key included in
PWA or APK assets as a public client key, never as a secret. Use a dedicated
application key, appropriate PWA origin/referrer restrictions, Android
WebView-origin restrictions where supported, conservative project quota/usage
monitoring, and no privileged account credentials. Do not claim client embedding
makes the key secret. Do not add a backend solely by default; reconsider only if
observed abuse, quota risk, or provider policy makes direct client access
unacceptable. Send only coordinates and required request parameters—no driver
identity, shift, trip, fare, cancellation, or fuel details.

The Free-plan attribution requirement must be satisfied in the relevant UI:
display the required Geoapify and OpenStreetMap attribution in an appropriate
persistent location/details surface, without cluttering every Timeline row.
Verify exact current terms before release.

### Work packages — one cohesive implementation delivery

**5A — Full call-site and persistence audit**

- Trace every captureLocationSnapshot call and every serialized
  GeoLocationSnapshot location in shift/trip/cancellation/fuel records.
- Inspect PWA IndexedDB schema/version/normalizers, Android SQLite JSON
  columns/mappers, the Capacitor bridge, overlay location reads, Timeline
  projections, and all location display components.
- Include the native floating overlay direct Android LocationManager capture
  path. Its snapshots must use the same stable-ID and pending-status envelope
  as snapshots captured by the PWA geolocation helper.
- Decide from actual persistence semantics whether the feature can be added to
  existing JSON payloads without schema changes. If a schema migration is
  genuinely required, make it additive and test historical fixtures; do not
  change the database identity.

**5B — Snapshot model and repository operations**

- Add stable snapshot identity and optional address/status metadata while
  preserving legacy record reads.
- Add a bounded pending-snapshot query and a narrow exact-snapshot address
  update to the shared persistence boundary and both adapters.
- Native Android updates must locate the exact serialized snapshot in its owning
  persisted record and alter only address metadata. Preserve unrelated fields
  and atomicity; do not route enrichment through business command/save methods.
- PWA updates must be durable and notify active subscribers without causing
  duplicate business writes.

**5C — Provider adapter and shared manager**

- Define provider-independent request/result/error types.
- Implement Geoapify reverse geocoding in one adapter and normalize its response
  into the frozen two-line representation.
- Validate coordinate ranges before requests; handle no-result, malformed
  response, HTTP/network errors, quota/rate-limit responses, and request timeout/abort.
- Bound batch size and concurrency; deduplicate in-flight snapshot IDs; keep
  failure isolation and no-immediate-retry semantics.
- Isolate provider key/configuration and keep it out of committed source.
  Automated tests use fake providers and never require live network access or a
  real key.

**5D — Connectivity/lifecycle integration**

- Use Capacitor Network listener events for native online/offline changes and
  browser online/offline events for PWA.
- Treat online state only as a trigger hint. Do not issue independent
  reachability pings.
- Trigger pending work on app startup/foreground, connectivity restoration, and
  new snapshot persistence.
- Ensure failed batches do not spin when other UI components inspect pending
  work. No polling or retry scheduler.

**5E — UI integration**

- Reuse one location display formatter/component wherever practical.
- Show coordinates while pending/unresolved; replace with primary/secondary
  address when resolved.
- Show optional full address in location details and the agreed attribution.
- Automatically update active Timeline and other location views when exact
  snapshot metadata changes.
- Preserve fallback coordinates and communicate uncertainty when accuracy is
  poor.

**5F — regression, provider and integration verification**

- Test all existing capture call sites, including the native overlay snapshot
  envelope and missing-accuracy behavior; legacy reads, stable IDs,
  exact-snapshot updates, PWA/Android persistence, provider normalization,
  provider replacement with a fake adapter, invalid coordinates, bounded
  concurrency, in-flight deduplication, late/deleted snapshots, offline triggers,
  failed-request loop prevention, automatic UI updates, and attribution.
- Existing workflow, fuel, cancellation, persistence/idempotency, lifecycle, and
  architecture tests remain mandatory.
- CI must not call Geoapify. Live provider spot-checks are a separate controlled
  validation, not a CI dependency.

### Delivery 5 exit gate

- Every existing GPS snapshot capture point is accounted for and covered.
- No operational workflow waits for or depends on geocoding.
- Provider implementation is isolated and replaceable without domain,
  repository-contract consumer, or UI changes.
- Both PWA and Android persist and display enrichment correctly.
- Offline and failure behavior follows the frozen event-trigger/no-polling
  policy.
- Address changes affect only the intended snapshot metadata.
- Timeline and other location displays update automatically.
- Legacy data and all existing business workflows remain compatible.
- Full PWA and Android CI passes on the exact code-completion commit. PWA CI
  must also pass on the documentation-close commit; the path-aware Android
  workflow may correctly skip a documentation-only commit.
- PR #42 remains open, Draft, and unmerged.
- Physical-phone validation remains separate and is not implied by CI.

### Delivery 5 verified completion record — 2026-12-29

**Status: COMPLETE for the approved software and automated acceptance scope.**

- **Code completion commit:** `03f377f2191006d2e9388b51f4cbc8c8e738fcca`
- **Push PWA CI:** run `52431975266` — completed, success.
- **PR PWA CI:** run `52431982319` — completed, success.
- **Push Android Build:** run `52431975353` — completed, success, including the signed APK and in-place update compatibility gate.
- **PR Android Build:** run `52431982287` — completed, success. The signed-release gate is intentionally skipped on pull-request events; the push run executed it successfully.

**Verified automated evidence:**

- PWA formatting, TypeScript typecheck, lint, production build, and **221 tests across 45 test files** passed. Tests cover the shared manager, provider adapter mapping/errors, PWA IndexedDB discovery/update, Timeline location presentation, and provider-independent attribution.
- Android debug APK and signed release APK builds passed.
- Android instrumentation suite: **33/33 tests passed**, including fresh schema, v8→v14, v12→v14, and v13→v14 upgrade paths, plus address snapshot persistence and exact-ID update behavior.
- Host-controlled Android process-death and reboot checks passed for the existing fare/cancellation draft and active workflow recovery paths, including the BOOT_COMPLETED overlay recovery check.
- The signed in-place update gate passed: it installed the published v16 package, updated to the new signed package without uninstalling or clearing app data, verified package/signature continuity, and verified the operational database upgrade from schema v12 to v14 with existing records/drafts preserved. The signed update produced versionCode 1420 / versionName 1.0.1420.
- PWA and Android address-enrichment tests use fake providers. CI does not call Geoapify or consume its quota.
- The native overlay direct LocationManager snapshot path now creates a unique
  snapshot ID and pending status, so those GPS points are also discoverable by
  the shared enrichment manager. A regression test covers identity, pending
  status, coordinates, timestamp, and a missing accuracy reading.
- The PWA, Android debug, and signed Android release build workflows inject the
  optional VITE_GEOAPIFY_API_KEY Actions secret. If it is not configured,
  enrichment stays disabled and coordinates remain available.

**Outstanding checks (not claimed complete):**

- Physical-phone installation/update and real GPS/address display testing.
- Live Geoapify spot checks around the intended Maharashtra operating area, API-key origin restriction verification, and confirmation of actual account quota/attribution settings. The runtime key is a public client key and must be restricted; it is not a server-side secret.
- If `VITE_GEOAPIFY_API_KEY` is not configured in the build environment, enrichment remains disabled and snapshots safely remain pending.

PR #42 remains open, Draft, and unmerged. No physical-device acceptance is implied by CI.

### Delivery 5 GPS capture-path consistency correction — verified 2026-12-29

**Status: COMPLETE for the approved software and automated acceptance scope.**

- **Code completion commit:** `bcaad5fc61a23aa8b70f61243aac636d645cfef1`.
- **Push PWA CI:** run `52435718990` — success; formatting, typecheck, lint, production build, **222 tests across 45 test files**.
- **PR PWA CI:** run `52435723401` — success.
- **Push Android Build:** run `52435718984` — success; debug APK, **34/34 instrumentation tests**, signed release APK, and in-place update compatibility gate all passed.
- **PR Android Build:** run `52435723404` — success; debug APK and **34/34 instrumentation tests** passed. Signed release gate is correctly skipped on pull-request events.
- The signed update gate verified the package/signature and installed the published v16 APK before updating in place to versionCode **1427** / versionName **1.0.1427**. It preserved the populated operational database, migrated SQLite schema v12→v14, and retained fare/cancellation drafts without uninstalling or clearing app data.
- Added a strict `PendingGeoLocationSnapshot` type so new browser captures cannot omit their stable ID or pending status. Existing `GeoLocationSnapshot` remains backward-compatible for legacy persisted records.
- Hardened the native overlay snapshot creation boundary and asserted that its JSON field set matches the canonical pending snapshot envelope. Missing accuracy remains explicit JSON null.
- Added native SQLite regression coverage proving that repeated references to one snapshot ID are enriched as one capture, while an independent capture with identical coordinates keeps a separate ID and remains pending.
- Full capture-path audit confirmed normal UI and floating overlay are alternative action surfaces: browser capture is used by normal actions; native `LocationManager` capture is used by overlay commands. Each command passes one snapshot into the same application engine and existing platform persistence. The shared enrichment manager discovers both via the existing repository/database paths; no second manager, database, or GPS capture was added.

Physical Android acceptance remains outstanding. Live Geoapify/provider-key checks remain separate and were not exercised by CI. PR #42 remains open, Draft, and unmerged.

### Delivery 5 final GPS identity, ownership and schema-v15 hardening — verified 2026-12-29

**Status: COMPLETE for the approved implementation and automated acceptance scope.**

- **Implementation head before this documentation update:** `df0c6e0e8f885501dddb7e475319e3e133aca20d`.
- **Push PWA CI:** `52441984693` — success; formatting, typecheck, lint,
  production build, **227 tests across 46 test files**.
- **PR PWA CI:** `52441989487` — success.
- **Push Android Build:** `52441984721` — success; debug APK,
  **35/35 instrumentation tests**, signed release APK and in-place update
  compatibility gate all passed.
- **PR Android Build:** `52441989482` — success; debug APK and
  **35/35 instrumentation tests** passed. The signed-release gate is correctly
  skipped on pull-request events.
- The signed update gate verified the APK signature/package and updated the
  published v16 APK (versionCode `16`) in place to versionCode `1463`,
  versionName `1.0.1463`. The populated operational database and
  fare/cancellation drafts were preserved while SQLite migrated v12→v15.
  No uninstall or app-data clearing occurred.
- Both capture adapters use the shared `canonicalizeGeoLocationCapture`
  factory and the same pending snapshot envelope. Native Android transports
  raw coordinates to the shared application boundary; it does not create a
  second snapshot identity.
- Starting a trip transfers pickup-start/arrival snapshots from Shift to Trip
  atomically. Cancelling transfers them from Shift to Cancellation atomically.
  Shift-end location remains owned by Shift and is not duplicated on the
  cancellation. Cancellation pickup snapshots are persisted and enriched on
  both IndexedDB and Android SQLite.
- Android SQLite schema version is 15. The v14→v15 migration adds
  `cancellations.pickup_location_json`. Timeline retains a compatibility
  fallback for legacy pre-transfer records.
- Independent captures with identical coordinates retain independent IDs;
  reverse geocoding only enriches existing snapshots by ID.
- PR #42 remains open, Draft, and unmerged.

Physical-phone acceptance and live Geoapify/provider-key checks remain
outstanding and are not implied by CI. Automated CI uses fake providers only.

### Final audit follow-up — 2026-12-29

The post-implementation audit found that resolved Timeline addresses were not explicitly qualified as approximate when GPS accuracy was poor or unavailable. Timeline now labels every provider-matched address as approximate, preserves the GPS coordinates as the authoritative source, shows the accuracy value when present, and explicitly reports missing accuracy. Regression tests cover poor and unavailable accuracy.

The audit also reconciled the driver workflow, decision register, architecture, reverse-geocoding, and offline/persistence documents with the frozen design: no separate geocoding queue/cache, no historical backfill, no polling, no persisted retry timestamp, no retry scheduler/backoff, and no permanent background geocoding service. Failed snapshots remain pending for later legitimate triggers. Documentation now records Android SQLite schema v15 and the v14→v15 cancellation pickup-location migration.

- Final push PWA CI `52444996383`: success — formatting, typecheck, lint, **229 tests across 46 files**, production build.
- Final PR PWA CI `52445002051`: success — same checks and test count.
- No Android-native source changed in this audit follow-up. Previously recorded schema-v15 Android validation remains applicable; the latest docs-only Android workflow skipped Android jobs by design.
- Live Geoapify requests, runtime key configuration/origin restrictions, and physical-phone GPS/provider behavior remain separate outstanding acceptance checks.

## Backup programme — Delivery 1: Snapshot Foundation & Export

**Status: COMPLETE for the approved provider-independent snapshot scope.** Dropbox, authentication, managed encryption/key recovery, remote retention, scheduling, and restore remain deferred to their separately approved phases.

- **Implementation head:** `b18619c8331c8f6e9e3db6c6f1793f963fc4da5b`.
- **PR #43:** `backup/phase-1-snapshot-foundation`; remains open and unmerged.
- **PWA CI:** run `52474901586` — success on the implementation head. Formatting, typecheck, lint, PWA build, **48 test files / 235 tests** passed.
- **Android Build:** run `52474901569` — success on the implementation head. Debug APK build/upload passed; Android emulator instrumentation reported **37/37 tests** passed. Dedicated fare/cancellation process-death preparation and restore checks and the boot/package-replacement lifecycle recovery check also passed.
- The shared registry requires eight logical datasets: shifts, trips, cancellations, fuel entries, corrections, idempotency operation receipts, recoverable drafts, and pending commands.
- PWA capture reads all six IndexedDB operational stores in one read-only transaction. It captures fare/cancellation drafts and the pending fuel write from localStorage, then rejects the snapshot if that recovery state changed during capture.
- Android capture reads the same six logical datasets in one SQLite transaction. SQLite performs the read, so committed WAL state is included; the implementation never copies only the main database file. The native AtomicFile fare/cancellation drafts and legacy draft preferences are captured under a shared draft lock while the SQLite snapshot is taken.
- Native and browser draft records use the same stable key/value envelope. PWA and Android operation receipts use the same `operationId`, `payloadSha256`, and `committedAt` record shape.
- Both adapters return the same eight-dataset inventory to the central versioned package engine. The manifest includes snapshot identity, creation time, platform, dataset schema versions, record counts, and per-dataset SHA-256 checksums. Missing, invalid, or unregistered datasets fail closed.
- Backup capture does not mutate operational records or block ordinary driver writes. An inconsistent capture is rejected rather than exported.
- **Not part of Delivery 1:** restore, pre-restore safety copy, atomic replacement/rollback, Android ↔ PWA restore proof, Dropbox, OAuth, backend hosting, managed encryption/key recovery, retention, or scheduling. These remain explicit later work.
- This delivery's automated Android evidence is emulator CI, not physical-device acceptance. No phone-loss/cloud-recovery claim is made.

## Backup programme — Delivery 2: Restore & Cross-Platform Recovery — COMPLETE

**Implementation head:** `666d0e5b0ba65b72d645505d161581f834438250`.

- PR #43 remains open and unmerged.
- Final PWA CI `52482350633`: success — formatting, typecheck, lint, production build, **49 test files / 243 tests**.
- Final Android Build `52482350619`: success — debug APK build and **40/40 Android instrumentation tests** on the emulator.
- The restore engine validates the complete package before mutation: format/version, source platform, snapshot identity/time, exact registered dataset inventory, schema versions, record counts, and every SHA-256 checksum.
- A pre-restore safety snapshot is captured through the active platform adapter. The restore engine applies the incoming package, reads it back, and verifies every dataset independent of platform query ordering. Failed replacement or verification triggers reapplication of the safety snapshot; a failed rollback is surfaced as an explicit fatal `BackupRestoreError`.
- PWA replacement uses one IndexedDB read-write transaction across all six operational stores. Fare/cancellation drafts and pending fuel work in localStorage are restored with compensating rollback. Hash-only operation receipts remain idempotency-compatible after Android-to-PWA restore.
- Android replacement uses one SQLite transaction across all six operational tables. Native AtomicFile fare/cancellation drafts are replaced under the shared draft lock and have a compensating rollback; WebView drafts and pending fuel work are restored by the native TypeScript adapter.
- Cross-platform tests cover PWA-origin package restoration through the common restore engine, PWA adapter replacement, Android native restore, record-order differences, checksum corruption, missing datasets, duplicate manifest entries, unsupported package versions, replacement failure, rollback failure, and SQLite transaction rollback.
- Restore is provider-independent. Dropbox, OAuth, remote hosting, managed encryption/key recovery, retention, and scheduling remain deferred.

**Explicit acceptance limits:** the safety snapshot is held in memory for the restore operation. SQLite/IndexedDB operational replacement is transactional, while localStorage/AtomicFile side stores use compensating rollback on reported failures. Restore-specific process-death/reboot consistency across these separate storage systems has not been proven, and physical-phone restore acceptance remains outstanding. No cloud-backup or device-loss recovery claim is made.

## Backup Delivery 4B — Dropbox storage adapter (implementation record)

**Status: COMPLETE for the approved Worker/storage-adapter implementation scope.** This is a backup programme stage on PR #43 and does not change the separate PR #42 driver-acceptance scope.

- Added the Worker-side Dropbox App Folder adapter without adding KV, D1, another service, a backup catalogue, or Dropbox dependencies to the provider-independent snapshot engine.
- Refresh tokens are decrypted only inside the Worker. Short-lived access tokens are obtained with Dropbox's refresh-token grant and are not persisted. If Dropbox returns a rotated refresh token, it is re-encrypted using the dedicated token-encryption key and atomically updated in the singleton Durable Object.
- Upload validates the format/version, exact eight-dataset inventory, schema version 1, record object shape, counts, and canonical SHA-256 checksums before encrypting the package with the active versioned AES-256-GCM key.
- Snapshot IDs map to deterministic App Folder object paths. Ambiguous upload retries and duplicate IDs are accepted only after remote read-back, authenticated decryption, and exact plaintext digest comparison.
- Authorized listing and download endpoints are implemented. Download validates the authenticated context and revalidates the complete package before returning it. Retention is capped at 30 and is applied only after the newly uploaded object has passed read-back verification and is the newest object.
- Bounded retry covers network failures and Dropbox 429/5xx responses. Revoked refresh credentials fail closed and request reconnection. Upload request size is bounded.
- Tests cover token refresh/revocation, upload/read-back/list/download, duplicate-ID idempotency, corrupted objects, invalid checksums, token ownership/update, authenticated-route protection, and 30-object retention.
- Live Dropbox OAuth, production deployment, and external secret provisioning remain unverified. App settings/scheduling (4C) and replacement-device restore orchestration (4D) were implemented in later delivery checkpoints below.
- **Code implementation SHA:** `fc9738cd6712fb7e4be09b7ff319e66a856693f2`.
- **PWA CI:** run `52637866863` — success on the exact code SHA; formatting, app/Worker typecheck, Wrangler 4.177.0 dry-run bundle validation, lint, **53 test files / 266 tests**, and production build.
- **Android workflow:** run `52637861367` — success on the exact code SHA. Android-specific build/migration jobs were correctly skipped because changes were Worker/docs-only.
- Live Dropbox OAuth, Cloudflare deployment, and production secrets remain unverified and are not claimed complete. Delivery 4C app integration and Delivery 4D restore orchestration are recorded in the later implementation checkpoints.
- PR #43 remains open and unmerged.

## Security and data-integrity audit hardening — 2026-12-30

**Status: MERGED into `main` and deployed for the production Worker and Pages app.**

- **PR #52:** merged by squash; merge commit
  `3a6622436a74fac3146d7bc89c0fed9609a47ebc`.
- **Latest documentation/source-map protection commit:**
  `782eb9663cc843e216c06af9d6bfac0e054bc6c2`.
- **PWA/Worker CI:** run `52787279601` — success; formatting, app/Worker
  typecheck, Wrangler dry-run, lint, unit tests, production PWA build, and the
  post-deployment source-map exposure check passed.
- **Pages deployment:** commit `782eb96` deployed successfully.
- **Historical source-map finding:** the prior production JS and CSS map URLs
  initially returned HTTP 200. Production Vite source maps are now disabled,
  and a targeted Pages Function returns HTTP 404 for `/assets/*.map`.
  Post-deployment CI confirmed both previously exposed URLs return HTTP 404.
- **Worker deployment:** Cloudflare Workers Builds deployed
  `sam-travels-backup` successfully. Production version:
  `9eaa4a7d-c519-46e8-8e72-267001b1d328`. Wrangler dry-run confirmed
  `OAUTH_RATE_LIMITER` (8/60s) and `API_RATE_LIMITER` (90/60s) bindings.
- Android/Google Auto Backup and device-transfer backup are disabled with
  explicit legacy and Android 12+ exclusion rules. App-managed Dropbox backup
  remains independent and enabled.
- New browser operation receipts store payload hashes, not original payloads.
  Legacy payload-bearing receipts remain readable. Receipt hashes are retained
  indefinitely until a maximum pending-command replay horizon can be enforced.
- Reset intent is recorded before local mutation so an interrupted reset
  cannot trigger scheduled upload of a partial/empty state. Local reset and
  Dropbox deletion remain non-atomic; retry and verification remain required
  after partial failure.
- **Physical Android acceptance** remains a separate actual-phone task.
  The merge's debug APK build passed, but emulator migration testing was
  cancelled in that run; no physical-phone acceptance is claimed.
- **Deferred by decision:** application-level local database encryption and
  backup package schema migration.
