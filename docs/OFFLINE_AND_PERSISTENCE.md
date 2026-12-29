# Offline operation and local persistence

## Non-negotiable operating rule

The app is offline-first: the complete core driver workflow must work without an internet connection. Internet access is never required to start or end a shift, manage trips, submit fares or cancellations, record fuel or odometer readings, view history, save drafts, correct records, or recover an interrupted workflow.

The local database on the device is the primary source of truth. A business operation is successful only after its local transaction has committed. The interface must not display a successful submission before it receives a durable write receipt.

## Platform storage

- In a normal browser/PWA, the local persistence adapter uses IndexedDB.
- In the Capacitor Android application, Android SQLite is the authoritative database. The WebView application reaches it through a narrow native bridge.
- The native floating overlay must use that same Android persistence coordinator and database. It must not create a second database or maintain competing trip/shift records.
- Both adapters implement the same application-facing contracts and preserve the same domain invariants. Storage implementations may differ; business behavior must not.

## Safe writes

- Every submitted business command carries a stable operation ID.
- The database commits the business record and the operation ID atomically.
- Repeating an operation ID returns the prior committed result instead of creating a duplicate.
- A failed or uncertain write is reported as a failure/unknown outcome, never as a successful submission.
- Storage failures, quota exhaustion, incompatible schemas, and corrupt records must be visible and diagnosable.
- Drafts are saved locally as the driver edits; navigation, app closure, process death, and loss of internet must not silently discard them.
- Native overlay fare/cancellation drafts use app-private AtomicFile JSON files. On first read after upgrading from v16, the matching legacy SharedPreferences namespace is imported into its AtomicFile JSON file; that namespace is cleared only after the new file write succeeds. Fare and cancellation namespaces migrate independently.

## Delivery 2 operation-receipt boundary

Android operation-receipt lookup, payload digesting, receipt creation, and insertion are implemented by `DriverOperationReceipts`. The database facade passes its already-open transaction connection into this helper. The helper does not open a database or start/commit a transaction. The business record and receipt therefore remain within the same SQLite transaction and database identity; operation-ID replay and payload-mismatch behavior remain unchanged.

The native Capacitor and overlay WebView repository adapters continue to satisfy the same application-facing `DriverStateRepository` contract. Their transport mechanics remain separate (typed asynchronous plugin calls versus WebView JavaScript-interface JSON calls); they still converge on the same Android SQLite coordinator.

## Pending fuel command recovery

Fuel remains an ordinary local business record in the authoritative repository/SQLite database. The PWA stores only a temporary pending-command envelope in `localStorage` before the fuel write is dispatched. The envelope contains the exact fuel payload, event/record timestamps, GPS snapshot, entry ID, and operation ID; it is not a second business database.

- If a fuel bridge call returns an uncertain result, the form locks its values and offers a retry of the same command.
- If the WebView/app process is recreated before the result is confirmed, the form restores the pending command and replays the same operation ID and payload.
- SQLite operation receipts make a replay return the prior committed result instead of inserting a second fuel record.
- Clear the pending envelope only after a confirmed commit or a validation result that proves no write was made. If clearing storage fails after a confirmed commit, a later replay remains safe because the operation ID is unchanged.
- GPS capture is performed once per pending command. A null/unavailable snapshot is retained as null and never blocks the local fuel save.
- If the retry envelope is malformed or unreadable, fail closed: block new fuel writes rather than discard an operation identity that may correspond to an already-committed record.

The pending envelope is recovery metadata only; SQLite remains the sole operational source of truth.

## PWA and native-overlay state reconciliation

The PWA and native overlay use separate WebViews while reading and writing the same committed SQLite state. A native post-commit event channel is not currently required for correctness and would add another cross-surface delivery lifecycle to recover.

`src/features/drive/useDriveWorkspace.ts` therefore retains a bounded one-second poll only while the PWA is visible and an active shift exists. It also reconciles immediately on startup, focus, and visibility restoration. Each refresh reads through the shared Driver Operations Engine; generation checks prevent an older async restore from overwriting a newer result. The active-shift guard avoids repeatedly restoring the setup screen and overwriting a driver's edited next-shift starting odometer. This is UI-state reconciliation, not GPS polling or continuous location tracking.

Keep this polling strategy until a post-commit notification path can be proven across backgrounding, WebView recreation, service restart, event loss, and stale/out-of-order delivery. Do not remove it merely to reduce an interval.

## Secondary work

Geocoding and future integrations are secondary. Their failure must never roll back, block, or invalidate a locally committed driver operation. There is no live cloud database and no cloud dependency for daily driver work.

## Automatic recovery and deferred disaster recovery

For Android, the local SQLite database is the sole authoritative operational store. After process death, app crash, phone reboot, or an in-place app update, the app must reopen that database and automatically resume the latest committed shift/trip state, timers, odometer context, drafts, and history. Correctness must not depend on the Android process remaining alive.

Clear Data and uninstall/reinstall recovery are explicitly out of scope for the current build. Do not add an app-independent SAF folder, local recovery vault, preservation outbox, second database, recovery PIN/passphrase, or manual restore workflow. These would add complexity without solving the later cross-device/disaster-recovery need.

Cloud backup and restoration will be designed as a later phase. Until then, clearing app data or uninstalling can permanently remove the app's private local database. Do not ask the driver to clear data or uninstall as a test step.

## Workflow protection boundary

Persistence and recovery are supporting infrastructure. They must never redefine, reorder, or independently interpret the accepted driver workflow.

- The Driver Operations Engine remains the sole authority for state transitions, validation, timers, and business rules. PWA and overlay are presentation surfaces over that same engine; neither may implement its own transition rules.
- Persistence adapters accept already validated engine commands and durably commit their effects. They do not decide which driver action is available or which state should follow a submission.
- Recovery is passive during normal operation. It runs during startup/recreation, restores only the latest committed state, and must not overwrite newer live state or replay a committed action.
- A persistence failure must leave the current workflow active and preserve the driver's entered form/draft values. A fare or cancellation form closes and the workflow advances only after its transaction is confirmed committed.
- A timestamp's textual offset is representation, not identity. Comparisons use parsed instants, never raw-string equality between equivalent timestamps such as an IST offset and its UTC-normalized form.
- Do not change fare/cancellation fields, form layout, focus behavior, overlay interaction, or accepted transition semantics as a side effect of a persistence/recovery change.

## Required regression gate for persistence changes

Before accepting a persistence or recovery change, run the existing driver workflow and form regressions as well as storage tests. At minimum, verify: Idle → Going to Pickup → At Pickup → Passenger Trip Active → Fare Pending → Idle; zero-fare submission; zero-fee cancellation; draft retention after a failed write/overlay close; overlay interaction without foregrounding the main activity; duplicate-submit idempotency; transaction rollback; and restoration after database reopen for each committed active state. A failure in a workflow/form regression blocks the persistence change; do not weaken the assertion or redesign the workflow to make the storage test pass.

The acceptance outcome must distinguish automated CI, physical-phone verification, and release readiness. Green CI alone is not physical-device verification.

## Delivery 1 automated verification record — 2026-12-28

Verified code commit: `c268b8ebe5faa7803f3028f72f5372a5123d955b`.

- Push CI `52213948392`, push Android Build `52213948390`, PR CI `52213950442`, and PR Android Build `52213950438` all completed successfully on this exact code SHA.
- Android instrumentation passed 22/22 tests, including transaction rollback, idempotency/replay protection, workflow-state restoration, overlay fare/cancellation forms, historical v8→v13 and v12→v13 SQLite migrations, and failed v8 migration rollback.
- Historical upgrade fixtures verified record IDs, timestamps, relationships, location snapshots, v12 correction data, and operation receipts across upgrade and reopen without duplication.
- Host-controlled fare recovery killed process PID `2774` and verified sticky-service recovery as PID `2870`. The exact `123.45` app-private draft preference was checked before and after app launch; the restored real form's Save Fare action was enabled, and submission produced one completed trip and one durable receipt.
- Host-controlled cancellation recovery killed process PID `3219` and verified sticky-service recovery as PID `3318`. The real form's driver-cancellation type and zero-fee draft were restored; its explicit `No fee — ₹0` action avoids relying on WebView accessibility text for a numeric input. Submission produced one cancellation and one durable receipt. Non-zero fee entry remains additional regression coverage.
- The active passenger-trip state was exercised across app-process death (PID `3575 → 3670`) and emulator reboot; `BOOT_COMPLETED` restored the overlay service in PID `1838`.
- The push Android run also passed the signed APK build and emulator package-update acceptance from published v16. This is not evidence of physical-device update or populated-database preservation.

No production persistence code, database schema/version, database identity, or workflow semantics changed for Delivery 1. Physical-phone checks remain outstanding and must be reported separately from automated CI. The host cancellation process-death scenario exercises the valid zero-fee path; non-zero fee entry remains additional form-regression coverage.

## Delivery 2 verification record — 2026-12-28

Verified code commit: `e3a78cd8446f038f97df989e888c413abaf63f80`.

- Push CI `52221396100`, push Android Build `52221396117`, PR CI `52221401039`, and PR Android Build `52221401089` all completed successfully on this exact code SHA.
- Android instrumentation passed 24/24. Host-controlled fare and cancellation draft process-death recovery, active-state recovery, and emulator reboot/`BOOT_COMPLETED` restoration all passed.
- The overlay form maintains a ref-backed latest draft so rapid sequential field edits are merged before native persistence; the test verifies the durable zero-fee value before killing the process.
- Signed package verification and emulator in-place update from published v16 to version 940 passed. This does not prove preservation of populated operational SQLite data.

Physical-phone acceptance remains outstanding and is distinct from automated CI/emulator evidence.

## Delivery 3 verification record — 2026-12-28

Verified code commit: `55721b8b73dc2ae2c7eb8ac79d1ac0c30644e102`.

- Push CI `52354226383`, PR CI `52354238407`, push Android Build `52354226397`, and PR Android Build `52354238425` completed successfully on the same code SHA.
- The Android instrumentation suite passed **30/30**. Host-controlled fare and cancellation draft recovery passed after actual app-process termination, fresh-process form restoration, and single submission. Sticky foreground-service recovery and emulator reboot/`BOOT_COMPLETED` restoration passed.
- The signed APK gate `161931883546` passed. The signed APK matched the published app certificate, package identity, and increasing version metadata. The emulator installed it over published v16 (versionCode 16) without uninstall/Clear Data.
- The populated operational database upgraded from schema v12 to v13. Existing operational records, active workflow, and fare/cancellation drafts were preserved. Legacy v16 SharedPreferences drafts were migrated into their respective AtomicFile JSON files; each old preference namespace was cleared only after its own file was written.
- The signed release artifact is `18075845946`, versionCode `1154`, versionName `1.0.1154`.
- Fuel retry uses one durable pending-command envelope and the same operation ID for uncertain replay. GPS remains point-in-time/best-effort and does not block fuel persistence.

Physical Android phone acceptance remains outstanding and is separate from the passing emulator/CI evidence. Verify real GPS provider/permission behavior, overlay gesture feel and keyboard handoff, process/reboot recovery, and physical in-place update/data preservation on the actual phone before release.

## Verification requirements

Tests must prove that core commands do not call network services, duplicate operation IDs do not duplicate records, and the PWA and native overlay observe the same committed state. Platform-specific persistence tests must cover interrupted transactions, migration failure, quota/storage errors where applicable, and restoration after process recreation.

## Reverse-geocoded address enrichment

Reverse geocoding is optional secondary work. Saving a GPS snapshot and completing its parent shift, trip, cancellation, or fuel operation must never wait for network access or provider success.

The original GPS coordinates, accuracy, and capture timestamp are persisted first. Address metadata and a stable snapshot ID are supplementary fields on the snapshot. Existing records without these fields remain valid and readable. No historical backfill is performed.

One shared manager discovers pending snapshots using bounded repository reads. It uses bounded concurrency and in-flight ID deduplication. A narrow repository update changes only the address metadata on the exact snapshot; it does not call business save methods, create operation receipts, or alter parent business values. A late response is ignored if the exact snapshot no longer exists.

Android uses the existing SQLite database; PWA uses the existing IndexedDB database. No separate geocoding database, outbox, queue table, or new authoritative store is permitted.

Processing is event-triggered only: a newly saved GPS snapshot, a Capacitor Network connectivity event, browser online/offline events, application launch, or foreground return. Online state is only a hint; the actual reverse-geocoding request is the provider reachability check. There are no periodic pings, connectivity polling, retry timers, persisted retry times, exponential backoff, or permanent background service.

On failure, the snapshot remains pending. The failed request is not immediately resubmitted; a later legitimate trigger may try again. A failure for one snapshot does not block the rest of a batch. If the provider is unavailable while internet remains connected, pending work may wait until a later legitimate trigger.

Resolved address metadata is durable and may be displayed immediately on later screen visits. While pending or unresolved, the original coordinates remain visible. Active views receive an update notification so they can replace the coordinates without refresh or record reopening.

### Capture adapter and identity contract

The browser and native overlay retain different acquisition adapters because they run in different execution surfaces, but they emit the same canonical pending-snapshot wire shape: `id`, `addressStatus`, `latitude`, `longitude`, `accuracyMeters`, and `capturedAt`. A missing accuracy is represented as JSON `null`; no address exists until enrichment succeeds. The TypeScript capture API exposes the required new-capture fields through `PendingGeoLocationSnapshot`; the native overlay helper validates its fix and emits the matching JSON envelope. Both IDs are UUIDs created once at the actual capture boundary.

Normal shift, trip, cancellation, and fuel actions use the browser capture adapter once for the action they own. Floating-overlay swipe and cancellation commands use the native Android adapter once, pass that snapshot through the shared `DriverOperationsEngine`, and persist it in the same Android SQLite database. The two surfaces are alternative ways to initiate an action; the native overlay does not follow its own capture with a browser capture. A separate real capture always receives a separate ID, even when its coordinates happen to be identical.

For new workflow transitions, snapshot ownership is transferred atomically to the next owning record (Shift → Trip or Cancellation); it is not copied into competing live owners. A capture retains its ID when legacy records or read projections still reference it. Enrichment updates only references with that exact ID for compatibility; different IDs are never merged by coordinate or proximity.

The main application's existing enrichment manager reads pending Android snapshots through the native repository backed by the same SQLite file used by the overlay service. The overlay WebView does not create a second manager or database. PWA IndexedDB and Android SQLite remain platform-local stores implementing the same logical snapshot and enrichment contract.

## GPS address enrichment persistence — Delivery 5

GPS coordinates remain the authoritative snapshot. Address metadata is stored inside the existing parent-record location JSON; there is no separate geocoding database, outbox, or queue table.

- **PWA:** Reuses the existing IndexedDB shift, trip, cancellation, and fuel stores. The nested snapshot gains a stable ID, pending/resolved status, normalized address lines, optional full address, match distance, and generic attribution metadata. No IndexedDB schema-version change is required.
- **Android:** SQLite schema version is now **15**. Shift, trip, and cancellation snapshots reuse their existing JSON columns. The existing `fuel_entries` table gained nullable `location_snapshot_json` in v14; v13→v14 was additive. The v14→v15 migration adds `cancellations.pickup_location_json` so transferred pickup-start captures remain durable on cancellation records. No historical address backfill occurs.
- Address completion updates only the matching snapshot's address/status metadata. Original latitude, longitude, accuracy, capture timestamp, business records, operation IDs, and receipts are not changed.
- The repository returns bounded pending-result batches from the existing stores. Processing is bounded to 12 snapshots per batch, concurrency 3, and at most 60 snapshots per legitimate trigger. The local discovery pass scans the existing parent-record stores; it does not create a separate queue or persistent retry schedule.
- A provider-wide unavailable/quota/authentication response ends the current trigger after the active small batch. Failed snapshots remain pending until a later legitimate capture, connectivity, launch, or foreground trigger.

Automated migration and persistence evidence is recorded in [Implementation Execution Plan](./IMPLEMENTATION_EXECUTION_PLAN.md): Android migration coverage includes the additive v14→v15 cancellation-location column, and the signed in-place update verification migrated the populated v12 database to v15 while preserving operational records and drafts. PWA IndexedDB address discovery/update tests passed. Live provider requests and physical-phone acceptance remain outstanding.
