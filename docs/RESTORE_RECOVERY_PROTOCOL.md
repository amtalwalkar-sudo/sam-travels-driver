# Backup Delivery 3 — Restore reliability protocol

## Objective

Make an interrupted local restore recoverable after application process termination, browser tab closure, Android process death, or device reboot. A restore is not considered complete merely because the platform's primary database transaction committed.

This protocol is local-only and provider-independent. It does not add Dropbox, cloud synchronization, encryption-key management, or remote recovery.

## Required invariants

1. **Validate before staging.** The full incoming package must pass the existing format, inventory, schema, record-count, and checksum validation before any live dataset is changed.
2. **Durable safety before mutation.** A complete pre-restore snapshot must be persisted and read back successfully before a restore can enter its applying state.
3. **Journal before each boundary.** The journal must be durable before any operation that can make live stores differ from the pre-restore state.
4. **Fail closed during recovery.** Normal driver reads and writes must not be enabled while an unresolved restore journal exists.
5. **Deterministic recovery.** On startup, an interrupted restore must either finish applying and verify the incoming snapshot, or restore and verify the durable safety snapshot. The recovery choice must be idempotent across repeated process deaths.
6. **Verify all datasets.** Completion requires read-back verification of all eight logical datasets, including drafts and pending commands.
7. **Clear last.** The journal and staged payloads may be removed only after successful read-back verification of the selected final state.
8. **Preserve evidence on fatal recovery failure.** If neither target nor safety state can be verified, keep the journal and safety payload intact and block normal operations with an explicit recoverable error. Never silently discard the only known-good copy.

## Journal state machine

The durable journal contains a format version, restore operation ID, incoming snapshot ID, phase, timestamps, and references or payloads for the incoming and safety snapshots. Journal writes must be atomic within the platform's own durable storage.

- `prepared`: incoming and safety packages are durable and verified; no live mutation has begun.
- `applying`: replacement may have started. Recovery must not assume any subset of stores is authoritative.
- `verifying`: replacement returned; all eight datasets are being read back and compared.
- `committed`: incoming state was verified. Recovery may safely clear the journal.
- `rolling-back`: the safety snapshot is being reapplied after an apply or verification failure.
- `rolled-back`: safety state was verified. Recovery may safely clear the journal.
- `recovery-failed`: neither selected final state could be verified. Retain all durable recovery material and block operations.

Every transition is persisted before the next destructive action. Reapplying either complete package must be idempotent.

## Platform requirements

### PWA

- Store the journal and both package payloads in IndexedDB, not localStorage, so payload size is not constrained by localStorage quotas.
- Use a dedicated restore-recovery object store in the same database.
- Make journal/payload writes transactional and await transaction completion before changing operational stores.
- Reconcile localStorage draft/pending-command state against the selected final package during recovery. Persist enough prior key/value state in the journal to restore it after tab/process termination.
- Run recovery before mounting the normal driver application or exposing the repository to feature operations. A recovery failure must keep the application in a blocked recovery state.

### Android

- Store the journal and package payloads in app-private durable storage using AtomicFile.
- The journal must include the safety and incoming package data (or durable, integrity-checked staged files) and be written before SQLite or draft mutation.
- On native plugin/database initialization, resolve any outstanding journal before serving driver-state operations.
- SQLite replacement remains one transaction. AtomicFile draft replacement and SQLite changes are coordinated by the durable journal; in-memory rollback closures are not sufficient.
- A failed recovery must retain the journal and reject normal native repository operations until recovery succeeds.

## Fault-injection acceptance matrix

Restart-oriented tests must cover interruption after each durable state transition and around each persistence boundary:

- before journal creation;
- after safety payload write and before its verification;
- after `prepared`;
- after `applying` and before operational database mutation;
- after operational database transaction commit;
- during native draft/localStorage reconciliation;
- after `verifying` but before verification completes;
- after incoming verification and before `committed`;
- during rollback, after safety database replacement and before side-store reconciliation;
- after `rolled-back` and before journal cleanup;
- repeated termination during recovery.

For every injected restart, construct a fresh adapter/process instance, invoke startup recovery, and assert that all eight datasets equal exactly one complete expected state (incoming or pre-restore safety). Also assert that the journal is retained on unrecoverable storage failure and that normal operations remain blocked.

## Completion criteria

Delivery 3 is complete only when both PWA and Android implement the durable journal and startup gate, restart/fault-injection tests exercise the matrix above, all existing restore tests pass, documentation describes actual shipped behavior, and the exact final commit passes PWA and full Android CI. Physical-device acceptance remains a separate operational check and must not be inferred from emulator CI.
