# Sam Travels Release Architecture (Frozen)

**Status:** Frozen product/release decision, approved 2027-01-02.  
**Applies to:** All application code, backend/API, database, Android packaging, UI/UX, application shell, integrations, CI/CD, deployments, backups and operational configuration.

This document is the authoritative release-architecture decision. Read it before every relevant code or configuration change. If existing code, workflows, branches or pull requests conflict with this document, do not silently copy the old pattern forward. Identify the conflict and resolve it deliberately.

## 1. Governing model

Sam Travels has one authoritative application source and two fully isolated operating environments:

- `main`: authoritative, reviewed, integrated source code.
- `environment/test`: Test release configuration and deployment path.
- `environment/production`: Production release configuration and deployment path.

The intended steady state is these three long-lived branches. Feature and repair branches are temporary and merge through reviewed pull requests. Do not create additional permanent environment branches without an explicit architecture decision.

Code is shared; environment identity, data, credentials, services and deployments are not.

## 2. Complete Test / Production isolation

Test and Production must be separate end-to-end. Separate APK package names alone are not sufficient.

| Boundary               | Test                                              | Production                                        |
| ---------------------- | ------------------------------------------------- | ------------------------------------------------- |
| Android application ID | `com.samtravels.driver.test`                      | `com.samtravels.driver`                           |
| APK signing            | Dedicated persistent Test signing certificate/key | Separate Production signing certificate/key       |
| Database               | Dedicated Test database/project                   | Dedicated Production database/project             |
| Backend/API            | Test endpoints and services                       | Production endpoints and services                 |
| Authentication         | Test users, credentials and auth configuration    | Live users, credentials and auth configuration    |
| File storage/uploads   | Test bucket/container and access policy           | Production bucket/container and access policy     |
| Backups/recovery       | Test backup destination and restore process       | Production backup destination and restore process |
| Push notifications     | Test app/configuration and delivery targets       | Production app/configuration and delivery targets |
| External integrations  | Test credentials/configuration where supported    | Production credentials/configuration              |
| Analytics/telemetry    | Test project and data                             | Production project and data                       |
| Secrets and CI/CD      | Test-only secrets and deployment targets          | Production-only secrets and deployment targets    |

Requirements:

1. No Test client, credential, service identity or workflow may read, mutate, delete, overwrite or restore Production data.
2. No Production client or workflow may use Test data or Test credentials.
3. Enforce separation in backend authorization and infrastructure policy, not merely in client-side environment variables or UI.
4. Never put secrets in source control, APK resources, logs or documentation.
5. Fail closed when an environment cannot be identified or a required environment-specific configuration is missing.
6. Test destructive operations and backup/restore only against Test resources.
7. Any cross-environment data movement must be explicitly designed, authorized and audited; it is not part of ordinary release promotion.

## 3. Android identity and update continuity

- Test package ID remains `com.samtravels.driver.test`.
- Production package ID remains `com.samtravels.driver`.
- Test and Production signing keys/certificates must never be shared.
- Keep the Test signing identity stable across Test releases. Increment Android `versionCode` on every release so the next Test APK updates the prior Test installation in place.
- Keep Production signing identity stable independently and increment Production `versionCode` for each Production release.
- Do not uninstall, clear app data, rotate a signing key, or change an application ID as a workaround for a build/update problem. Stop and diagnose the identity/update issue first.
- Test and Production may be installed side-by-side.

## 4. Feature development and promotion

Every new feature and fix follows this path:

1. Create a short-lived feature branch from the approved `main` baseline.
2. Implement the complete change. Scope includes UI/UX, design tokens, navigation, application shell, client logic, backend, database schema/migrations, integrations, Android behaviour, tests and operational configuration as applicable.
3. Review the change and run relevant automated checks. Merge into `main` only when the integration is coherent and checks pass.
4. Promote the approved source to the Test release branch and build a signed Test APK using Test-only configuration and credentials.
5. Verify the APK identity/signature and test it on a physical Android device. Verify feature behaviour, existing workflows, data persistence, migrations, upgrades, permissions, offline/error states and relevant integrations.
6. Record the exact source commit that passed Test and the evidence/results of acceptance.
7. Promote that exact tested source commit to the Production release path. Build/sign with Production-only configuration and key. Do not add untested code changes during promotion.
8. Verify the Production package, signing identity, version, environment endpoints and release artifact before deployment.

Production must contain the same application source commit accepted in Test, with only intentional and reviewed environment-specific configuration/signing differences. A successful CI build alone is not proof of physical-device acceptance or complete environment isolation.

## 5. What counts as a complete feature

This policy applies to the whole product, not only business logic. Relevant review/testing includes, as applicable:

- Application shell, navigation, routes and screen composition.
- Design system, themes, tokens, typography, responsive layouts and UI/UX.
- Login, authentication, authorization and session handling.
- All user-facing workflows, validation, loading, empty, offline and error states.
- Database schema, migrations, persistence, recovery and data integrity.
- Backend APIs, server-side authorization and environment routing.
- File uploads, backups, notifications, maps and other integrations.
- Android packaging, permissions, background behaviour and update compatibility.
- Accessibility, performance, security, observability and regression coverage.

A screen that renders, or a build that succeeds, does not by itself make a feature complete.

## 6. Pull request and repository hygiene

- Audit open PRs before integration. Classify each as keep/integrate, combine, supersede/replace, or close as obsolete.
- Never merge every open PR simply to empty the PR list.
- Preserve useful work while avoiding duplicate, conflicting, stale or unsafe changes.
- Do not merge or close PRs, change protected branches, deploy Production or alter live data without the required explicit authorization.
- Keep `main` the authoritative source. Do not use a release branch as an unreviewed long-term feature-development branch.
- Protect the long-lived branches and require appropriate checks/reviews where repository capabilities permit.
- Keep release records traceable to PRs, commits, CI runs, artifact hashes and acceptance evidence.

## 7. Mandatory pre-change checklist

Before any relevant code/configuration/CI/CD change, the implementer must:

- [ ] Read this document in full.
- [ ] Identify whether the change affects shared source, Test-only configuration, Production-only configuration, or both.
- [ ] Confirm it cannot introduce a Test-to-Production or Production-to-Test data/credential/service path.
- [ ] Preserve the separate Android application IDs and independent signing identities.
- [ ] Include UI/UX and application-shell implications, not just backend logic.
- [ ] Include database migration, persistence and rollback/recovery implications where applicable.
- [ ] Add/update automated tests and environment-isolation checks.
- [ ] Ensure release promotion uses the exact Test-accepted source commit.
- [ ] Record risks and evidence; do not claim isolation or acceptance without verification.

If a requirement cannot be verified, report it as unverified and do not represent the release as production-ready.

## 8. Current-state warning

This document freezes the target architecture and the required workflow. It does **not** assert that the repository, all existing PRs, CI workflows, infrastructure, secrets, databases or deployed APKs already satisfy it. Those must be audited and brought into compliance in controlled steps. Existing branches and PRs are not automatically approved by this document.

## 9. Change control

This architecture remains in force unless the user explicitly approves a change. Any proposed exception or amendment must explain the impact on data isolation, signing identity, update continuity, release traceability and rollback.
