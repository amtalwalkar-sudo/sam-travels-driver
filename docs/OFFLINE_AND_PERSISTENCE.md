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

## Automatic recovery and deferred disaster recovery

For Android, the local SQLite database is the sole authoritative operational store. After process death, app crash, phone reboot, or an in-place app update, the app must reopen that database and automatically resume the latest committed shift/trip state, timers, odometer context, drafts, and history. Correctness must not depend on the Android process remaining alive.

Clear Data and uninstall/reinstall recovery are explicitly out of scope for the current build. Do not add an app-independent SAF folder, local recovery vault, preservation outbox, second database, recovery PIN/passphrase, or manual restore workflow. These would add complexity without solving the later cross-device/disaster-recovery need.

Cloud backup and restoration will be designed as a later phase. Until then, clearing app data or uninstalling can permanently remove the app's private local database. Do not ask the driver to clear data or uninstall as a test step.

## Verification requirements

Tests must prove that core commands do not call network services, duplicate operation IDs do not duplicate records, and the PWA and native overlay observe the same committed state. Platform-specific persistence tests must cover interrupted transactions, migration failure, quota/storage errors where applicable, and restoration after process recreation.
