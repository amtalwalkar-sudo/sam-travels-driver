# Test / Production Isolation — Provisioning Checklist

Repository code is being prepared to support these separate environments. This checklist is not evidence that Cloudflare or Dropbox has already been provisioned.

## Existing Production — leave untouched

- Pages: `sam-travels-driver.pages.dev`
- Android ID: `com.samtravels.driver`
- IndexedDB name: `sam-travels-driver` (preserved for existing records)
- Worker: `sam-travels-backup`
- Dropbox app, authorization, encryption secrets, and snapshot history: Production only

Do not run the reset operation against Production. The Production Worker rejects the all-snapshot deletion route.

## Test / Sandbox

- Android ID: `com.samtravels.driver.sandbox`
- Android label: `Sam Travels Driver TEST`
- Android callback: `samtravelstest://backup/dropbox/callback`
- PWA branch alias: `https://environment-test.sam-travels-driver.pages.dev`
- IndexedDB: `sam-travels-driver-test`
- Worker: `sam-travels-backup-test`
- Dropbox: separate Dropbox App Folder application with separate secrets and keys
- Worker deploy: `npx wrangler@4 deploy --env test --config worker/wrangler.toml`

## Cloudflare actions still required

The deployed Worker must allow the actual Android Capacitor WebView origin `https://localhost` as well as the PWA origin. The repository Worker configuration now includes `https://localhost`, `capacitor://localhost`, and `http://localhost` for both environments. Deploy the matching environment configuration; changing this repository file alone does not change a live Worker.

1. Add a second Workers Builds deployment for this repository using the Test deploy command above. Keep the existing Production deployment unchanged.
2. Add the four Test Worker secrets: `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`, `TOKEN_ENCRYPTION_KEY`, and `BACKUP_KEYRING_JSON`. Use Test-only values.
3. Configure Pages Preview variables: `VITE_APP_ENV=test` and `VITE_BACKUP_WORKER_URL=https://sam-travels-backup-test.amtalwalkar.workers.dev`.
4. Keep Pages Production variables at `VITE_APP_ENV=production` and the existing Production Worker URL.
5. Add GitHub Actions secret `VITE_BACKUP_WORKER_TEST_URL` for the sandbox APK. Keep existing `VITE_BACKUP_WORKER_URL` unchanged for Production.
6. Ensure Pages builds the `environment/test` branch so the stable `environment-test.sam-travels-driver.pages.dev` origin exists.

## Dropbox actions still required

1. Create a separate Dropbox App Folder app for Test.
2. Grant `account_info.read`, `files.metadata.read`, `files.content.read`, and `files.content.write`.
3. Register `https://sam-travels-backup-test.amtalwalkar.workers.dev/oauth/dropbox/callback`.
4. Add its app key and secret to Test Worker secrets only.

Never send secret values in chat. Enter them directly in Cloudflare/Wrangler's secure secret prompt.

## Acceptance gates

- CI builds the Production debug APK and the separately installable sandbox APK.
- Test OAuth, upload, list, download, restore and reset use Test-only services.
- Production reset endpoint returns 404.
- Production local records and cloud snapshots remain unchanged during Test acceptance.
- Test restore cannot restore to Production; Production restore cannot restore to Test.
- Physical-phone acceptance remains a separate final stage.
