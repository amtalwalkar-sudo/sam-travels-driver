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

## Secondary work

Geocoding and future integrations are secondary. Their failure must never roll back, block, or invalidate a locally committed driver operation. There is no live cloud database and no cloud dependency for daily driver work.

## Automatic local preservation and recovery

Sam Travels uses continuous automatic state preservation, not a driver-managed backup-and-restore workflow. Android SQLite remains the sole authoritative live database. A user-selected SAF folder is an independent recovery vault only; it is not a second live database. A durable preservation outbox is committed atomically with each business operation, then replayed automatically into append-only verified vault records and periodic full snapshots. The vault is never on the critical path for a driver transaction.

On every launch, use a healthy SQLite database immediately and automatically reconcile pending vault work. If the primary database is missing or fails integrity/schema validation, automatically validate and recover the newest compatible vault generation through a staged database. Never overwrite a healthy newer primary with an older vault generation. Process death, reboot, and app update must resume the latest committed active shift/trip state, timers, odometer context, and drafts without driver intervention.

If SAF access is unavailable, continue using healthy SQLite and retain pending preservation work. Clear Data/reinstall recovery is conditional: Android may revoke the SAF URI grant, in which case the driver may need to reselect the existing folder, after which recovery proceeds automatically. Factory reset and device loss are not covered by local-only storage. Recovery data must be encrypted using a key design that remains recoverable after app data is cleared; an Android Keystore-only key is insufficient. The recovery credential design must be approved before shipping this capability.

See [Automatic Local State Preservation and Recovery](./LOCAL_STATE_RECOVERY.md) for ordering, lifecycle, failure policy, and acceptance criteria.

## Verification requirements

Tests must prove that core commands do not call network services, duplicate operation IDs do not duplicate records, and the PWA and native overlay observe the same committed state. Platform-specific persistence tests must cover interrupted transactions, migration failure, quota/storage errors where applicable, and restoration after process recreation.
