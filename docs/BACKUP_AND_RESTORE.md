# Backup and restore architecture

## Scope and boundaries

Backup is a recovery copy of local-first operational data. It is not a cloud database, multi-device synchronization, or a second operational source of truth. Driver operations continue to commit locally and never wait for backup availability.

Provider-specific account setup, Dropbox OAuth, managed encryption keys, key recovery, hosting, retention policy, and user onboarding are deliberately deferred. This delivery builds the provider-independent snapshot foundation only.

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

### Delivery 2 — Restore & Cross-Platform Recovery — NOT STARTED

Restore must include a pre-restore safety copy, complete package validation, staging, atomic replacement, rollback, incompatible/corrupt/incomplete package tests, and Android ↔ PWA recovery tests. Unknown or unsupported datasets must never be silently discarded.

### Remote provider — DEFERRED

Dropbox integration follows the restore proof. Dropbox accounts, OAuth, backend hosting, managed encryption/key recovery, retention, and scheduling are not implemented or approved by this delivery.
