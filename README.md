# Sam Travels – Driver Edition

A focused, offline-first driver operations app for Sam Travels. The initial product supports one driver and one vehicle, with a shared workflow across the Progressive Web App (PWA) and a native Android floating overlay.

## Product principles

- Build only the operational capabilities needed now; preserve clean extension points for later.
- Keep one authoritative workflow and persistence layer. The PWA and Android overlay are two interfaces to the same business state.
- Work reliably offline, preserve drafts, and recover active work after app or device interruption.
- Treat committed business records as authoritative; never infer that an operation succeeded from a UI state.
- Prefer a small modular monolith over microservices or speculative infrastructure.

## Initial workflow

1. Start a shift with an odometer reading.
2. Record and manage trip lifecycle events.
3. Submit fares and cancellations safely, with duplicate prevention.
4. Record fuel and odometer details.
5. Review a chronological timeline and history.
6. End a shift with validation and a summary.
7. Correct records safely with traceability and export data.

## Android overlay

The Android app includes a compact, draggable, Uber-style swipe bar for trip events. It can expand to the fare form and collapse after submission. It shares the same application rules, validation, workflow state, and persistence as the PWA; it must not create a parallel trip or fare system.

Android background execution is subject to operating-system and device-vendor limits. The app must therefore persist business state durably and restore active work after process death or device restart rather than relying on continuous process execution.

## Architecture

Use a modular monolith with clear boundaries:

- **Presentation:** responsive PWA and native Android overlay.
- **Application:** workflow use cases and operation coordination.
- **Domain:** business records, invariants, and validation.
- **Repository contracts:** interfaces used by application logic.
- **Infrastructure:** browser and Android persistence, platform adapters, export, backup, and diagnostics.

The UI must not access storage directly or own business calculations. Domain logic must not depend on React, Capacitor, or Android APIs. Use stable record identifiers, additive versioned migrations, transactional and idempotent writes, and traceable corrections.

## Reliability foundations

- Offline-first shifts, trips, fares, fuel, history, and drafts.
- Incremental draft persistence and restoration of active work.
- Transactional commits and idempotency for submissions.
- Clear handling of storage-full and write failures; never report success unless data is committed.
- Separate business timeline history from technical operation diagnostics.
- Preserve the previous usable database if migration or restore validation fails.
- Keep GPS snapshots optional and non-blocking; location failure must not invalidate a valid business transaction.
- Provide human-readable export and verified backup/recovery.

## Deliberately deferred

Financial intelligence, fleet/multi-driver support, continuous GPS tracking, cloud sync, predictive analytics, and recommendations are future capabilities—not part of the initial implementation. The operational workflow must remain independent so these can be added later without rewriting it.

## Development

The repository will establish a pinned, reproducible TypeScript/React/Vite/Capacitor toolchain, automated tests, browser build, and Android build through GitHub Actions. Implementation and release gates must verify the actual PWA/native integration and recovery behavior; a successful compile alone is not proof that the overlay works.

See the repository issues and implementation documentation as they are added for the current delivery plan.
