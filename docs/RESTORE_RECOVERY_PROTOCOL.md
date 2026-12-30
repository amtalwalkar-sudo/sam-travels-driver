# Backup Delivery 4 — Restore reliability and crash recovery

## Objective

Make a restore recoverable after browser reload, tab closure, Android process death, or device reboot. The platform database transaction alone is not the completion boundary because recoverable drafts and pending work live in separate stores.

This delivery is local-only. It does not add Dropbox, cloud synchronization, remote hosting, or managed encryption/key recovery.

## Recovery invariants

1. The central restore engine validates the complete incoming package before the adapter mutates live data.
2. A complete pre-restore safety snapshot is persisted before the first destructive write.
3. The durable journal is written before operational stores or side stores can diverge from the safety state.
4. Startup recovery runs before the normal driver UI or repository operations are exposed.
5. An interrupted `applying` restore deterministically rolls back to the safety package. Reapplying that package is idempotent.
6. A durable `committed` marker means the incoming package and side-store reconciliation finished; startup retains that state and only removes the journal.
7. An unrecoverable journal is preserved and normal driver operations remain blocked. Recovery never silently deletes the only known-good safety package.

## Durable journal behavior

### PWA

- IndexedDB schema version 7 adds a dedicated `restoreJournal` object store.
- Before replacement, the adapter captures the full eight-dataset safety snapshot and commits an `applying` journal record containing both safety and incoming datasets.
- The six operational stores are replaced in one IndexedDB read-write transaction. Drafts and pending fuel work are reconciled in localStorage while the durable journal remains present.
- After replacement completes, the adapter reads back and compares all eight datasets before committing the journal as `committed`. Cleanup is best-effort; if interrupted, startup retains the verified incoming state and removes the committed marker.
- On startup, `IndexedDbDriverStateRepository.initialize()` opens the database, resolves any journal before the application mounts, and releases its database handle. An `applying` journal reapplies the complete safety package; `recovery-failed` blocks startup.

### Android and WebView

- `RestoreRecoveryJournal` stores the safety and incoming eight-dataset packages in app-private storage using Android `AtomicFile`, including a file-descriptor sync before finishing the write.
- The TypeScript adapter captures the full native-plus-WebView safety snapshot and writes a separate WebView localStorage recovery record before calling the native restore plugin.
- Native SQLite replacement and AtomicFile draft replacement run while the durable native journal is `applying`. The journal is not committed until WebView drafts and pending commands have been reconciled.
- The TypeScript adapter reads back and compares all eight datasets, including WebView drafts and pending commands, before asking the native plugin to commit the journal. The adapter then removes the WebView journal and clears the native journal.
- During plugin startup, an `applying` journal reapplies the safety package and records `rolled-back`; a `committed` journal preserves the incoming state. The application bootstrap reconciles WebView localStorage from the corresponding journal state before mounting either the driver workspace or overlay form.
- If startup recovery fails, the plugin rejects normal persistence calls and the application remains on its recovery error screen.

## Restart-oriented verification

- PWA tests create a fresh repository instance with an interrupted `applying` journal and partially applied incoming state, then verify that all restored operational data and localStorage recovery records return to the safety snapshot.
- PWA tests verify that a surviving `committed` marker keeps incoming data and that `recovery-failed` prevents normal repository access.
- Android instrumentation tests recreate the journal object to verify durable state transitions, and recreate the database after an interrupted replacement to verify rollback of SQLite data and native AtomicFile drafts.
- Existing central restore tests continue to verify full-package validation, read-back verification of all eight datasets, and rollback on reported replacement/verification failures.

## Remaining operational boundary

Emulator and browser CI cannot prove behavior under every physical device's storage controller, sudden power loss, filesystem corruption, or OEM process lifecycle. Physical-phone acceptance remains separate and is not inferred from CI. Remote backup and device-loss recovery remain deferred until a remote provider and key-recovery design are approved.

## Completion gate

Run 4 is complete only when the exact final PR head passes PWA formatting, typecheck, lint, unit tests, Worker bundle dry-run, PWA build, Android debug APK build, database migration tests, and emulator instrumentation. CI is code-side evidence only; it does not replace physical-device acceptance. PR #47 remains open and unmerged until all planned code-side runs are complete and the user authorizes the later merge.
