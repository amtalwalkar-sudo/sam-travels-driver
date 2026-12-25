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

### Architecture

- Use a modular monolith, not microservices.
- Keep presentation, application, domain, repository contracts, and infrastructure separate.
- UI does not access the database directly or own business calculations.
- Domain does not depend on React, Capacitor, or Android.
- Use stable identifiers, additive migrations, transactional/idempotent writes, and traceable corrections.
- Use a small technical operation journal, not full event sourcing.
- Secondary work such as GPS enrichment and backup must not invalidate committed business operations.

### Reliability and privacy

- The product is offline-first: all core driver operations must work without internet. Local device storage is the primary source of truth.
- The browser/PWA uses IndexedDB. The Capacitor Android app and native overlay share one Android SQLite database/coordinator.
- Every business submission uses a stable operation ID and an atomic local transaction. Repeated operation IDs must not create duplicate records.
- A submission is shown as successful only after durable local commit confirmation.
- Drafts are persisted incrementally.
- Distinguish event time from record creation time; store UTC internally and preserve local timezone context.
- App/process death or phone restart must not automatically end a shift or trip.
- Storage failure must be explicit; never claim a write succeeded unless it committed.
- Preserve the current usable database if migration or restore validation fails.
- GPS snapshots are optional and non-blocking initially; location failure must not invalidate a business operation.
- Dropbox is a backup/recovery destination, not a live database.
- Backup recovery uses a six-digit PIN; there is no separate manually remembered recovery key and no app PIN.
- Local app data may be lost on uninstall; recovery depends on the last verified backup.

### Future financial design

- Future financial reporting has three separate views: operating profitability, cash flow, and complete ownership economics including loan obligations and depreciation.
- These are not part of initial implementation.
- No gross-revenue Tax Reserve sub-account is included unless explicitly requested later.

### Deferred capabilities

- Multi-vehicle, multi-driver, fleet management, continuous GPS, cloud sync, advanced reports, predictive analytics, machine learning, recommendations, and financial intelligence are deferred.
- Do not add speculative technologies or duplicate backup systems.

## Decisions to revisit only when the relevant stage begins

- Android foreground-service behavior and overlay permission onboarding.
- Per-event GPS snapshot policy and user-facing permission copy.
- Backup schedule and retention defaults.
- Final visual design and interaction thresholds for the swipe bar.
