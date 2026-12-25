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

## Internet-dependent work

Backup, geocoding, and future integrations are secondary. They may run later and retry when connectivity returns. Their failure must never roll back, block, or invalidate a locally committed driver operation. There is no live cloud database in the initial architecture.

## Recovery

On launch or process recreation, restore the active shift, active/incomplete trip state, last accepted odometer, and saved drafts from local storage. A process exit, phone restart, or offline period must never be interpreted as an instruction to end a shift or trip.

## Verification requirements

Tests must prove that core commands do not call network services, duplicate operation IDs do not duplicate records, and the PWA and native overlay observe the same committed state. Platform-specific persistence tests must cover interrupted transactions, migration failure, quota/storage errors where applicable, and restoration after process recreation.
