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
        +-- Browser persistence
        +-- Android persistence
        +-- Platform capabilities
        +-- Export and backup
```

Dependencies point inward. Domain code does not import React, Capacitor, browser storage, or Android APIs. UI components do not call storage directly and do not calculate business results.

## Platform persistence

The browser and Android platforms may require different storage adapters, but both implement the same repository contracts and preserve the same domain invariants. The native overlay communicates with the shared application layer through a narrow, versioned bridge. The bridge is not a second business-logic implementation.

The exact Android persistence adapter will be selected and tested during the first native vertical slice. It must support transactional writes, migrations, recovery, and durable records.

## Business record rules

- Assign stable UUIDs to records.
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

Android process lifetime is not guaranteed. The application must restore active shift/trip state from durable storage after process death or restart. A foreground service and notification may be used where Android policy and the feature require them, but continuous execution is never assumed.

## Scope discipline

Do not introduce microservices, a message broker, full event sourcing, a separate live cloud database, continuous GPS tracking, financial intelligence, or fleet features in the initial driver release. Preserve extension points only where they protect a real boundary.
