# Delivery roadmap

Status: active delivery plan for the first-release, single-driver / single-vehicle product.
Authority: [Decision register](./DECISION_REGISTER.md) records durable product and architecture decisions; [Driver workflow](./DRIVER_WORKFLOW.md) is the detailed workflow contract.
Updated: 2026-12-29.

Implementation is delivered in dependency-ordered, testable vertical slices. A checkbox means the implementation exists in the current reviewed branch; it does not mean physical-device acceptance, security acceptance, or release readiness unless explicitly stated.

## Current delivery checkpoint — frozen execution plan

Branch: `feature/driver-acceptance-final`

Baseline application/documentation commit reviewed for this plan: `46c5374ca3aae1d1de6bd9bffaa567ea78c6caf5`.

Pull request: [#42 — Revise driver workflow and resolve Android/PWA acceptance blockers](https://github.com/amtalwalkar-sudo/sam-travels-driver/pull/42) — open, draft, and unmerged at the time this checkpoint was recorded.

The authoritative implementation sequence, detailed work packages, acceptance gates, scope exclusions, and stop rules are frozen in [Implementation Execution Plan](./IMPLEMENTATION_EXECUTION_PLAN.md). The assistant must also follow the mandatory [Pre-change Guardrail Contract](./ASSISTANT_CHANGE_GUARDRAILS.md) before every repository modification. The execution plan defines what is authorized; the guardrail contract defines the required preflight, scope control, verification, and reporting procedure. Follow these documents rather than creating additional parallel roadmaps.

**Execution order:** (1) persistence and recovery foundation; (2) architecture uncoupling protected by those tests; (3) end-to-end fuel/GPS/overlay reliability and release integrity; (4) approved software-only architecture boundary hardening; then (5) separate physical Android acceptance.

**Extraction rule:** During Delivery 1, extract code only when the extraction directly enables a demonstrated persistence/recovery fix or makes that exact behavior testable. Do not refactor unrelated code.

**Verification rule:** CI status must be checked against the exact delivery commit. A workflow is green only when completed with conclusion success. CI, lifecycle/process-death proof, and physical-device acceptance are separate outcomes.

## Delivery 1 checkpoint — COMPLETE (2026-12-28)

- **Verified code commit:** `c268b8ebe5faa7803f3028f72f5372a5123d955b`
- **Push CI:** `52213948392` — success.
- **Push Android Build:** `52213948390` — success, including the signed release/update compatibility job.
- **PR CI:** `52213950442` — success.
- **PR Android Build:** `52213950438` — success.

Delivery 1 exit evidence is complete: transaction rollback and idempotency tests; real historical v8→v13 and v12→v13 SQLite upgrades and v8 rollback; the 22-test Android instrumentation suite; host-controlled fare and cancellation draft recovery across actual app-process termination and fresh-process restoration; active passenger-trip state recovery after process death; and emulator reboot / `BOOT_COMPLETED` overlay restoration. The detailed test names, process IDs, run evidence, and limits are recorded in the [Implementation Execution Plan](./IMPLEMENTATION_EXECUTION_PLAN.md), [Offline and Persistence](./OFFLINE_AND_PERSISTENCE.md), and [Android Overlay](./ANDROID_OVERLAY.md) documents.

No production application behavior or schema was changed for this delivery. Physical Android phone acceptance remains a separate outstanding stage; emulator evidence is not physical-device acceptance. The signed emulator gate accepted an in-place package update from published v16, but did not prove physical-device update or preservation of a populated operational database.

**Delivery 2 status:** complete on code commit `e3a78cd8446f038f97df989e888c413abaf63f80`. **Delivery 3 status:** complete for the software/automated release-integrity scope on code commit `55721b8b73dc2ae2c7eb8ac79d1ac0c30644e102`. Exact-SHA PWA/Android CI and signed v16 in-place update compatibility passed. Physical Android phone acceptance remains outstanding and is the current authorized proof stage.

The older checkpoint below has been replaced because its commit and workflow references were stale. Phase checkboxes remain historical roadmap tracking, not proof that the new reliability acceptance gates have passed.

## Delivery 2 checkpoint — COMPLETE (2026-12-28)

- **Verified code commit:** `e3a78cd8446f038f97df989e888c413abaf63f80`
- **Push CI:** `52221396100` — success.
- **Push Android Build:** `52221396117` — success, including signed APK identity/metadata and emulator in-place update from published v16 to version 936.
- **PR CI:** `52221401039` — success.
- **PR Android Build:** `52221401089` — success.
- **Android instrumentation:** 24/24 passed; host-controlled fare/cancellation process-death recovery, active-state recovery, and emulator reboot/`BOOT_COMPLETED` restoration passed.
- **Boundaries extracted:** SQLite operation-receipt helper, overlay draft store (with ref-backed latest-value merging for rapid field edits), pure overlay gesture policy, and controlled fuel form presentation.
- **Persistence bridges:** both TypeScript adapters retain the same `DriverStateRepository` application contract. Capacitor and overlay WebView transports remain separate because their mechanics differ; no speculative common adapter was added.
- **Behavior preserved:** no business rule, command contract, schema, database identity, transaction boundary, user-visible form, workflow transition, or gesture threshold change.
- **Physical Android phone acceptance remains outstanding.** Emulator lifecycle evidence and package-manager update acceptance do not prove physical-device behavior or preservation of a populated operational database.

The detailed work-package decisions, test evidence, process IDs, signed-update limits, and deferred boundaries are recorded in the [Implementation Execution Plan](./IMPLEMENTATION_EXECUTION_PLAN.md), [Architecture](./ARCHITECTURE.md), [Android Overlay](./ANDROID_OVERLAY.md), and [Offline and Persistence](./OFFLINE_AND_PERSISTENCE.md).

**Current authorized stage:** Delivery 4 — Architecture boundary hardening (approved 2026-12-29; software-only). Physical Android acceptance remains the separate next proof stage and is not part of Delivery 4.

## Delivery 3 checkpoint — COMPLETE (2026-12-28)

- **Verified code commit:** `55721b8b73dc2ae2c7eb8ac79d1ac0c30644e102`
- **Push CI:** `52354226383` — success; 192 tests / 39 files plus formatting, typecheck, lint, and production build.
- **PR CI:** `52354238407` — success.
- **Push Android Build:** `52354226397` — success, including debug APK, 30/30 instrumentation tests, process-death/reboot recovery, and signed update gate.
- **PR Android Build:** `52354238425` — success; signed gate skipped as expected for PR events.
- **Signed APK/update job:** `161931883546` — success. Release artifact `18075845946`, versionCode `1154`, versionName `1.0.1154`.
- Fare and cancellation drafts survived real app-process death and were restored/submitted once. Sticky-service and emulator reboot/`BOOT_COMPLETED` recovery passed.
- Signed update from published v16 preserved the populated operational database, upgraded SQLite v12→v13, preserved active workflow, and migrated legacy fare/cancellation drafts into AtomicFile JSON.
- Fuel retry identity/recovery, GPS best-effort behavior, End Shift from both pickup states, and synchronization fallback decisions are implemented and covered by the passing PWA/Android suites.
- **Physical Android phone acceptance remains outstanding.** Actual gesture feel, overlay-over-other-app behavior, GPS hardware/provider/permission behavior, physical keyboard handoff, and physical update/data preservation must still be tested on the phone. Do not label the app release-ready or merge solely on emulator CI.

## Delivery 4 checkpoint — COMPLETE for software scope (2026-12-29)

- **Code completion commit:** `bdc659991e7a8fe4295e53e9fe4f2bf1c96f1fa9` on `feature/driver-acceptance-final`.
- **Push PWA CI:** `52390502522` — success.
- **PR PWA CI:** `52390509994` — success.
- **Push Android Build:** `52390502468` — success, including debug APK build/upload, emulator migration/lifecycle tests, and signed APK/update compatibility gate (job `162056393242`).
- **PR Android Build:** `52390510025` — success, including debug APK build/upload and emulator migration/lifecycle tests; signed-release job skipped as designed for PR events.
- Fare/cancellation hooks now receive a narrow overlay-restoration callback from the Drive coordinator; overlay restoration remains best-effort after durable commit.
- ESLint and the TypeScript architecture regression suite enforce inward dependency direction, shell isolation, feature isolation, relative/aliased import resolution, and actual production dependency checks, with allowed/prohibited controls.
- The shared `DriverStateRepository` and single `driverOperations` engine instance were traced through active feature paths. No concrete defect justified splitting or narrowing them; they remain unchanged.
- No business workflow, command/idempotency semantics, transaction boundary, database schema/identity, or user-facing form behavior was intentionally changed.
- Android workflow path detection is complete at `f1f2074d35a07f97a4f5c57674b44cbaa76865c6`; documentation-only push/PR verification at `d1ba988f4023b7bff3904333b6fa9821aa63cd3b` confirmed the Android workflow check remains green while APK/emulator/signed jobs are skipped.
- **Physical Android phone acceptance remains outstanding and is the next separate proof stage.** Actual overlay-over-other-app behavior, gestures/docking, GPS hardware/provider behavior, physical keyboard/IME, process-death/reboot recovery, and physical in-place update/data preservation must be tested on the phone. Do not label the app release-ready or merge solely on emulator CI.
- **PR #42** remains open, Draft, and unmerged.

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
- [x] Go Offline / End Shift is available from Idle, Going to Pickup, and At Pickup. Either pickup state requires explicit confirmation and a durable zero-fee driver cancellation before shift completion; At Pickup preserves arrival time/location. Passenger Trip and Fare Pending remain blocked.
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

- [ ] Distinguish first launch, normal launch, and in-place app update; reinstall/cloud restoration belongs to the deferred cloud-backup phase.
- [ ] Validate essential app prerequisites at startup; keep nonessential permissions optional and non-blocking.
- [ ] Verify offline operation for shift, trip, fare, cancellation, fuel, timeline, and drafts.
- [ ] Verify transaction recovery, uncertain-commit handling, storage-full/write-failure behavior, and database integrity.
- [ ] Verify app process death, device restart, in-place update, timer restoration, and active-work recovery from the existing SQLite database.
- [ ] Provide useful diagnostics without exposing secrets or sensitive data.

## Phase 6 — Cloud backup and disaster recovery (Deliveries 4A–4D implemented; 4E acceptance pending)

The product and architecture direction is frozen. The authoritative specification, repository authentication audit, staged delivery plan, security controls, and acceptance gates are in [CLOUD_BACKUP_DELIVERY_4.md](./CLOUD_BACKUP_DELIVERY_4.md).

- [x] Freeze one Cloudflare Worker, one company-controlled Dropbox App Folder, Dropbox OAuth as the sole backup sign-in/owner identity, centrally recoverable versioned encryption, daily full snapshots, verified upload, simple status/history, and explicit safe restore.
- [x] Confirm no existing app login, OPAQUE/PIN/ARK implementation, or Worker service exists in the audited PR #43 tree. Do not create a separate app-account system solely for backup.
- [x] 4A — Worker/security foundation implemented and CI-validated: OAuth/PKCE, atomic owner binding, encrypted refresh-token persistence, key-versioned AES-GCM primitives, API contracts, runbook, security tests, and Wrangler dry-run. Production deployment/secrets and live Dropbox OAuth remain pending external provisioning.
- [x] 4B — Dropbox App Folder storage adapter implemented and CI-validated: server-side refresh-token exchange, encrypted snapshot upload/read-back verification, listing/download, idempotent retry, and safe 30-object retention. Production provisioning/live Dropbox access remains external.
- [x] 4C — Integrate settings/connect/status UI and platform-appropriate automatic daily backup triggers without affecting offline operations.
- [x] 4D — Implement explicit replacement-device restore through the existing validated restore engine.
- [ ] 4E — Complete security/key-continuity drills, failure testing, physical Android acceptance, documentation, and exact-head CI.
- [ ] Keep cloud backup optional for normal operations; shift, trip, fare, cancellation, fuel, timeline, and drafts must continue to work offline.
- [ ] Do not implement local SAF recovery folders, a local recovery vault, or a preservation outbox.

Clear Data/reinstall recovery remains unavailable until Delivery 4 passes its end-to-end acceptance gates. Until then, clearing app data or uninstalling can permanently remove app-private data.

### Backup Delivery 4B — Dropbox storage adapter — verified completion record

- The Worker storage adapter now refreshes Dropbox access tokens from the encrypted Durable Object refresh token; access tokens are ephemeral. Rotated refresh tokens are re-encrypted with the dedicated token key before persistence.
- Snapshot uploads validate the shared package format, all eight dataset IDs, schema version 1, record counts, and canonical SHA-256 digests before the Worker encrypts the package with the active AES-GCM key.
- Dropbox App Folder objects use deterministic snapshot-ID paths. Duplicate/ambiguous uploads are idempotent only after existing-object read-back, authenticated decryption, and exact plaintext digest comparison.
- Upload success requires read-back verification. Authorized listing and download routes return metadata or a fully decrypted/revalidated package. Retention keeps 30 objects and runs only after the newly uploaded object has verified as the newest object.
- Bounded retries cover network, 429, and 5xx failures. Revoked refresh credentials fail closed and request reconnection.
- Automated tests cover token refresh/revocation, encrypted upload/read-back/list/download, duplicate IDs, corrupt remote objects, checksum rejection, Durable Object token ownership/update, and the 30-object retention boundary.
- Production Dropbox OAuth and live storage were initially unverified at the 4B checkpoint. Later sections document 4C app integration and 4D restore orchestration as implemented; live service and physical-device acceptance remain separate proof requirements.
- Code implementation SHA: `fc9738cd6712fb7e4be09b7ff319e66a856693f2`.
- PWA CI run `52637866863`: SUCCESS on that exact SHA — formatting, app/Worker typecheck, Wrangler 4.177.0 dry-run bundle validation, lint, **53 test files / 266 tests**, and PWA production build.
- Android workflow run `52637861367`: SUCCESS on that exact SHA. Android migration, APK, and signed-update jobs were correctly skipped because this delivery changed Worker/docs only.
- The final documentation-close commit and its exact-head CI result are recorded by the branch's final PR check; PR #43 remains open and unmerged.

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
- [x] Optional GPS snapshots at all current meaningful workflow transitions with event-driven reverse geocoded address enrichment; no continuous tracking or historical backfill.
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

## Mandatory stage-close documentation gate

At the completion of every defined delivery/stage, and **before starting the next one**:

1. Update [Implementation Execution Plan](./IMPLEMENTATION_EXECUTION_PLAN.md) with the stage's verified completion status, evidence, deferred work, and approved deviations.
2. Update this roadmap's checkpoint and completion markers to match the actual branch state.
3. Update relevant supporting documentation affected by the work (such as architecture, persistence, test, lifecycle, or release docs). Do not edit unrelated docs or create redundant documentation.
4. Record the exact completion commit SHA, tests actually run, GitHub Actions run IDs/conclusions, and remaining process-death, reboot, or physical-device proof. Keep these evidence types separate.
5. Review and commit the documentation updates, then verify required CI for the resulting documentation commit before proceeding.
6. If the stage is partial, mark it partial and keep the next stage blocked.

This is a mandatory stage-boundary gate, not a documentation commit after every small task within an active stage. Passing code tests alone does not close a stage; its documentation must also be accurate, committed, and verified before the next stage begins.

### Delivery 5 verified completion — 2026-12-29

- Code completion SHA: `03f377f2191006d2e9388b51f4cbc8c8e738fcca`.
- Push PWA CI `52431975266` and PR PWA CI `52431982319`: success.
- Push Android Build `52431975353` and PR Android Build `52431982287`: success. Push run includes the signed APK and in-place update compatibility gate.
- PWA: formatting, typecheck, lint, production build, 221 tests across 45 test files.
- Android: 33/33 instrumentation tests; SQLite v8→v14, v12→v14, v13→v14 migration coverage; process-death/reboot/BOOT_COMPLETED recovery; signed v16 in-place update to versionCode 1420 / versionName 1.0.1420 with schema v12→v14 preservation.
- Live Geoapify requests were deliberately excluded from CI. Live Maharashtra address-quality and API-key-origin checks remain outstanding until the runtime key is configured.
- Native floating-overlay GPS snapshots now receive the same unique ID and pending status as PWA-captured snapshots; the main app discovers them on launch/foreground without a second geocoding manager.
- Physical-phone acceptance remains a separate outstanding stage. PR #42 remains open, Draft, and unmerged.

### Delivery 5 GPS capture-path consistency correction — 2026-12-29

- Code completion SHA: `bcaad5fc61a23aa8b70f61243aac636d645cfef1`.
- Push PWA CI `52435718990` and PR PWA CI `52435723401`: success; 222 tests across 45 files on push.
- Push Android Build `52435718984` and PR Android Build `52435723404`: success. Both debug APK builds and both 34/34 instrumentation suites passed; push also passed the signed APK/update compatibility gate.
- The signed in-place update from published v16 to versionCode 1427 / versionName 1.0.1427 preserved the populated operational database and fare/cancellation drafts, and migrated SQLite schema v12→v14 without uninstall or data clearing.
- Both capture adapters now have an explicit, tested canonical pending-snapshot contract with one UUID identity per actual capture. The normal app and native overlay are alternative acquisition routes for their respective action surfaces; no action gets a second browser/native coordinate.
- Native overlay snapshots persist in the same SQLite database and are discoverable by the main application's one enrichment manager. Independent captures with identical coordinates remain separate; repeated references to one ID are enriched together.
- Physical-phone acceptance and live Geoapify/provider-key checks remain outstanding. PR #42 remains open, Draft, and unmerged.

### Delivery 5 final GPS identity, ownership and schema-v15 hardening — 2026-12-29

**Status: COMPLETE for approved software and automated acceptance scope.**

- Final implementation branch head before this documentation update:
  `df0c6e0e8f885501dddb7e475319e3e133aca20d`.
- Push PWA CI `52441984693` and PR PWA CI `52441989487`: success. Formatting,
  typecheck, lint, production build, **227 tests across 46 test files**.
- Push Android Build `52441984721` and PR Android Build `52441989482`: success.
  Both debug APK builds and both **35/35 instrumentation suites** passed.
- The push signed-release gate built and verified the signed APK, then verified
  an in-place update from the published v16 APK (versionCode `16`) to
  versionCode `1463`, versionName `1.0.1463`. It preserved the populated
  operational database and fare/cancellation drafts while migrating SQLite
  schema v12→v15. No uninstall or data clear was used.
- Both PWA and native-overlay capture adapters now use one canonical snapshot
  factory and the same pending snapshot envelope. Android transports a raw fix
  to that boundary rather than creating a competing snapshot identity.
- Pickup-start and pickup-arrival snapshots transfer atomically from Shift to
  Trip or Cancellation. Shift-end location remains on Shift and is not copied
  into the cancellation. Cancellation pickup snapshots are discoverable and
  enrichable through the same repository/database enrichment path on IndexedDB
  and Android SQLite.
- Independent captures with identical coordinates remain distinct. Address
  enrichment updates existing captures by ID and does not generate coordinates.
- Android SQLite v15 adds `cancellations.pickup_location_json`; the v14→v15
  migration is additive. Timeline preserves a fallback for legacy records
  created before ownership transfer.
- PR #42 remains open, Draft, and unmerged.

Physical-phone acceptance and live Geoapify address-quality/origin checks remain
separate outstanding work. CI uses fake providers and does not call Geoapify.

### GPS/geocoding final audit correction — 2026-12-29

- Audited the implementation against the frozen Delivery 5 decisions and corrected Timeline so every provider-matched address is explicitly labelled approximate; GPS accuracy is displayed when available and its absence is called out. Coordinates remain authoritative.
- Added regression coverage for poor and unavailable GPS accuracy.
- Reconciled the driver workflow, decision register, architecture, reverse-geocoding, and offline/persistence documents with the approved no-queue/no-cache/no-polling/no-retry-scheduler design and current SQLite schema v15 ownership migration.
- Final push PWA CI `52444996383` and PR PWA CI `52445002051`: success; formatting, typecheck, lint, **229 tests across 46 files**, and production build.
- Android-native code was not changed by this audit correction. The prior schema-v15 Android validation remains the recorded evidence; the latest documentation-only Android workflow correctly skipped APK/emulator jobs.
- Live Geoapify key availability/origin restrictions and physical-phone GPS/provider accuracy remain unverified and are not claimed complete.

## Backup Delivery 1 — Snapshot Foundation & Export — COMPLETE

- Implementation head: `b18619c8331c8f6e9e3db6c6f1793f963fc4da5b`; PR #43 remains open and unmerged.
- PWA CI `52474901586`: success — formatting, typecheck, lint, **235 tests across 48 files**, and PWA build.
- Android Build `52474901569`: success — debug APK build/upload, **37/37 Android instrumentation tests**, fare/cancellation process-death draft checks, and boot/package-replacement lifecycle recovery check.
- Both platforms now capture the shared eight-dataset logical inventory through their own persistence adapters. IndexedDB uses one read-only transaction; Android uses one SQLite transaction and a coordinated AtomicFile draft boundary that includes committed WAL state through SQLite.
- Drafts and pending fuel work are included. Operation receipts and recoverable drafts are normalized to shared cross-platform record shapes. Versioned package manifests and fail-closed dataset validation/checksums are provided by the central engine.
- Delivery 2 (restore and cross-platform recovery) is now complete; Dropbox, OAuth, managed encryption/key recovery, retention, and scheduling remain deferred.
- Emulator CI is not physical-phone acceptance and does not establish remote backup or device-loss recovery.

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

### Delivery 4C — App integration and scheduling

- Added the Backup destination to the app navigation with Dropbox connect/disconnect, connection status, last verified backup, manual backup, remote history, and daily backup behavior.
- OAuth uses the fixed PWA and Android return routes from the Worker. One-time tickets are exchanged for sessions; Android stores the session using an Android Keystore AES-GCM key, while PWA stores it in IndexedDB encrypted with a non-extractable WebCrypto key. Session tokens are not placed in localStorage or URLs.
- Snapshot creation uses the provider-independent BackupEngine. Last-success metadata advances only after the Worker reports verified upload.
- PWA backup is opportunistic on launch, foreground resume, and connectivity restoration. Android uses WorkManager to mark a daily connected-work backup due; actual capture/upload runs on the next app resume so WebView drafts and pending work are included. Neither platform promises exact wall-clock execution while the app/browser is suspended.
- Android OAuth custom-scheme callback is routed to the app and consumed once by the native vault plugin.

### Delivery 4D — Explicit replacement-device restore

- Remote history is listed from Dropbox. Selecting an item downloads it and validates the complete package against the registered eight-dataset schema before the confirmation prompt.
- Confirmation names the backup timestamp/platform and warns that current local data will be replaced. Cancel performs no mutation.
- Confirmed restore uses the existing BackupRestoreEngine and platform adapter: capture safety snapshot, durable journal, apply, read-back verification, commit, or rollback/fail-closed recovery. No merge or automatic restore is introduced.
- CI is the software verification gate; live Dropbox/Cloudflare provisioning, physical replacement-device acceptance, and key-escrow drills remain external acceptance work.
