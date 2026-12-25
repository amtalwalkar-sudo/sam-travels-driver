# Product and engineering decisions

This file records decisions that affect product behavior or architecture. New decisions should be added with date, context, decision, and consequences.

## Confirmed direction

### Product scope

- Initial target is one driver and one vehicle.
- The initial product focuses on shift, trip, fare/cancellation, fuel, odometer, timeline/history, offline operation, drafts, recovery, and export.
- The project is independent; do not carry forward old implementation or technical debt.
- Build only current operational needs, while preserving sound extension points.

### Shared PWA and Android workflow

- PWA and native Android overlay are both first-release requirements.
- Both surfaces use the same authoritative workflow state, business rules, validation, calculations, and submissions.
- The overlay is a compact, draggable, Uber-style swipe bar with swipeable trip events. It expands to the fare form and collapses after successful submission.
- The overlay is not a second application or a separate trip-record system.
- Capacitor hosts the primary web application; Kotlin/native Android code handles platform-specific overlay and lifecycle integration.
- Android may stop app processes. Durable state and restoration are required; uninterrupted process lifetime is not promised.

### Central Driver Operations Engine

- Establish a central **Driver Operations Engine** as the single authority for all operational workflows and transactions.
- It owns operational state transitions, business rules, validation, operational calculations, transaction coordination, idempotency, and recovery for shifts, trips, trip events, fares, cancellations, fuel, odometer records, timeline/history, and corrections.
- The PWA and native Android overlay are presentation surfaces. They must invoke the same application use cases and must not implement competing business rules, calculations, validation, or direct business-record writes.
- All operational writes pass through the engine and its application/repository boundaries. Both interfaces observe the same authoritative persisted state.
- The engine is offline-first. Network availability must never be required to execute or commit a core driver operation.
- Keep the engine a focused part of the modular monolith; do not turn it into a separate service or introduce speculative infrastructure.

### Central Backup and Recovery Engine

- Establish a central **Backup and Recovery Engine** as a foundational component, independent from the Driver Operations Engine and the future Financial Intelligence Engine.
- It owns backup scheduling, encrypted backup creation, Dropbox transfer, verification, retention of multiple verified generations, recovery authentication, restore validation, staged database replacement, and backup health/history/diagnostics.
- Daily automatic backup is enabled by default. Appropriate important-change backups and a manual Backup Now action are also supported.
- If the device is offline, preserve a durable pending backup task and upload when connectivity returns. Use bounded retries and avoid duplicate work.
- Backup covers the complete application dataset, including driver and vehicle profiles, operational records, drafts, settings, and the metadata required to validate and restore the database.
- Backup and restore failures must never block offline driver operations.
- Never mark an upload successful before verification. Never replace the last verified backup with an incomplete or failed generation.
- Restore must validate integrity, decryption, and schema compatibility before replacing local data. Stage and health-check the restored database; preserve the current usable database if any step fails.
- Reinstallation should automatically offer the latest verified backup recovery path, authenticate with the six-digit recovery PIN, and restore the previous working environment without asking the driver to recreate recoverable information.
- If no verified backup is available, proceed with fresh setup and clearly explain that records created since the last successful backup may be unavailable.
- Dropbox is a backup/recovery destination, not a live cloud database. The local device database remains the source of truth.

### Installation, recovery, and readiness

- Startup identifies whether the app is opening for the first time, normally, after an app update, after reinstallation, or after backup restoration.
- Startup checks declared input-data prerequisites and Android permissions/capabilities rather than scattering hardcoded checks across screens.
- Essential missing information is guided through setup. Non-essential permissions and optional services remain non-blocking.
- The readiness manager is an orchestration component, not another central business engine.
- No vehicle or driver profile fields are mandatory yet. Future requirements must be addable through the readiness checks without redesigning startup.
- Restore locally persisted active shifts, trips, state timers, and drafts. Never infer completion from app closure or process death.

### Architecture

- Use a modular monolith, not microservices.
- Keep presentation, application, domain, repository contracts, and infrastructure separate.
- UI does not access the database directly or own business calculations.
- Domain does not depend on React, Capacitor, or Android.
- Use stable identifiers, additive migrations, transactional/idempotent writes, and traceable corrections.
- Use a small technical operation journal, not full event sourcing.
- Secondary work such as GPS enrichment, geocoding, and backup must not invalidate committed business operations.
- Keep the future Financial Intelligence Engine separate. It consumes operational records through stable contracts and must never be required for driver operations to function.

### Reliability and privacy

- The product is offline-first: all core driver operations must work without internet. Local device storage is the primary source of truth.
- The browser/PWA uses IndexedDB. The Capacitor Android app and native overlay share one Android SQLite database/coordinator.
- Every business submission uses a stable operation ID and an atomic local transaction. Repeated operation IDs must not create duplicate records.
- A submission is shown as successful only after durable local commit confirmation.
- Drafts are persisted incrementally.
- Distinguish event time from record creation time; store UTC internally and preserve local timezone context.
- Storage failure must be explicit; never claim a write succeeded unless it committed.
- Preserve the current usable database if migration or restore validation fails.
- GPS snapshots are optional and non-blocking initially; location failure must not invalidate a business operation.
- Backup recovery uses a six-digit PIN; there is no separate manually remembered recovery key and no app PIN.
- Local app data may be lost on uninstall; recovery depends on the last verified backup.
- Distributable Android builds must use a stable, protected signing key and increasing version codes. Do not place a private signing key in the public repository.

### Confirmed driver workflow (2026-12-25)

- The PWA is the control centre for shift start/end. The native Android overlay appears only after a successful PWA shift start and closes after a successful PWA shift end.
- Starting odometer is mandatory. From the second shift onward, prefill the previous shift's closing odometer, but require the driver to explicitly confirm or edit it before starting.
- Closing odometer is mandatory. Show the starting odometer as a sanity-check reference and reject a closing value below the starting value.
- The driver has three operational states: Going to Pickup, Start Trip (passenger onboard / ride in progress), and the End Trip completion action. State timers display HH:MM:SS.
- Going to Pickup measures the journey from the garage at shift start or from the previous completed/cancelled attempt to the next pickup.
- Start Trip begins only when the passenger has boarded. Its timer measures the passenger ride until End Trip.
- Cancellation is available from Going to Pickup after reaching pickup and before the passenger ride starts. The driver selects Driver Cancellation or Passenger Cancellation and enters a required cancellation fee; zero is allowed. Successful cancellation returns to Going to Pickup with a fresh timer.
- End Trip records the ride end and opens a fare form. Fare is mandatory; toll and parking are optional. Successful local submission returns to Going to Pickup with a fresh timer.
- Shift end is PWA-only and is allowed only in Going to Pickup after required work is resolved. It is prohibited during a passenger ride.
- Each operational state timer derives from persisted state-entry timestamps and continues through minimize/reopen/process recreation. Shift start/end timestamps are recorded, but no shift timer is displayed.
- The overlay supports an Uber-style swipe bar in both PWA and Android. It can be dragged to dock left/right; dragging beyond the top screen edge minimizes it into an edge bubble. The bubble displays the current state timer and tapping it restores the overlay.
- Capture a non-blocking GPS snapshot at meaningful state transitions, including shift/initial leg start, pickup/start, trip end, and cancellation. Save coordinates and metadata locally immediately.
- Reverse geocode saved coordinates to locality and state when connectivity is available. Offline work is held in a durable, connectivity-aware queue with bounded retries/backoff; no continuous GPS polling, repeated wakeups, or battery-draining polling. Geocoding failure never blocks or rolls back an operational event.
- The detailed workflow, transitions, timer semantics, GPS policy, offline/recovery rules, and acceptance checks are maintained in [DRIVER_WORKFLOW.md](./DRIVER_WORKFLOW.md).

### Future financial design

- Future financial reporting has three separate views: operating profitability, cash flow, and complete ownership economics including loan obligations and depreciation.
- These are not part of initial implementation.
- No gross-revenue Tax Reserve sub-account is included unless explicitly requested later.

### Deferred capabilities

- Multi-vehicle, multi-driver, fleet management, continuous GPS, live cloud sync, advanced reports, predictive analytics, machine learning, recommendations, and financial intelligence are deferred.
- Do not add speculative technologies or duplicate backup systems.

## Decisions to revisit only when the relevant stage begins

- Exact data fields required for the first driver and vehicle profiles.
- Android foreground-service behavior and overlay permission onboarding.
- Per-event GPS snapshot policy and user-facing permission copy.
- Backup retention count and exact important-change trigger policy.
- Final visual design and interaction thresholds for the swipe bar.


### Modular, rearrangeable UI and navigation (2026-12-25)

- The user interface must be modular and composable, with independently responsible components and feature modules connected through explicit contracts.
- Apply uncoupling both within components and between features. A screen composes components; it must not own their business rules or depend on other features' internal implementations.
- Adopt a responsive layout/composition system: adding, removing, reordering, or resizing a component should automatically reflow the rest of the screen without requiring unrelated components or screens to be rewritten.
- Support developer-level rearrangement/configuration from the start. Do not leave visible empty space for future targets or other unknown features; use extensible composition regions and add components when needed.
- Future user-driven drag-and-drop customization (reordering, resizing, showing/hiding eligible widgets) is a possible later capability. Do not implement it prematurely.
- Protect the driver workflow hierarchy: current operational state and primary swipe action remain prominent and cannot be accidentally hidden by optional content or future customization.
- Use a configurable navigation registry rather than hard-coded navigation coupling. Drive, Timeline, Performance, Admin, and future destinations should be independently registerable and permission-aware. Fuel must also remain accessible through a persistent global header shortcut regardless of the current destination or driver state.
- Adapt navigation if destinations grow; do not overcrowd the bottom bar.
- Keep this architecture practical and avoid speculative plugin frameworks. Preserve offline-first operation, the shared Driver Operations Engine, and the existing modular-monolith dependency boundaries.
- The detailed UI composition and navigation principles are documented in [ARCHITECTURE.md](./ARCHITECTURE.md), under “Modular, composable, and rearrangeable UI”.
