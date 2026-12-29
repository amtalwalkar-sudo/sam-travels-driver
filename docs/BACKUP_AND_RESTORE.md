# Backup and restore architecture

## Scope

Backup is a recovery copy of the local-first operational data. It is not a cloud database, multi-device synchronization, or a second operational source of truth. Driver operations continue to commit locally and must never wait for backup availability.

Provider-specific account setup, Dropbox OAuth, managed encryption keys, key recovery, hosting, retention policy, and user onboarding are deliberately deferred. The provider-independent foundation must be complete before those decisions.

## Common logical package

The versioned package contains a manifest and a registry-governed dataset map. The manifest records format/version, snapshot identity, creation time, source platform, each dataset's schema version and record count, and a SHA-256 digest for each dataset's canonical JSON representation.

A dataset is included by registering its stable ID, schema version, and validator. Missing required datasets, schema mismatches, and unregistered datasets fail closed; they are never silently skipped. The common format is independent of SQLite, IndexedDB, and any remote storage provider.

## Platform snapshot boundary

Android SQLite and PWA IndexedDB require separate low-level adapters. Both must provide the same logical dataset map to the central engine. The adapter is responsible for a coordinated, consistent snapshot across its storage boundary; reading datasets one-by-one in unrelated transactions is not an acceptable snapshot.

Android snapshots must include committed SQLite state and the app-private overlay draft files. SQLite WAL contents must be included through a SQLite-supported backup/snapshot mechanism, not by copying only the main database file. PWA snapshots must include all operational object stores and the explicitly identified recoverable draft/pending-command state.

The operation receipt ledger is operational recovery data and belongs in the snapshot. GPS snapshots are embedded in their owning shift/trip/cancellation/fuel records and must retain their original identity and relationships.

## Failure guarantees

Snapshot failure must not alter or block live driver data. An incomplete or inconsistent capture is rejected. Existing local data remains authoritative. Restore semantics (pre-restore safety copy, staging, atomic replacement, rollback, and cross-platform compatibility) are specified and implemented in the restore delivery before any remote provider is added.

## Delivery boundary

1. Snapshot export foundation: registry, common format, coordinated Android and PWA capture, drafts and pending-work coverage, validation and tests.
2. Restore and cross-platform recovery: staged restore, safety copy, atomic replacement, rollback, compatibility checks, and Android ↔ PWA recovery tests.
3. Only after these are proven will a remote storage provider such as Dropbox be integrated.
