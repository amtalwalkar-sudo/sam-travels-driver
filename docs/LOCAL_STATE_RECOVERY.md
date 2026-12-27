# Automatic local state preservation and recovery

Status: approved architecture; implementation and physical acceptance are pending.

## Product requirement

Sam Travels must continuously preserve its latest valid operational state locally and automatically resume from that state after an interruption. This is not a driver-managed backup-and-restore feature. There must be no routine backup screen, manual restore workflow, daily schedule, or cloud dependency.

The expected experience is:
- A committed driver operation is durable before the app acknowledges success.
- After Android kills the process, the phone reboots, the app crashes, or an app update completes, the next launch automatically resumes from the latest valid state.
- The active shift, current driver state, active/incomplete trip, odometer context, saved form drafts, and operational history remain consistent.
- Recovery is silent when it succeeds. The driver is not asked to choose a backup generation or initiate a restore.
- A genuinely unrecoverable condition is reported clearly; the app must not silently start a fresh dataset over existing recoverable data.

## Two storage roles; one live database

1. **Authoritative operational store:** the existing Android SQLite database remains the only live source of truth. PWA commands and native overlay commands continue to use the same database coordinator and Driver Operations Engine.
2. **Independent local recovery vault:** a user-selected folder accessed through Android's Storage Access Framework (SAF) holds automatically maintained, versioned recovery material. It is not queried for ordinary reads and is never a second live database.

The browser/PWA adapter continues to use IndexedDB. This independent folder vault is an Android-device capability; browser-only installations retain their normal IndexedDB persistence limitations.

## Commit and preservation ordering

- A business command is validated and committed atomically to SQLite, including its stable operation ID and durable receipt.
- Only after SQLite confirms the commit may the UI report success.
- A durable local preservation task is recorded as part of the same SQLite transaction as the business operation. This closes the gap between a committed operation and a process dying before the vault writer is notified.
- A background/foreground-safe worker drains pending preservation tasks to the SAF vault. Tasks are idempotent and ordered by monotonically increasing database generation/sequence.
- The vault writer uses append-only operation records and periodic complete, consistent snapshots. It verifies content hashes and metadata before publishing a generation; incomplete temporary files are never treated as valid generations.
- If the folder is unavailable, revoked, full, or disconnected, SQLite remains authoritative and driver operations continue. The pending preservation work remains durable and is retried when the folder is accessible again. The app must expose the degraded preservation condition without blocking driving.
- On every app start, SQLite is opened and checked first. If it is healthy, it is used immediately and pending vault work is reconciled. The vault is consulted automatically only when the primary store is missing or fails integrity/schema validation.
- Recovery validates generation identity, schema compatibility, checksums, and operation sequence before rebuilding a staged SQLite database. It swaps the staged database into service only after validation and health checks succeed. It never overwrites a newer healthy primary database with an older vault generation.

This is a small recovery journal plus periodic snapshots, not full event sourcing, not a second database, and not a cloud sync engine.

## Folder permission and data protection

- The user chooses the recovery folder once through SAF. Persist the URI and granted read/write permission.
- Android may revoke URI grants when app data is cleared or after reinstall on some devices/providers. If that happens, startup should explain that the existing local recovery folder must be selected again; it must not claim the folder is lost or silently create a replacement vault.
- The selected folder can survive app Clear Data/uninstall only if the provider keeps its contents and Android leaves them intact. Phone factory reset, lost/damaged device, folder deletion, or storage failure are outside the guarantee.
- Recovery data contains sensitive driver and financial-operational records. It must be encrypted at rest. The encryption design must support decryption after app data clearing/reinstall and therefore cannot depend solely on a key held in Android Keystore.
- The recovery unlock credential and its UX are a security decision that must be finalized before enabling encrypted Clear Data recovery. Do not ship plaintext records or a vault whose only decryption key is destroyed with app data. Do not assume a six-digit PIN is strong enough without a deliberately designed, rate-limited key-derivation and recovery threat model.

## Lifecycle and startup

- Normal launch, process recreation, reboot, and app update restore from the healthy primary SQLite database without user interaction.
- A reboot receiver may request service/work rescheduling only where Android policy permits; correctness must not depend on a service surviving reboot.
- The app must not promise that Android will never kill it or that a foreground service guarantees continuous execution.
- Startup checks database integrity/migration status, pending preservation work, SAF folder access, and required platform permissions before exposing the driver workspace. Missing optional vault access must not block a healthy SQLite-backed driver workflow.
- Financial setup remains deferred until the Financial Intelligence Engine is implemented; it must not block current driver operations.

## Failure policy

- Never acknowledge a failed/uncertain SQLite write as successful.
- Never lose a committed operation merely because vault writing failed.
- Never let a vault failure roll back or block an operational transaction.
- Never automatically initialize a blank database when a recoverable vault or prior database may exist.
- Never replace a healthy primary database with an older or unverified generation.
- Keep a clear distinction between automatic recovery from app/process/reboot events and the limited, permission-dependent recovery possible after Clear Data/reinstall.

## Acceptance matrix

| Scenario | Required result |
|---|---|
| Process killed after a committed operation | Relaunch resumes exact latest state |
| Process killed during a transaction | SQLite exposes either the committed operation or no operation; never a partial record |
| Process killed after commit but before vault write | Durable pending preservation task is replayed automatically |
| Phone reboot | Active shift/trip and timers resume from persisted timestamps |
| App update | Existing SQLite database and state remain intact |
| Duplicate operation replay | Existing receipt is returned; no duplicate business record |
| Vault unavailable/full | Driver operation remains usable; preservation task remains pending and status is visible |
| Primary database corrupt/missing | Automatically recover newest valid vault generation, if accessible |
| Vault generation incomplete/tampered/incompatible | Reject it; retain any healthy primary and try another verified generation |
| Clear Data/reinstall with SAF grant retained | Recover automatically without a manual generation/restore choice |
| Clear Data/reinstall with SAF grant revoked | Ask only to reselect the existing folder; then recover automatically |
| Factory reset/device loss | No local-only guarantee; optional external copy is a separate future decision |

## Implementation slices

1. Add a tested native SAF folder-selection and persisted-permission capability.
2. Add a transactionally durable preservation outbox/sequence to the authoritative SQLite database.
3. Add append-only, checksummed vault records and periodic consistent snapshots using atomic publish semantics supported by the SAF provider.
4. Add automatic startup integrity inspection and staged recovery; never mutate a healthy primary database.
5. Add encryption with a recoverable post-Clear-Data key design after the unlock-credential decision is approved.
6. Add fault-injection tests for each crash boundary, replay, corruption, revocation, and provider failure.
7. Verify app update, process death, reboot, Clear Data, and reinstall on the user's actual Android device without asking them to clear existing data as a test prerequisite.

A feature is not complete merely because the architecture document or unit tests exist. Release claims require automated tests, a signed build, and physical-device acceptance.
