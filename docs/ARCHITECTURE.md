# Architecture

## Direction

Sam Travels Driver is a small modular monolith. It has one central **Driver Operations Engine** and one authoritative set of operational rules, exposed through two presentation surfaces:

- Responsive Progressive Web App.
- Native Android floating overlay hosted by the Capacitor application.

The Driver Operations Engine is the single authority for operational state transitions, business rules, validation, operational calculations, transaction handling, idempotency, and recovery. The PWA and overlay are interfaces to that engine, not independent operational systems.

The future Financial Intelligence Engine is separate. It consumes operational records through stable contracts and is never a dependency of core driver workflows.

## Dependency direction

```text
PWA / Android Overlay
        |
        v
Driver Operations Engine
(Application Use Cases + Domain Rules)
        |
        v
Repository Contracts
        |
        v
Infrastructure Adapters
        |
        +-- Browser IndexedDB
        +-- Android SQLite coordinator
        +-- Platform capabilities
        +-- Export and backup
```

Dependencies point inward. Domain code does not import React, Capacitor, browser storage, or Android APIs. UI components do not call storage directly and do not calculate business results. Operational writes pass through the engine's application use cases and repository boundaries.

## Driver Operations Engine responsibilities

The engine owns the operational rules and workflows for:

- Shift lifecycle and odometer validation.
- Trip lifecycle, trip events, completion, cancellation, and interrupted states.
- Fare submission and duplicate prevention.
- Fuel entries and odometer-linked operational records.
- Timeline/history projections and operational summaries.
- Safe corrections, durable commits, and recovery of unfinished work.

These capabilities are introduced incrementally as their product workflows are implemented. The engine is a focused architectural boundary inside the modular monolith, not a separate service or a reason to build speculative infrastructure.

## Offline-first persistence

The device-local database is the primary source of truth. Core driver workflows must complete without internet access; network availability is never a precondition for a business operation.

- Browser/PWA uses IndexedDB through the repository contracts.
- Capacitor Android uses one native SQLite database and coordinator. The WebView accesses it through a narrow, versioned Capacitor bridge.
- The Android floating overlay uses that same native coordinator and database. It must not open a second database or implement a competing record workflow.
- Both platforms implement the same application-facing contracts and domain invariants.
- Every business write is transactional and idempotent by a stable operation ID. A successful UI result requires a durable local write receipt.

See [Offline and Persistence](./OFFLINE_AND_PERSISTENCE.md) for the full rules and verification requirements.

## Business record rules

- Assign stable UUIDs to records and operation IDs to submitted commands.
- Store event timestamps in UTC and retain the relevant local timezone context for display and interpretation.
- Keep event time distinct from record creation time.
- Use additive, versioned schema migrations.
- Preserve historical records; corrections must be traceable.
- Use transactional, idempotent writes for business submissions.
- A screen transition or optimistic UI update is not proof of a committed operation.
- Storage failure must be visible and must never be reported as success.

## Operational history and diagnostics

The driver timeline is business history: shifts, trips, fares, cancellations, fuel, and corrections.

A small technical operation journal is separate. It records processing and recovery facts needed to diagnose interrupted writes. This is not full event sourcing.

## Relationship to financial intelligence

The Driver Operations Engine records what happened operationally. A future Financial Intelligence Engine interprets those records for financial reporting, including operating profitability, cash flow, and ownership economics. Financial calculations do not belong in driver screens or operational workflow rules, and the operational engine must remain usable if the financial engine is absent or unavailable.

## Automatic local state preservation

The Android SQLite database remains the only live operational database. A user-selected SAF folder provides an independent recovery vault, not a second live database. Business transactions commit SQLite state, operation receipt, and a durable preservation-outbox item atomically. A retryable writer maintains append-only, checksummed recovery records and periodic consistent snapshots outside the driver's transaction path. Startup trusts a healthy primary database; it consults the vault only when the primary is missing or invalid, and only stages a validated compatible generation before switching. It must never overwrite a healthy newer database with an older recovery generation.

The vault is local-first and does not require cloud connectivity or a daily schedule. SAF permission revocation after Clear Data/reinstall is possible; folder reselection may be required. Encryption must use a recovery-key design that does not depend solely on Android Keystore. See [Automatic Local State Preservation and Recovery](./LOCAL_STATE_RECOVERY.md).

## Background work

GPS enrichment, geocoding, local-vault preservation, and retryable integrations must not invalidate a committed business transaction. Preservation work is durably queued in the same SQLite transaction as the business operation and retried independently.

## Android lifecycle

Android process lifetime is not guaranteed. The application must restore active shift/trip state from durable storage after process death, reboot, or app update. Correctness must not depend on a foreground service surviving. Android may stop processes; the app must recover from persisted state when launched again.

## Scope discipline

Do not introduce microservices, a message broker, full event sourcing, a separate live cloud database, continuous GPS tracking, financial intelligence, or fleet features in the initial driver release. Preserve extension points only where they protect a real boundary.

## Modular, composable, and rearrangeable UI

The binding implementation rules are in [Surface Composition Contract](./SURFACE_COMPOSITION_CONTRACT.md), [App Shell Composition Contract](./APP_SHELL_COMPOSITION_CONTRACT.md), [Navigation Registry Contract](./NAVIGATION_REGISTRY_CONTRACT.md), [UI Architecture Implementation Contract](./UI_ARCHITECTURE_IMPLEMENTATION_CONTRACT.md), and [UI Architecture Verification Contract](./UI_ARCHITECTURE_VERIFICATION_CONTRACT.md). These documents define the implementation boundaries and evidence required for future screen and shell changes.

The UI is composed from independently responsible feature components inside a shared application shell. The shell owns cross-cutting presentation concerns such as global header actions, navigation hosting, theme, safe-area handling, and layout coordination; it does not own feature business rules.

- Screens are compositions of feature components, not monolithic implementations.
- Each component has a clear responsibility and communicates through explicit props, typed contracts, or application-facing use cases. Components must not reach into another feature's internal state, storage, or implementation.
- Feature modules should be independently developable, testable, extendable, and replaceable where practical.
- Use a responsive layout system so adding, removing, reordering, or resizing a component causes the remaining content to reflow naturally across supported screen sizes.
- Provide developer-controlled composition/configuration from the beginning. Do not reserve visible empty placeholders for speculative future features.
- Keep future user-driven drag-and-drop customization as a possible later capability, not a requirement to implement prematurely. If introduced, it may allow authorized users to reorder, resize, show, or hide eligible widgets.
- Preserve a protected hierarchy: current driver state and the primary operational action must remain prominent and must not be accidentally hidden or displaced by optional widgets or customization.
- Navigation destinations are registered/configured independently of their feature implementations. Initial destinations may include Drive, Timeline, Performance, and Admin; Fuel remains available through a persistent global header shortcut. Future destinations must be addable, removable, reorderable, and permission-aware without rewriting the application shell.
- If destinations exceed comfortable bottom-navigation capacity, use a deliberate overflow/More pattern rather than overcrowding the navigation.
- The PWA and Android overlay share the same design language and operational state, while each surface may compose an appropriate layout for its available space.

This is practical modularity, not a mandate for a plugin framework or speculative infrastructure. Preserve the modular-monolith architecture and existing dependency direction. The Driver Operations Engine remains authoritative; presentation composition never becomes a second source of business rules or state.
