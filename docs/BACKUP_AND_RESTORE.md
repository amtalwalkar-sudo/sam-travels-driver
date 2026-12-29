# Backup and restore architecture

## Scope and boundaries

Backup is a recovery copy of local-first operational data. It is not a cloud database, multi-device synchronization, or a second operational source of truth. Driver operations continue to commit locally and never wait for backup availability.

The provider-independent snapshot and restore foundation is implemented in Deliveries 1–3. Remote provider integration is now approved under the frozen [Cloud Backup Delivery 4 specification](./CLOUD_BACKUP_DELIVERY_4.md): one Cloudflare Worker, one company-controlled Dropbox App Folder, Dropbox OAuth as the sole backup sign-in/owner identity, centrally recoverable versioned encryption, automatic daily full snapshots, verified uploads, and explicit safe restore. This remains a backup/recovery path—not cloud sync or a second operational source of truth.

The 2026-12-30 repository audit found no existing app login, OPAQUE/PIN/ARK implementation, or Worker service. Delivery 4 therefore does not reuse or create a separate app-account system; Dropbox OAuth supplies the approved backup identity.

## Common logical package

The versioned package is produced by the central Backup Engine and governed by the shared dataset registry. The registry requires these stable logical dataset IDs:

- `shifts`
- `trips`
- `cancellations`
- `fuel-entries`
- `corrections`
- `operations` (idempotency receipts)
- `recoverable-drafts`
- `pending-commands`

Each dataset has a schema version and validator. Missing required datasets, schema mismatches, invalid records, and unregistered datasets fail closed; they are never silently skipped.

The manifest records the package format/version, snapshot ID, creation time, source platform, and each dataset's schema version, record count, and SHA-256 digest of its canonical JSON records. Operation receipts are normalized to `operationId`, `payloadSha256`, and `committedAt`. Recoverable drafts and pending commands use key/value records so PWA localStorage and Android native storage share the same logical envelope.

## Platform snapshot boundaries

Android SQLite and PWA IndexedDB use separate platform adapters but return the same eight-dataset inventory to the central engine.

### PWA

- Reads shifts, trips, cancellations, fuel entries, corrections, and operation receipts in one IndexedDB read-only transaction.
- Captures fare and cancellation drafts and the pending fuel write from localStorage.
- Fingerprints the relevant localStorage entries before and after the IndexedDB transaction. If recovery state changes during capture, the snapshot is rejected.
- Converts stored operation payloads to SHA-256 receipt records so the logical receipt shape matches Android.

### Android

- Reads shifts, trips, cancellations, fuel entries, corrections, and operation receipts inside one SQLite transaction.
- Uses SQLite's transaction/snapshot behavior, which includes committed WAL state. It never copies only the main SQLite database file.
- Captures native fare/cancellation AtomicFile drafts and legacy SharedPreferences draft values while holding the shared draft lock across the SQLite snapshot.
- Normalizes native overlay drafts to the same key/value envelope as PWA localStorage drafts. WebView drafts and pending fuel work are also captured and checked for changes around the native snapshot call.

GPS snapshots remain embedded in their owning shift/trip/cancellation/fuel records and retain their original IDs and relationships. The operation receipt ledger is recovery data and is included.

## Consistency and failure guarantees

A snapshot is accepted only when its required datasets validate and its platform recovery-state boundary remains consistent. An incomplete or inconsistent capture is rejected. Snapshot failure must not alter live driver data or block driver operations. Existing local data remains authoritative.

## Delivery status

### Delivery 1 — Snapshot Foundation & Export — COMPLETE

- Both PWA and Android snapshot adapters are implemented.
- The shared eight-dataset inventory, versioned package manifest, canonical per-dataset SHA-256 checksums, schema validation, and unit tests are implemented.
- PWA CI `52474901586` passed: formatting, typecheck, lint, 48 test files / 235 tests, and PWA build.
- Android Build `52474901569` passed: debug APK build/upload, 37/37 Android instrumentation tests, dedicated fare/cancellation process-death draft checks, and boot/package-replacement lifecycle recovery check.
- Implementation head: `b18619c8331c8f6e9e3db6c6f1793f963fc4da5b`.

### Delivery 2 — Restore & Cross-Platform Recovery — COMPLETE

- The central `BackupRestoreEngine` validates the entire incoming package before touching live data: format/version, source platform, snapshot ID and creation time, exact registered dataset inventory, schema versions, record counts, and SHA-256 checksums.
- The engine captures a pre-restore safety snapshot from the active platform adapter, applies the incoming package, reads it back, and verifies all eight datasets using order-independent record comparison. A failed replacement or verification reapplies the safety snapshot. If rollback also fails, the engine raises an explicit `BackupRestoreError` carrying both failures.
- PWA replacement clears and repopulates shifts, trips, cancellations, fuel entries, corrections, and operation receipts in one IndexedDB read-write transaction. Fare/cancellation drafts and pending fuel work are restored in localStorage with compensating rollback on failure.
- Android replacement clears and repopulates the six SQLite-backed datasets in one SQLite transaction. Native fare/cancellation AtomicFile drafts are replaced under the shared draft lock with a compensating rollback. The native TypeScript adapter restores WebView drafts and pending fuel work in localStorage.
- Operation receipts now support a digest-only portable shape in PWA storage. This preserves idempotency checks after Android-to-PWA restoration.
- Tests cover valid PWA-origin packages, cross-platform adapter behavior, record-order differences, corrupt checksums, missing datasets, duplicate manifest entries, unsupported format versions, failed replacement, failed rollback, PWA recovery records, native draft rollback, and SQLite rollback.
- Final implementation head: `666d0e5b0ba65b72d645505d161581f834438250`.
- Final PWA CI `52482350633`: success — formatting, typecheck, lint, **49 files / 243 tests**, and production build.
- Final Android Build `52482350619`: success — debug APK build and **40/40 emulator instrumentation tests**.
- PR #43 remains open and unmerged.

**Known limits at Delivery 2:** the pre-restore safety snapshot is in-memory. Operational SQLite/IndexedDB changes are transactional; localStorage/AtomicFile changes use compensating rollback on reported failures. Restore-specific process-death/reboot consistency across these separate storage systems and physical-phone restore acceptance remain unproven. This does not establish remote backup or device-loss recovery.

### Delivery 3 — Restore Reliability & Crash Recovery — IMPLEMENTED

- PWA restore uses an IndexedDB `restoreJournal` record containing the complete safety and incoming packages. Startup recovery runs before the UI mounts, rolls back interrupted restores, retains committed restores, and blocks startup for an unrecoverable journal.
- Android restore uses an AtomicFile-backed native journal containing the complete safety and incoming packages. SQLite and native draft replacement remain journaled until WebView localStorage reconciliation finishes. Plugin startup rolls back interrupted native restores before serving persistence calls; the application bootstrap reconciles WebView recovery state before mounting the UI.
- Restart-oriented PWA tests cover interrupted apply, committed-marker recovery, and fail-closed recovery. Android instrumentation tests cover journal persistence across object recreation and rollback after database recreation, including native draft restoration.
- Implementation details and operational limits are recorded in [`RESTORE_RECOVERY_PROTOCOL.md`](./RESTORE_RECOVERY_PROTOCOL.md).
- Full PWA and Android CI on the exact final commit remains the completion gate. Physical-phone acceptance remains separate; no remote backup or device-loss recovery claim is made.

### Delivery 4 — Dropbox cloud backup — APPROVED / SPECIFICATION FROZEN

The complete approved scope, security boundaries, authentication audit, staged implementation sequence, and exit gates are maintained in [CLOUD_BACKUP_DELIVERY_4.md](./CLOUD_BACKUP_DELIVERY_4.md).

Frozen user experience: connect the single company Dropbox account once; backups then run automatically when due and when the platform permits. No user-visible encryption keys or recovery phrases. On a replacement device, connect the same Dropbox account and explicitly choose a verified compatible snapshot to restore.

Frozen architecture: one Cloudflare Worker; one restricted Dropbox App Folder; one singleton SQLite-backed Durable Object for atomic owner binding, OAuth state/tickets, hashed sessions, session revocation, and the encrypted refresh-token envelope; encrypted snapshot objects and history in Dropbox. No KV or D1 namespace, separate app login, OPAQUE/PIN/ARK backup identity, microservices, live sync, multi-driver support, incremental chains, or automatic restore.

Delivery 4A's Worker/security foundation is implemented and CI-validated in [worker/](../worker/README.md). Production deployment and live Dropbox OAuth await external account/secret provisioning; no live backup is claimed. Delivery 4B now implements Dropbox refresh-token exchange, encrypted App Folder upload/read-back verification, listing/download, idempotent retries, and 30-object retention in the Worker. App integration remains 4C; replacement-device restore orchestration remains 4D. Production provisioning/live Dropbox access is not claimed.
