# Product and architecture decision register

Status: authoritative record of confirmed decisions for Sam Travels – Driver Edition.
Updated: 2026-12-27.
Detailed workflow contract: [Driver workflow](./DRIVER_WORKFLOW.md).
Delivery sequence and acceptance gates: [Delivery roadmap](./ROADMAP.md).

This register captures decisions that future implementation must preserve. New proposals may extend these decisions, but must not silently contradict them. If a decision changes, record the new choice, rationale, migration/compatibility impact, and affected acceptance tests here.

## 1. Product scope and principles

- Initial release is for one driver and one vehicle. Build only the operational capabilities needed now while preserving clean extension points.
- The app is offline-first. Local device persistence is the source of truth.
- Shift, trip, arrival, fare, cancellation, fuel, odometer, timeline, drafts, corrections, and recovery must remain usable without internet.
- Internet is optional for secondary services such as Dropbox backup, geocoding, and future integrations. Network failure must never block or reverse a valid operational record.
- Keep a small modular monolith. Do not introduce microservices, a full event-sourcing architecture, complex message brokers, duplicate backup systems, or speculative technologies.
- A successful UI action is not proof of a successful operation. Business success is shown only after durable local commit.

## 2. Architecture and ownership

- Keep the architecture layered: Presentation → Application → Domain → Repository Contracts → Infrastructure → Local Database → optional future integrations.
- Domain rules must not depend on React, Capacitor, Android APIs, or storage implementations.
- The Driver Operations Engine is the sole authority for driver workflow transitions, validation, and business operations.
- PWA and Android overlay are two presentation surfaces over the same workflow engine and persisted state. Neither may duplicate business rules or write operational records independently.
- Browser persistence uses IndexedDB; Android persistence uses SQLite behind repository contracts.
- Use stable UUIDs, additive/versioned migrations, transactional and idempotent writes, operation identifiers for uncertain outcomes, and traceable corrections.
- Keep the business timeline distinct from technical operation-journal/diagnostic history. Use a small operation journal, not full event sourcing.
- UI components are modular and independently changeable. Shared app shell owns common layout and navigation; feature modules own their own screens and register destinations.
- Avoid an in-app drag/drop editor. The interface should still be responsive and modular so future components can be added, removed, reordered, or resized without rewriting unrelated screens.

## 3. Shift and driver workflow

- The PWA is the control centre for shift start and shift end. The native overlay is the companion interface during an active shift.
- First-ever shift: driver manually enters and deliberately confirms the starting odometer.
- Later shifts: prefill the previous shift's closing odometer, keep the reference visible, and require deliberate verification. Editing the value clears confirmation. A reading below the previous closing reading is rejected.
- Go Offline and End Shift are the same action. End Shift is available only from the domain Idle state; it is not available while Going to Pickup, At Pickup, Passenger Trip, Fare Pending, or Cancellation Pending. The driver must resolve the active pickup/ride workflow and return to Idle first; no unfinished pickup is silently discarded. Closing odometer is mandatory, displayed against the starting reading, and cannot be lower.
- Shift is never automatically ended because of app closure, process death, reboot, loss of connectivity, or crossing the operational-day boundary.
- Driver-facing workflow uses distinct screens: Going to Pickup → At Pickup → Passenger Trip, with Fare Entry and Cancellation Entry as contextual form surfaces.
- Going to Pickup swipe means Arrived at Pickup. It must not start the passenger trip.
- At Pickup offers Start Trip and Cancel Pickup. Cancellation is not available after the passenger trip begins.
- Passenger Trip offers End Trip. Ending the trip opens Fare Entry.
- Fare is mandatory; zero is valid. Toll and parking are optional and visible in the same compact form.
- Cancellation type is Driver or Passenger. Fee is mandatory, non-negative, and zero is valid with a quick no-fee action. Cancellation is a separate record, never a completed trip.
- Successful fare/cancellation submission commits locally and returns to Going to Pickup with a fresh pickup-leg timer.
- Failed submission keeps the form and its values available for retry. Duplicate submissions must not create duplicate records.
- State timers derive from persisted state-entry timestamps, not from a screen or process staying alive. Shift start/end timestamps are recorded; no continuously running shift timer is displayed.

## 4. Operational date and time

- The operational/business date boundary is 04:00 local time.
- Events before 04:00 belong to the operational day that began at 04:00 on the previous calendar date; events at/after 04:00 belong to the operational day beginning on the current date.
- Crossing 04:00 does not split, end, or restart a shift.
- Store actual event timestamps independently from operational dates and record/commit timestamps. Use a centralized business-date helper.

## 5. Fuel and mileage

- Fuel entry must be accessible from every driver workflow state without interrupting or resetting the current state; after save/cancel, return to the exact previous state.
- Fuel records include the partial-tank-fill flag.
- Partial CNG refills contribute to accumulated fuel usage but do not independently establish a full-tank mileage boundary. Mileage uses appropriate full-to-full intervals and accumulated partial refills.
- Fuel entry must not mutate the active shift/trip workflow state.

## 6. Android overlay and forms

- The native overlay is a full-width, state-aware swipe bar with timer and state colour. It can be repositioned vertically and minimized above the top edge into a timer bubble.
- The bubble can be dragged and docked on either screen edge; tapping it restores the swipe bar.
- The overlay is translucent but readable. The form presentation is opaque, full-screen, and keyboard-aware.
- Fare and cancellation use the same shared React form components and form contract in the PWA and Android overlay. Each surface may host the shared components in its own presentation container; the overlay must not foreground MainActivity merely to display a form. Do not build separate business forms or duplicate validation/persistence.
- While a form is open or a save is pending/failed, the overlay remains a timer bubble.
- After a successful fare or cancellation local commit, the native service should automatically restore the full-width swipe bar and reflect the latest persisted state. Overlay restoration is presentation-only and must not affect the business commit result.
- If a form is dismissed without saving, restore the swipe bar when safe. If saving fails, keep the form and its values and leave the bubble visible.
- Physical Android testing is required for drag thresholds, docking, top-edge minimization, translucency, keyboard/IME, service lifecycle, and PWA/overlay synchronization.

## 7. Local persistence and lifecycle recovery

- Android SQLite is the sole authoritative live operational database shared by the PWA and native overlay.
- After process death, app crash, phone reboot, or an in-place app update, startup automatically restores the latest committed state from SQLite, including active workflow state, persisted timers, drafts, and history.
- Clear Data and uninstall/reinstall recovery are explicitly out of scope for the current build.
- Do not implement SAF folder selection, a local recovery vault, a preservation outbox, a second database, a recovery PIN/passphrase, or a manual restore workflow.
- Cloud backup and restoration will be addressed in a later phase. Until then, Clear Data or uninstall may permanently remove app-private operational records.
- Keep current work limited to robust SQLite transactions, integrity checks, additive migrations, and automatic startup restoration.

## 8. GPS and external integrations

- GPS is optional descriptive context, captured only at meaningful workflow transitions. No continuous tracking in the first release.
- GPS failure, denied permission, poor accuracy, or geocoding failure never blocks a valid operational action.
- Persist coordinates immediately inside the existing parent record. A shared manager later enriches the exact snapshot through a replaceable provider adapter; no separate queue/cache, historical backfill, polling, retry scheduler, persisted retry timestamp, or backoff is used. Failed snapshots remain pending until a later legitimate capture, connectivity, launch, or foreground trigger.
- External integrations are secondary adapters behind stable contracts, not dependencies of the core workflow.

## 9. Security and release

- Security failure paths remain fail-closed.
- Signing secrets, Dropbox OAuth secrets/tokens, and encryption keys must never be committed to the repository, exposed to client bundles/logs, or requested in chat.
- A signed APK update must preserve existing local data. Do not make uninstall/data clearing a normal acceptance step.
- CI, Android build, physical-device acceptance, backup/restore acceptance, and security acceptance are separate gates; passing one does not imply the others.
- The 2026-12-30 Delivery 4 authentication audit found no implemented app authentication, OPAQUE, PIN, ARK, device-enrollment, or Worker code. Those items were requirements only, not shipped capabilities.
- For the frozen single-owner backup scope, Dropbox OAuth is the sole user-facing identity/authorization step. Do not add a separate OPAQUE/PIN/ARK login or recovery system solely for backup. The earlier OPAQUE/PIN/ARK requirements are superseded for this scope; revisit only if a future product requirement needs identity independent of Dropbox.
- Delivery 4's centrally recoverable encryption keys are Worker-held, versioned secrets with a documented offline continuity/escrow procedure. The driver never manages keys. See [Cloud Backup Delivery 4](./CLOUD_BACKUP_DELIVERY_4.md).
- Delivery 4A uses one singleton SQLite-backed Durable Object inside the single Cloudflare Worker for atomic owner binding, one-time OAuth state/tickets, hashed app sessions, revocation, and the encrypted refresh-token envelope. No KV/D1 namespace or separate backup database is required.

## 10. Deferred capabilities

- Financial intelligence is deferred until operational records and data integrity are reliable.
- Multi-driver, multi-vehicle, fleet management, cloud sync, advanced analytics, predictive features, and recommendations are future capabilities.
- Predictive features must wait until sufficient trustworthy data exists.
- Do not implement deferred capabilities in the initial workflow merely because extension points exist.

## 11. Future data lifecycle and reset policy

- Every future module that persists data must declare its lifecycle and reset behaviour before implementation. The central data registry (or its future equivalent) is the authority for these classifications.
- The four lifecycle classes are **Protected**, **Operational**, **Historical**, and **Configurable**. A feature may contain multiple datasets with different classes; classification is per dataset/record type, not merely per feature.
- Driver profile, vehicle identity/details, active compliance obligations, active loans/repayment schedules, and active fixed/recurring expenses are expected to be Protected. Their lifecycle changes and completed financial activity may require separate Historical records.
- Day-to-day shifts, trips, fuel, fares, cancellations, and temporary workflow records are expected to be Operational, while any required audit/history records remain Historical.
- Backup snapshots are managed independently as Configurable data. An operational reset must not implicitly delete cloud snapshots, and snapshot deletion must not change local operational data.
- Routine operational reset must exclude Protected data and retain Historical data by default. Unknown or unclassified datasets fail closed and cannot be reset.
- Active fixed obligations remain available to break-even and profitability calculations independently of daily activity. Loan EMIs and fixed/recurring expenses continue according to their own effective dates and schedules, including non-working days; clearing operational records must not delete, pause, or reduce them.
- Preserve effective-dated changes and the history needed to explain prior financial calculations. Do not overwrite historical terms in a way that silently rewrites prior periods.
- See [Data Lifecycle, Retention, and Reset Policy](./DATA_LIFECYCLE_AND_RESET_POLICY.md) for the full future contract and required per-module design declaration.
- This is documentation only. It does not implement future Driver, Vehicle, Compliance, Loans, or Fixed Expenses modules and does not change the current app or reset behaviour.

## 12. Production and Development data isolation

- The existing SAM Travels Driver app and its real operational records are the Production environment. The phone remains the live source of truth; Dropbox remains a recovery-copy destination.
- Future development and testing must use a separately identifiable and installable Development/Testing app (Option A), with its own app identity, local database/storage, environment configuration, credentials, encryption material, and test backup destination.
- Development/Testing must never share Production live storage, Dropbox authorization, backup folders, or encryption keys. It must not write to, reset, restore over, or delete Production records or snapshots.
- Synthetic test data is the default. If realistic business data is necessary for testing, use only a deliberately created, minimized/sanitized, one-way sandbox copy with no write-back or synchronization path to Production.
- Future financial calculators and analytics must read Production source records without modifying them. Derived calculations, assumptions, scenarios, and cached results must be stored separately and retain enough provenance to explain them.
- Reset, restore, migration, and test-seeding operations must verify their target environment and fail closed when it is unknown or inconsistent. Production deletion is never an ordinary testing operation.
- The existing Clean Test Data function currently clears all registered operational datasets and deletes all backup snapshots in its configured Dropbox storage; it is not an isolated test reset. Do not use it in Production to prepare for testing. This documentation does not change that implementation.
- Every future environment, module, calculator, or test workflow must declare its environment, storage boundary, read/write permissions, derived-data location, backup configuration, reset/retention/restore impact, and fail-closed environment verification before implementation.
- See [Production and Development Data Isolation Policy](./PRODUCTION_AND_DEVELOPMENT_DATA_ISOLATION.md) for the full frozen contract.
- **Implementation status:** the isolation implementation is being delivered on a dedicated branch. Production identity and existing Production database names are preserved. The sandbox build uses a separate Android application ID, browser database name, Worker script/namespace, OAuth callback scheme, and environment-specific backup credentials. Cloudflare/Dropbox provisioning and end-to-end isolation verification remain release gates; do not treat this as deployed until those gates pass.

## 13. Android platform backup policy

- Android/Google Auto Backup and device-transfer backup are disabled for SAM
  Travels Driver.
- The local Android database and app-private workflow state remain the device
  source of truth; the central BackupEngine → Cloudflare Worker → encrypted
  Dropbox snapshot path is the one managed recovery system.
- Android manifest sets `allowBackup="false"` and references explicit legacy
  full-backup and Android 12+ data-extraction exclusion rules for app data.
- This does not disable the app's own Dropbox backup, restore, or Android
  Keystore-backed backup credentials.
- Reconsider only if a future recovery design explicitly requires Android-managed
  backup and can prevent conflicting restores.

## 14. Security and retention audit decisions

- Application-level local database encryption is deferred. Reassess against the
  actual device threat model and key-recovery design before implementation.
- Production Vite source maps are disabled. A targeted Pages Function returns
  HTTP 404 for all `/assets/*.map` paths, with `public/_routes.json` limiting
  Function execution to those requests. Post-deployment CI confirmed both
  previously exposed production URLs now return HTTP 404.
- Cloudflare Worker request rate limits are deployed separately for OAuth
  initiation/callback/completion and authenticated backup API routes. The
  production Worker version is
  `9eaa4a7d-c519-46e8-8e72-267001b1d328`. The built-in Workers Rate Limiting
  API is approximate per Cloudflare location, not a strict global quota.
- New browser operation receipts store SHA-256 payload digests rather than
  original command payloads. Native Android receipts already store digests.
- Operation receipt records are retained indefinitely for now. Do not age-prune
  receipts while pending/retried commands have no enforced maximum replay
  lifetime; deleting a receipt could allow a delayed retry to apply the same
  command twice. Revisit pruning only after a bounded retry horizon and pending
  command expiry contract exist.
- Reset records reset intent before local mutation, preventing scheduled backup
  from uploading a partially reset/empty state if the app is interrupted. Local
  reset and Dropbox deletion remain separate operations; retry and explicit
  verification are still required after partial failure.
- Backup package schema migration remains deferred.
