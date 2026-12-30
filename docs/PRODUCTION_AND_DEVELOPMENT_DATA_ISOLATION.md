# Production and Development Data Isolation Policy

Status: approved; repository implementation is being introduced. Cloudflare and Dropbox provisioning remain external setup gates.
Approved: 2026-12-30.
Applies to: SAM Travels – Driver Edition and all future development, testing, financial, and analytics capabilities.

## 1. Decision

The existing SAM Travels Driver app and its persisted records are the **Production environment**. They contain real business operations and must be protected from development and testing activity.

Future development and testing must use a **separate Development/Testing app installation** (Option A), not a testing mode inside the Production app.

The isolation contract is frozen. The implementation branch introduces a separately installable Android sandbox build, a separate browser database namespace, environment identity checks, and a separate Worker environment. It does not migrate or modify Production records. External Cloudflare Pages/Workers and Dropbox provisioning must be completed before the sandbox is considered operational.

## 2. Production environment

Production owns the actual business dataset collected through the Driver UI, including shifts, trips, fares, cancellations, fuel entries, corrections, operational history, and related records.

Production requirements:

- The phone's local database remains the source of truth for live operational records.
- Dropbox remains a recovery-copy destination, not a live operational database.
- Production app identity, application storage/database, backup destination, authorization, and encryption configuration must remain distinct from every non-production environment.
- Development and test code must never write to, reset, restore over, or delete Production records or Production backup snapshots.
- Production data must not be used as a test fixture in place. No test, migration experiment, calculator preview, or development utility may mutate source operational records.
- Production updates and migrations require their own compatibility, backup/recovery, and acceptance safeguards. A development test passing is not permission to experiment against Production.

## 3. Development and Testing environment

The Development/Testing build must be separately identifiable and installable alongside Production. The repository now defines a sandbox Android build target; it is not operational until CI and external service provisioning pass.

Before it is used, it must have:

- A distinct application/package identity and visible Development or Testing environment label.
- Its own local database and storage namespace, with no shared live database files or identifiers that can cause cross-environment writes.
- Separate environment configuration, API endpoints, credentials, tokens, and encryption material.
- A separate test backup destination and authorization, if cloud backup is needed. It must never use Production Dropbox credentials, folders, tokens, or encryption keys.
- Reset and seed operations restricted to the non-production environment, with explicit environment checks that fail closed if the environment cannot be established.

A Development/Testing build must not silently become Production or attach itself to Production storage or backup services.

## 4. Test data

Use synthetic data by default. Test fixtures should cover ordinary, boundary, error, and historical scenarios without requiring live business records.

When testing calculations against realistic business patterns genuinely requires real operational examples:

- Create a deliberate, controlled copy for the sandbox; never point test code at the live Production database.
- Minimize or sanitize personal and identifying information where it is not needed.
- Import the copy into isolated test storage as a one-way operation.
- Do not establish a sync path, shared credentials, or write-back path from the sandbox to Production.
- Do not copy Production data to a third-party test service or cloud destination without explicit authorization and an appropriate data-handling decision.

The copied dataset is disposable test material, not another authoritative business record set.

## 5. Financial calculators and analytics

Future financial calculators, break-even tools, reports, and analytics must preserve the distinction between source records and derived results.

- Production operational records are source data. Calculator and analytics access to Production must be read-only.
- Calculations must not edit, normalize in place, delete, or silently backfill source operational records.
- Derived calculations, forecasts, assumptions, scenario inputs, and cached results must be stored separately from source operational records, with clear provenance and the calculation/version context needed to explain results.
- Development testing of calculators must use synthetic data or a controlled isolated copy, never direct write access to Production.
- Any future feature that needs to change a source record must use an explicit, validated business workflow with an auditable correction/history mechanism; it must not do so as a side effect of calculation.

## 6. Backup, restore, and reset boundaries

- Production backup and restore remain Production-only recovery operations. A test restore must target a sandbox and must never restore over Production.
- Development/Testing backup and restore must use only its own test destination and keys.
- Reset controls must identify and verify the target environment before acting. If environment identity is missing, ambiguous, or inconsistent, the operation must stop.
- A Production reset, data deletion, or snapshot deletion is never an ordinary testing action and requires a separately designed, explicit, reviewed business operation.
- Environment separation does not by itself make the existing reset function safe for Production.

**Current implementation warning:** the existing Clean Test Data / reset function was built to clear all currently registered operational datasets and delete all backup snapshots in its configured Dropbox storage while preserving connection configuration. It is not a selective test-data reset and does not provide a Production-versus-Development boundary. Do not use it in Production to prepare for testing or to protect real business records. Its implementation and availability are unchanged by this policy.

## 7. Required design declarations

Before any future environment, module, calculator, or test workflow is implemented, its design must state:

1. Which environment(s) it can run in.
2. Which database, storage namespace, and repository contracts it uses.
3. Whether it reads or writes source records, and the authorization boundary for each.
4. Where derived results and test fixtures are stored.
5. Which backup destination and encryption configuration apply.
6. What reset, retention, migration, and restore operations can affect its data.
7. How environment identity is verified and how unsafe cross-environment access fails closed.

This policy must be considered together with [Data Lifecycle, Retention, and Reset Policy](./DATA_LIFECYCLE_AND_RESET_POLICY.md). The lifecycle classification of each dataset remains independently required.

## 8. Explicitly out of scope now

This approval does not authorize or implement:

- A second app, build flavor, package ID, or installation.
- Database, repository, or storage changes.
- Production data export, copying, sanitization, or migration.
- Dropbox folders, apps, accounts, credentials, tokens, or key changes.
- Calculator, financial, reporting, or analytics functionality.
- Changes to current reset, backup, restore, or operational workflows.
- Deployment, release, or device-side actions.

No current Production records or backups are to be modified as part of recording this decision.


## 7. Implementation and provisioning status

The repository implementation is being prepared on a dedicated review branch. It preserves the existing Production IndexedDB name, Android application ID, Production Worker configuration, and Production Dropbox settings. The sandbox uses a distinct Android application ID, IndexedDB name, callback scheme, Worker script and Durable Object namespace. The app checks a Worker environment response header and refuses backup operations when the environment does not match the app build.

This does not provision Cloudflare or Dropbox automatically. Before the sandbox is used, a separate Test Worker build, Test Worker secrets, a separate Dropbox App Folder application, Pages Preview variables, and the Android CI Test Worker secret must be configured. See [Test / Production Isolation — Provisioning Checklist](./TEST_PRODUCTION_ISOLATION_SETUP.md).

The Production Worker must return 404 for the all-snapshot deletion route. The reset control is visible only in the Test build. These controls reduce accidental cross-environment deletion; final acceptance must still verify Production records and snapshots remain unchanged.
