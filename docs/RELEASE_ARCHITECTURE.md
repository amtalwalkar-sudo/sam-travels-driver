# Sam Travels Release Architecture (Frozen)

**Status:** Updated and approved 2027-01-02.
**Applies to:** Application code, backend/API, database, Android packaging, UI/UX, integrations, CI/CD, deployments, backups and operational configuration.

This document is authoritative. Read it before every relevant change. Do not copy an older branch/deployment pattern without reconciling it with this decision.

## 1. Governing model: one source branch, two isolated pipelines

- `main` is the **only long-lived source branch** and the authoritative integration point.
- Feature, repair and release-candidate work uses short-lived branches and reviewed pull requests into `main`.
- Test and Production are independent build/deployment targets selected by explicit pipeline configuration. They do not require separate long-lived source branches.
- A change merged into `main` may build and validate both environments from the same source commit.
- Test deployment/acceptance is automatic where safe. Production deployment is separately approval-gated and must use the exact source commit accepted in Test.
- Do not create or retain permanent `environment/*` branches as part of the target model. Existing environment branches are legacy inputs to audit and reconcile, not deployment authorities.
- Do not change Cloudflare Pages/Workers settings while implementing the GitHub-side model. First make GitHub build, validation and artifact provenance coherent; then inspect the existing Cloudflare arrangement and adapt to it with one consolidated change plan, only if necessary.

Code is shared. Environment identity, data, credentials, services, storage and deployment targets are not.

## 2. Complete Test / Production isolation

Test and Production must be separate end-to-end. Separate APK package names alone are insufficient.

| Boundary               | Test                                      | Production                                     |
| ---------------------- | ----------------------------------------- | ---------------------------------------------- |
| Android application ID | `com.samtravels.driver.test`              | `com.samtravels.driver`                        |
| APK signing            | Dedicated persistent Test key/certificate | Separate persistent Production key/certificate |
| Database               | Dedicated Test database/project           | Dedicated Production database/project          |
| Backend/API            | Test endpoints and services               | Production endpoints and services              |
| Authentication         | Test users and credentials                | Live users and credentials                     |
| File storage/uploads   | Test bucket/container and policy          | Production bucket/container and policy         |
| Backups/recovery       | Test destination and restore process      | Production destination and restore process     |
| Push notifications     | Test app/configuration and targets        | Production app/configuration and targets       |
| External integrations  | Test credentials/configuration            | Production credentials/configuration           |
| Analytics/telemetry    | Test project and data                     | Production project and data                    |
| Secrets and CI/CD      | Test-only secrets and targets             | Production-only secrets and targets            |

Requirements:

1. No Test client, credential, service identity or workflow may read, mutate, delete, overwrite or restore Production data.
2. No Production client or workflow may use Test data, credentials or services.
3. Enforce separation in backend authorization and infrastructure policy, not merely in client variables or UI.
4. Never commit secrets or expose them in APK resources, logs or documentation.
5. Fail closed if environment identity or required environment configuration is missing.
6. Test destructive operations and backup/restore only against Test resources.
7. Cross-environment data movement requires explicit design, authorization and audit; it is not ordinary release promotion.

## 3. Android identity and update continuity

- Test package ID remains `com.samtravels.driver.test`; Production remains `com.samtravels.driver`.
- Never share Test and Production signing keys/certificates.
- Keep each signing identity stable. Increment that environment's Android `versionCode` for every release so updates install in place.
- Never uninstall, clear app data, rotate a key or change an application ID as a workaround. Diagnose identity/update failures first.
- Test and Production may be installed side-by-side.

## 4. Feature development and promotion

1. Create a short-lived feature/repair branch from the approved `main` baseline.
2. Implement the complete change, including UI/UX, design tokens, navigation, app shell, client logic, backend, schema/migrations, integrations, Android behavior, tests and operational configuration as applicable.
3. Review and run relevant automated checks. Merge into `main` only when the integration is coherent and checks pass.
4. From the resulting `main` commit, build Test with Test-only configuration and persistent Test signing. Run automated tests and non-destructive Test service checks.
5. Install/update the signed Test APK on a physical Android device. Verify feature behavior, existing workflows, data persistence, migrations, upgrades, permissions, offline/error states and relevant integrations. Never uninstall or clear data.
6. Record the exact source commit, APK hash, signing certificate, version, CI run and physical acceptance evidence.
7. Promote that exact accepted source commit to Production. Build/sign with Production-only configuration and key. Do not add untested source changes during promotion.
8. Verify Production package, signing identity, version, endpoints and artifact before the separately authorized deployment.

Production must contain the same application source commit accepted in Test, with only intentional, reviewed environment configuration and signing differences. A green CI build alone is not physical-device acceptance or proof of isolation.

## 5. What counts as complete

Review/testing includes, as applicable:

- Application shell, navigation, routes, design system, themes, tokens and responsive layouts.
- Login, authentication, authorization and session handling.
- User workflows, validation, loading, empty, offline and error states.
- Database schema, migrations, persistence, recovery and data integrity.
- Backend APIs and server-side authorization/environment routing.
- Uploads, backups, notifications, maps and integrations.
- Android packaging, permissions, background behavior and update compatibility.
- Accessibility, performance, security, observability and regression coverage.

A rendered screen or successful build alone does not make a feature complete.

## 6. Pull request and repository hygiene

- Audit open PRs before integration. Classify each as integrate, combine, supersede/replace or close as obsolete.
- Preserve useful work while avoiding duplicate, conflicting, stale or unsafe changes.
- Do not merge or close PRs, alter protected branch rules, deploy Production or mutate live data without the required explicit authorization.
- Keep `main` the sole long-lived source branch. Do not use environment branches as unreviewed feature-development branches.
- Protect `main` and require appropriate checks/reviews where repository capabilities permit.
- Keep releases traceable to PRs, commits, CI runs, artifact hashes and acceptance evidence.

## 7. Mandatory pre-change checklist

Before relevant code/configuration/CI/CD changes:

- [ ] Read this document in full.
- [ ] Identify shared source, Test-only configuration, Production-only configuration, or both.
- [ ] Confirm no Test-to-Production or Production-to-Test data/credential/service path is introduced.
- [ ] Preserve separate Android application IDs and signing identities.
- [ ] Include UI/UX and app-shell implications.
- [ ] Include migration, persistence and rollback/recovery implications where applicable.
- [ ] Add/update automated tests and environment-isolation checks.
- [ ] Ensure Production promotion uses the exact Test-accepted source commit.
- [ ] Record risks and evidence; never claim isolation or acceptance without verification.

If a requirement cannot be verified, report it as unverified and do not represent the release as production-ready.

## 8. Current-state warning

This document defines the target model; it does not assert that current GitHub workflows, open PRs, legacy branches, infrastructure, secrets, databases or deployed APKs already comply. Audit and reconcile them in controlled steps. Existing branches and PRs are not automatically approved. GitHub status checks and provider build notifications prove build activity only; verify the active deployment target and deployed revision before claiming an environment update.

## 9. Change control

This architecture remains in force unless the user explicitly approves an amendment. Any proposed exception must explain its impact on data isolation, signing identity, update continuity, release traceability and rollback.
