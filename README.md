# Sam Travels – Driver Edition

A focused, offline-first driver operations app for Sam Travels. The initial product supports one driver and one vehicle, with a shared workflow across the Progressive Web App (PWA) and a native Android floating overlay.

## Product principles

- Build only the operational capabilities needed now; preserve clean extension points for later.
- Keep one authoritative workflow and persistence layer. The PWA and Android overlay are two interfaces to the same business state.
- Work reliably offline, preserve drafts, and recover active work after app or device interruption.
- Treat committed business records as authoritative; never infer that an operation succeeded from a UI state.
- Prefer a small modular monolith over microservices or speculative infrastructure.

## Initial workflow

1. Start a shift with a deliberately confirmed starting odometer.
2. Follow Going to Pickup → At Pickup → Passenger Trip.
3. Submit fare or cancellation through the contextual form.
4. Record CNG fuel and odometer details.
5. Review the chronological operational timeline and correct eligible records.
6. End a shift from Idle with a validated closing odometer.

## Android overlay

The Android app includes a full-width, draggable, state-aware swipe bar and a minimizable timer bubble. Fare and cancellation use the same shared React form components and Driver Operations Engine as the PWA; the overlay renders those components in its own form surface rather than creating separate business forms or rules. The overlay has no Fuel shortcut.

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
- Keep business records local-first and provide traceable corrections; backup/recovery remains a separately gated capability.

## Deliberately deferred

Financial intelligence, fleet/multi-driver support, continuous GPS tracking, cloud sync, predictive analytics, and recommendations are future capabilities—not part of the initial implementation. The operational workflow must remain independent so these can be added later without rewriting it.

## Current verification checkpoint — 2026-12-27

- Latest application commit covered by software verification: `03342a327936`.
- PWA CI and Android Build workflows passed on that exact commit.
- Android instrumentation reported 4/4 tests passing, including fare submission with the keyboard open, fare draft recovery, zero-fee cancellation, and database migration coverage.
- These are software/CI results only. Physical Android acceptance of overlay gestures/lifecycle, shift ending/recovery, GPS, and fuel behavior is still outstanding.
- PR #42 remains open. A green CI run is not a release-readiness or physical-device claim.

See [the delivery roadmap](./docs/ROADMAP.md), [decision register](./docs/DECISION_REGISTER.md), and [driver workflow](./docs/DRIVER_WORKFLOW.md) for authoritative behavior and remaining gates.
