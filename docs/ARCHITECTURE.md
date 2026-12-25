# Architecture

## Direction

Sam Travels Driver is a small modular monolith. It has one business workflow and one authoritative set of rules, exposed through two presentation surfaces:

- Responsive Progressive Web App.
- Native Android floating overlay hosted by the Capacitor application.

The two surfaces must never own separate trip, fare, fuel, or shift records.

## Dependency direction

```text
PWA / Android Overlay
        |
        v
Application Use Cases
        |
        v
Domain Model and Rules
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

Dependencies point inward. Domain code does not import React, Capacitor, browser storage, or Android APIs. UI components do not call storage directly and do not calculate business results.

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

## Background work

GPS enrichment, geocoding, backup, and retryable secondary work must not invalidate a committed business transaction. A small durable task queue may be introduced when one of those capabilities is implemented.

## Android lifecycle

Android process lifetime is not guaranteed. The application must restore active shift/trip state from durable storage after process death or restart. A foreground service and notification may be used where Android policy and the feature require them, but uninterrupted execution is never assumed.

## Scope discipline

Do not introduce microservices, a message broker, full event sourcing, a separate live cloud database, continuous GPS tracking, financial intelligence, or fleet features in the initial driver release. Preserve extension points only where they protect a real boundary.
