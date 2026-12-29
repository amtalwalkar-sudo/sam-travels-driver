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

## Delivery 2 extraction boundaries

The completed architecture-uncoupling slice keeps the modular monolith and its inward dependency direction:

- `DriverOperationReceipts` owns operation-receipt lookup, insert, digest, and receipt construction. The caller passes the already-active SQLite connection; the database facade still owns the transaction so the business record and receipt remain atomic.
- The Capacitor repository and overlay WebView repository remain separate transport adapters. Both satisfy `DriverStateRepository`; their asynchronous typed-plugin and JavaScript-interface JSON mechanics differ, so a common transport wrapper would obscure rather than remove coupling.
- `OverlayDraftStore` owns app-private fare/cancellation draft keys, restoration, synchronous persistence, and cleanup only after the engine confirms commit. `OverlayFormApp` merges rapid field edits into a ref-backed latest draft before calling the native bridge, preventing stale React closures from overwriting a newer field value. `OverlayGesturePolicy` owns pure threshold and geometry calculations. The Android service remains the lifecycle/composition owner for WindowManager, WebView, foreground service, and state/timer presentation.
- `FuelEntryForm` is controlled presentation. `FuelShortcut` retains orchestration and its calls to the application engine, location capability, business-time functions, and overlay controller.

These are responsibility boundaries, not new sources of business state. No database, schema, workflow, business-rule, or command-contract change accompanies the extraction.

## Delivery 4 boundary hardening

The Drive feature composition now owns the native overlay presentation boundary:

- `useDriveController` is the coordinator that imports the native overlay adapter and passes a narrow `restoreSwipeBarAfterFormSubmit` callback to the fare and cancellation action hooks.
- The fare/cancellation hooks do not import or invoke `OverlayControl`. They request restoration only after the Driver Operations Engine reports a successful durable commit.
- `restoreOverlayAfterCommittedAction` deliberately swallows overlay-presentation failures. A failed expand/restore must not turn an already committed fare or cancellation into a failed business operation.

Dependency direction is protected in two complementary ways:

- ESLint restrictions cover domain, application, shell/navigation/surface composition, and feature boundaries.
- `src/architecture/dependencyBoundaries.test.ts` parses and resolves the actual production TypeScript dependency graph. It covers relative and configured alias imports, type-only and re-export imports, import types and dynamic imports, excludes test fixtures from the production graph, and contains both prohibited-dependency and allowed-contract controls.

The application composition root connects feature registrations to the generic navigation and surface composition contracts. The shell and navigation modules remain independent of feature internals.

The shared `DriverStateRepository` contract and `driverOperations` instance were reviewed through the active feature paths. The engine is constructed once with the platform-selected repository adapter and remains the common application-facing operational authority. The contract covers the currently implemented shift, trip, fare, cancellation, fuel, timeline, and correction operations. No concrete coupling or testability defect justified splitting the contract or creating additional engine instances; both remain unchanged.

This delivery changes dependency ownership and regression protection only. It does not change business rules, command identity, idempotency, transaction ownership, database schema or identity, or the accepted driver workflow.

## Business record rules

- Assign stable UUIDs to records and operation IDs to submitted commands.
- Create and display business event timestamps in Asia/Kolkata (IST, UTC+05:30), independent of device timezone. Persist offset-aware timestamps and compare parsed instants rather than raw timestamp strings.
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

## Local persistence and lifecycle recovery

Android SQLite remains the sole authoritative operational database. On process recreation, crash recovery, phone reboot, or an in-place app update, the application reopens the existing database and reconstructs the latest committed workflow state, timers, drafts, and history. Persisted timestamps—not process lifetime—drive elapsed timers.

Do not add a second live database, app-independent SAF recovery vault, preservation outbox, or local Clear Data/reinstall recovery mechanism. Clear Data and uninstall/reinstall recovery are explicitly deferred to a future cloud-backup phase. Until that phase is implemented, Android app-private data clearing or uninstall may permanently remove local records.

Keep this implementation deliberately small: reliable SQLite transactions, additive migrations, integrity checks, and deterministic startup restoration. Android process or foreground-service survival must never be assumed.

## Background work

GPS enrichment, geocoding, and retryable integrations must not invalidate a committed business transaction. Failed geocoding remains pending and is reconsidered only on later legitimate capture, connectivity, launch, or foreground triggers; there is no polling scheduler or persisted retry timer.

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

## GPS address enrichment — approved additive boundary

Reverse geocoding enriches existing point-in-time GPS snapshots; it is not a new GPS subsystem or a business workflow.

Existing GPS capture creates and saves the original coordinates, accuracy, and capture timestamp without waiting for a network request. A stable snapshot ID and optional provider-independent address metadata associate the enrichment result with that exact capture.

A single shared Address Enrichment Manager reads bounded pending snapshots through repository contracts and delegates coordinate-to-address conversion to a replaceable provider adapter. Geoapify is the initial adapter only. No domain type, GPS capture function, repository consumer, or UI component depends on Geoapify response fields or endpoints.

The manager updates only address metadata on the exact snapshot. Android continues to use the existing SQLite database and PWA continues to use the existing IndexedDB database. No second database, outbox table, or geocoding-specific queue is introduced. Existing business transaction and idempotency paths are not reused for enrichment updates.

Connectivity and lifecycle events are hints to inspect pending work: Capacitor Network events on Android, browser online/offline events on PWA, plus application startup/foreground and newly saved snapshots. No periodic connectivity polling, retry scheduler, persisted retry timestamp, exponential backoff, or permanent background service is allowed. A failed request remains pending and must not immediately self-retry.

The provider receives only coordinates and necessary request parameters. Driver identity and shift/trip/fuel/fare/cancellation details are not sent. Any client-side Geoapify key is public, not secret; use a dedicated restricted key where supported and monitor quota/usage.

Address results are optional presentation metadata. Original coordinates remain authoritative and visible as fallback. UI displays the frozen two-line address format and reacts to persisted updates without reopening the record. Poor GPS accuracy must not be presented as exact street-level certainty. Provider-specific attribution is stored as generic address metadata and rendered without provider-specific UI dependencies. See [Reverse Geocoded GPS Addresses](./REVERSE_GEOCODING.md) for key configuration, restrictions, and provider replacement.

## GPS reverse-geocoded address enrichment

Address enrichment is a secondary application capability around existing GPS snapshots. The shared `AddressEnrichmentManager` depends on a provider-independent reverse-geocoding contract and the existing platform repositories. Geoapify is composed as the initial adapter in `src/app/addressEnrichment.ts`; provider response types and endpoint details stay in `src/infrastructure/geocoding`.

The manager uses bounded result batches (12 per batch, concurrency 3, maximum 60 per trigger), exact snapshot IDs, and narrow address-only repository updates. Android uses Capacitor Network events; PWA uses browser online/offline events. App launch and foreground return are additional triggers. Actual geocoding requests are the provider reachability check—there is no separate ping, periodic polling, retry scheduler, persistent retry timestamp, or permanent background service.

The domain stores only normalized address lines, optional full address, optional match distance, and generic attribution items. Attribution is stored with each resolved address so Timeline renders it without depending on Geoapify. The UI uses the same two-line format everywhere: primary road/locality/place and secondary neighbourhood/city, with coordinates retained as fallback and full address in details.

PWA reuses existing IndexedDB stores without a schema-version change. Android SQLite schema v14 added nullable `fuel_entries.location_snapshot_json`; schema v15 adds `cancellations.pickup_location_json` for atomically transferred pickup-start snapshots. Existing shift/trip/cancellation JSON columns are reused. No historical backfill or separate geocoding table is introduced. See [Reverse Geocoded GPS Addresses](./REVERSE_GEOCODING.md) and [Offline and Persistence](./OFFLINE_AND_PERSISTENCE.md) for configuration and persistence details.
