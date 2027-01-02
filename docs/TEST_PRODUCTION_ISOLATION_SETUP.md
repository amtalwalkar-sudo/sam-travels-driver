# Test / Production Isolation — Provisioning Checklist

This is an infrastructure provisioning and verification checklist. It is not evidence that Cloudflare or Dropbox has already been provisioned. Follow `docs/RELEASE_ARCHITECTURE.md`: `main` is source-only; `environment/test` and `environment/production` are separate release/deployment branches.

## Existing Production — leave untouched

- Pages: `sam-travels-driver.pages.dev`
- Android ID: `com.samtravels.driver`
- IndexedDB name: `sam-travels-driver` (preserved for existing records)
- Worker: `sam-travels-backup`
- Dropbox app, authorization, encryption secrets, and snapshot history: Production only

Do not run the reset operation against Production. The Production Worker rejects the all-snapshot deletion route.

## Test

- Android ID: `com.samtravels.driver.test`
- Android label: `Sam Travels Driver TEST`
- Android callback: `samtravelstest://backup/dropbox/callback`
- PWA branch alias: `https://environment-test.sam-travels-driver.pages.dev`
- IndexedDB: `sam-travels-driver-test`
- Worker: `sam-travels-backup-test`
- Dropbox: separate Dropbox App Folder application with separate secrets and keys
- Worker deploy: `npx wrangler@4 deploy --env test --config worker/wrangler.toml`

## Cloudflare actions still required

1. Add a second Workers Builds deployment for this repository using the Test deploy command above. Keep the existing Production deployment unchanged.
2. Add the four Test Worker secrets: `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`, `TOKEN_ENCRYPTION_KEY`, and `BACKUP_KEYRING_JSON`. Use Test-only values.
3. Configure Pages Preview variables: `VITE_APP_ENV=test` and `VITE_BACKUP_WORKER_URL=https://sam-travels-backup-test.amtalwalkar.workers.dev`.
4. Keep Pages Production variables at `VITE_APP_ENV=production` and the existing Production Worker URL.
5. Configure the persistent Test Android signing secrets: `TEST_ANDROID_KEYSTORE_BASE64`, `TEST_ANDROID_KEYSTORE_PASSWORD`, `TEST_ANDROID_KEY_ALIAS`, and `TEST_ANDROID_KEY_PASSWORD`. Keep Production signing secrets separate.
6. Ensure the Test Pages deployment uses the `environment/test` branch and the stable `environment-test.sam-travels-driver.pages.dev` origin. Configure the Production Pages deployment to use `environment/production` only after that release branch is created and verified.

## Dropbox actions still required

1. Create a separate Dropbox App Folder app for Test.
2. Grant `account_info.read`, `files.metadata.read`, `files.content.read`, and `files.content.write`.
3. Register `https://sam-travels-backup-test.amtalwalkar.workers.dev/oauth/dropbox/callback`.
4. Add its app key and secret to Test Worker secrets only.

Never send secret values in chat. Enter them directly in Cloudflare/Wrangler's secure secret prompt.

## Acceptance gates

- CI verifies the separately installable, persistently signed Test APK and the Production candidate using their independent identities and environment configuration.
- Test OAuth, upload, list, download, restore and reset use Test-only services.
- Production reset endpoint returns 404.
- Production local records and cloud snapshots remain unchanged during Test acceptance.
- Test restore cannot restore to Production; Production restore cannot restore to Test.
- Physical-phone acceptance remains a separate final stage.
