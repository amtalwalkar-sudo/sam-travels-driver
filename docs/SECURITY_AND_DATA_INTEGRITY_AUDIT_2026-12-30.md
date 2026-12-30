# Security, Data Integrity, and Release Audit — 2026-12-30

## Scope and evidence boundary

This pass inspected the repository implementation and added targeted hardening.
Automated CI can validate source and emulator behaviour, but cannot prove
physical-phone behaviour or independently inspect live Cloudflare/Pages
dashboard configuration. No live operational database, Dropbox snapshot, token,
key, or user data was accessed or modified.

## Decisions and implementation

### Android-managed backup

**Decision: disabled.** Android/Google Auto Backup and device-transfer backup
are not a second recovery authority. The local database remains the device
source of truth; the central app-managed BackupEngine → Worker → encrypted
Dropbox snapshots remain the managed recovery path.

Implemented:

- `android:allowBackup="false"`
- Explicit legacy full-backup exclusions in
  `android/app/src/main/res/xml/backup_rules.xml`
- Android 12+ cloud-backup and device-transfer exclusions in
  `android/app/src/main/res/xml/data_extraction_rules.xml`- `android:allowBackup="false"` - Explicit legacy full-backup exclusions in
  `android/app/src/main/res/xml/backup_rules.xml` - Android 12+ cloud-backup and
  device-transfer exclusions in
  `android/app/src/main/res/xml/data_extraction_rules.xml`

This does not disable the app's own Dropbox backup or Android Keystore-backed
app credentials.

### Local database encryption

Deferred by decision. Browser IndexedDB and Android SQLite do not currently have
application-level database encryption. Revisit with a device threat model and a
recovery-safe key design; do not bolt encryption onto the database without a
tested key lifecycle.

### Production source maps

Implemented: production Vite build now uses `sourcemap: false`. The
overlay-engine Vite config does not enable source maps.

**Confirmed exposure on 2026-12-30:** the production Pages deployment returned
HTTP 200 for both:

- `/assets/index-CRgi_NZL.js.map`
- `/assets/index-C5M3diuT.css.map`

The new PR preview was checked and returned no publicly accessible source maps.
A post-merge CI check now waits for the new Production Pages build and rechecks
those exact legacy URLs with cache-busting requests. Do not consider the
historical exposure closed until that check passes.

### Worker rate limiting

undefined

Cloudflare's built-in Workers Rate Limiting API is approximate and local to each
Cloudflare location. It is abuse resistance, not a strict global quota. See
Cloudflare's [Rate Limiting
documentation](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).

Deployment requirement: the new Wrangler bindings must be deployed before the
Worker source relies on them in production. This audit did not deploy the
Worker.

### Operation receipt retention

Findings:

undefined

Safe retention policy:

undefined

### Reset recovery

Implemented:

undefined

Remaining limitation:

undefined

### Backup package migration

Deferred. Current backup package/schema version remains strict; add explicit
cross-version migration before future schema evolution.

## Physical Android acceptance — NOT COMPLETE

This cannot be completed from source inspection or emulator CI. It must be
performed on the actual installed phone without uninstalling or clearing app
data.

Required evidence:

1. Start a shift; verify it survives app backgrounding and force-stop/reopen.
2. Complete pickup, trip, fare, and shift-end workflow; confirm Timeline records
   each event once.
3. Record fuel and cancellation; verify odometer and amounts after reopen.
4. Kill the app during an active shift; reopen and verify active state and drafts.
5. Switch between the app and another app, including the floating overlay;
   verify no duplicate or lost transition.
6. Test keyboard opening/closing and returning from external apps.
7. Install a signed in-place update; verify existing database and drafts remain
   intact.
8. Disable connectivity, cold-start the installed app, create records,
   close/reopen, and verify persistence.
9. Restore a known Dropbox snapshot on the device; verify read-back and app state.
10. Reconnect and verify no duplicate uploads or duplicate operational records.

Do not uninstall the app or clear app data as part of this acceptance. Emulator
tests and browser/PWA restore tests are not substitutes.

## Release status

- Android backup exclusions: implemented in source; require Android build and
  install verification.
- Production source maps: disabled in the Vite production build, with a targeted
  Pages Function blocking all `/assets/*.map` requests. Both previously exposed
  production URLs were verified as HTTP 404 after deployment.
- Worker rate limiting: deployed through Cloudflare Workers Builds. Production
  Worker version: `9eaa4a7d-c519-46e8-8e72-267001b1d328`. Wrangler dry-run
  validated both rate-limit bindings (8/60s OAuth; 90/60s API).
- Browser receipt payload minimization: implemented for new writes; legacy
  receipts remain.
- Reset interruption protection: implemented; full local/cloud atomicity
  remains intentionally unresolved.
- Physical Android acceptance: pending user-device execution.
- Local database encryption and backup schema migration: deferred by decision.
