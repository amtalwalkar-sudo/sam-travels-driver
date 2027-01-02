# Test / Production Isolation — Provisioning and Acceptance

**Authority:** the approved [one-main release architecture decision in PR #71](https://github.com/amtalwalkar-sudo/sam-travels-driver/pull/71) is the governing release model. `main` is the only long-lived source branch. Test and Production are independent pipelines built from the same source commit; do not use permanent environment branches.

**Status:** This document records the target configuration and outstanding verification. It does not claim that Cloudflare, Dropbox, GitHub environment protection or all live service resources have been fully audited.

## Existing Production — preserve

- Pages: `sam-travels-driver.pages.dev`
- Android application ID: `com.samtravels.driver`
- IndexedDB: `sam-travels-driver` (preserve existing user records)
- Backup Worker: `sam-travels-backup`
- Production Dropbox app, authorization, encryption secrets and snapshot history: Production only

Do not use Test reset, restore, credentials or Dropbox app against Production. The Production Worker is expected to hide the all-snapshot reset route; CI currently verifies that the unauthenticated reset probe returns HTTP 404. Do not perform a destructive Production restore as part of Test acceptance.

## Test — isolated resources

- Android application ID: `com.samtravels.driver.test`
- Android label: `Sam Travels Driver TEST`
- Android Dropbox callback scheme: `samtravelstest://backup/dropbox/callback`
- Test PWA origin: `https://environment-test.sam-travels-driver.pages.dev`
- IndexedDB: `sam-travels-driver-test`
- Backup Worker: `sam-travels-backup-test`
- Dropbox: separate Test App Folder application, separate OAuth credentials and encryption keys
- Worker deployment target: `npx wrangler@4 deploy --env test --config worker/wrangler.toml`

The Test Worker configuration must allow the actual Android Capacitor WebView origin `https://localhost`, `capacitor://localhost`, `http://localhost`, and the Test PWA origin. The repository's `worker/wrangler.toml` defines separate Test Worker vars, Durable Object binding, rate-limit namespaces and backup key ID. A repository configuration file is not proof that the live Worker has that configuration deployed.

## GitHub build and release controls

- Every relevant `main` commit builds a signed Test APK using package ID `com.samtravels.driver.test` and the persistent Test signing key.
- Test `versionCode` increments for each Android Build run. Test APKs must update in place; never uninstall or clear app data to work around an update failure.
- The Test build uses the public Test Worker URL `https://sam-travels-backup-test.amtalwalkar.workers.dev`; this URL is configuration, not a secret.
- The Production candidate uses the Production Worker URL `https://sam-travels-backup.amtalwalkar.workers.dev`, separate Production signing, and the exact Test-accepted source SHA.
- Production candidate generation is manual and uses the GitHub `production` environment. Required reviewers must be configured on that environment before it can be considered a real approval gate.
- The Production candidate workflow verifies update compatibility from the installed `1.0.1888` APK baseline. It creates an artifact only; it does not deploy the APK to users.
- Keep Test and Production signing secrets separate. Do not add either keystore or password to the repository.

## Cloudflare — deliberately deferred until GitHub is stable

No Cloudflare Pages/Workers settings, secrets or deployments are to be changed during the current GitHub stabilization work.

After GitHub workflows, source SHA traceability and Production approval controls are stable, audit the existing Pages and Workers Git integrations and deployment targets. Prepare one consolidated change plan that lets the same `main` commit feed both environments while preventing automatic, unapproved Production deployment. Avoid repeated dashboard changes and do not create permanent environment branches to work around deployment configuration.

The Test and Production Worker services, Dropbox applications, keyrings, storage roots, backups, callback URLs, allowed origins and credentials must remain isolated. Never copy Production secrets or snapshots into Test.

## Dropbox provisioning and verification

Test requires its own Dropbox App Folder app with only the scopes needed for the backup flow:

- `account_info.read`
- `files.metadata.read`
- `files.content.read`
- `files.content.write`

Register the Test redirect URI:

`https://sam-travels-backup-test.amtalwalkar.workers.dev/oauth/dropbox/callback`

Store Test app key, app secret, token-encryption key and backup keyring only in Test Worker secrets. Store Production values only in Production Worker secrets. Never send secret values in chat or commit them to Git.

## Acceptance evidence and remaining gaps

- Current automated Dual Environment Acceptance checks independently verify Test and Production Worker health, environment identity headers, CORS for Android/PWA origins, Dropbox OAuth-start configuration and the reset boundary. These checks do **not** upload, list, download or restore a real Dropbox snapshot.
- The historical Test PWA record in `docs/TEST_PWA_BACKUP_ACCEPTANCE.md` documents a user-observed connect → restore → verified backup → Test-only local reset → restore-after-reset cycle on 2026-12-31. It does not certify native Android backup or Production recovery.
- Native Android Dropbox connection, upload, listing, download and restore still require Test acceptance on the physical Android app.
- Production backup verification must remain non-destructive unless the user separately authorizes a specific Production recovery drill.
- Test reset and restore must never reach Production; Production reset must remain unavailable.
- Physical-device install/update acceptance is separate from emulator CI. Verify package ID, signing certificate and increasing `versionCode`; preserve installed app data.

Do not claim overall release readiness until the relevant Test, Production isolation, backup/recovery and physical-device acceptance evidence is recorded.
