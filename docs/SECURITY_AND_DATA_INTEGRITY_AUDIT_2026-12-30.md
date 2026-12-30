# Security, Data Integrity, and Release Audit — 2026-12-30

## Scope and evidence boundary

This pass inspected the repository implementation and added targeted hardening.
Automated CI can validate source and emulator behaviour, but cannot prove
physical-phone behaviour. No live operational database, Dropbox snapshot,
token, key, or user data was accessed or modified.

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
  `android/app/src/main/res/xml/data_extraction_rules.xml`

This does not disable the app's own Dropbox backup or Android Keystore-backed
app credentials.

### Local database encryption

Deferred by decision. Browser IndexedDB and Android SQLite do not currently
have application-level database encryption. Revisit with a device threat model
and a recovery-safe key design; do not bolt encryption onto the database
without a tested key lifecycle.

### Production source maps

Production Vite builds now use `sourcemap: false`. The overlay-engine Vite
config does not enable source maps.

**Confirmed historical exposure:** on 2026-12-30, the production Pages
deployment returned HTTP 200 for both:

- `/assets/index-CRgi_NZL.js.map`
- `/assets/index-C5M3diuT.css.map`

Disabling map generation alone did not immediately remove those previously
cached assets. Cloudflare Pages documents that deployed assets may remain in
edge cache for up to one week after a deployment. A targeted Pages Function
was therefore added at `functions/assets/[[asset]].ts`, with
`public/_routes.json` restricting Function invocation to `/assets/*.map`.
The Function returns HTTP 404 and `Cache-Control: no-store`.

Post-deployment CI verified that both exact legacy production URLs now return
HTTP 404. The CI check remains in place to prevent regression.

### Worker rate limiting

Implemented and deployed through Cloudflare Workers Builds.

- OAuth start/callback/completion: 8 requests per 60 seconds per client IP.
- Backup API: 90 requests per 60 seconds per authenticated account and route;
  unauthenticated attempts are grouped by client IP.
- Rejected requests receive HTTP 429.
- Production Worker version:
  `9eaa4a7d-c519-46e8-8e72-267001b1d328`.

Wrangler dry-run confirmed the `OAUTH_RATE_LIMITER` and
`API_RATE_LIMITER` bindings. Cloudflare's built-in Workers Rate Limiting API
is approximate and local to each Cloudflare location, not a strict global
quota. See Cloudflare's [Rate Limiting documentation](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).

### Operation receipt retention

Findings:

- Native Android stores operation ID, payload SHA-256, and commit time; it does
  not store original command payloads.
- New browser receipts store operation ID, SHA-256 digest, and commit time.
- Legacy browser receipts containing payloads remain readable and are
  normalized to digests when captured for backup; they have not been compacted
  in place.

Safe retention policy:

- Keep receipt hashes indefinitely for now.
- Do not prune by age while recoverable/pending commands have no enforced
  maximum replay lifetime. A delayed retry after receipt deletion could be
  applied again.
- Revisit bounded pruning only after pending-command expiry and maximum replay
  age are explicit, enforced, and tested.
- Receipt count remains unbounded, but new records have a small fixed shape
  and no raw payload. Monitor growth before adding safe compaction/pruning.

### Reset recovery

Implemented:

- Reset intent is recorded and scheduled backup metadata is cleared
  immediately after explicit confirmation, before local mutation.
- If the app is interrupted during reset, scheduled backup must not upload a
  partially reset or empty local state.
- Dropbox deletion enumerates all folder pages, deletes matching snapshot
  files, then lists again and verifies zero remain.

Remaining limitation:

- Local reset and remote Dropbox deletion are not one atomic transaction.
- If remote deletion fails, the UI reports incomplete reset; rerun reset to
  finish and verify cleanup.
- No reset was run during this audit.

### Backup package migration

Deferred. Current backup package/schema version remains strict; add explicit
cross-version migration before future schema evolution.

## Physical Android acceptance — NOT COMPLETE

This must be performed on the actual installed phone without uninstalling or
clearing app data.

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

- Android backup exclusions: implemented in source; physical-device install
  verification remains part of the separate phone acceptance.
- Production source maps: disabled for new builds and historical map URLs
  verified as HTTP 404 by post-deployment CI.
- Worker rate limiting: deployed; production Worker version is recorded above.
- Browser receipt payload minimization: implemented for new writes; legacy
  receipts remain.
- Reset interruption protection: implemented; full local/cloud atomicity
  remains intentionally unresolved.
- Physical Android acceptance: pending user-device execution.
- Local database encryption and backup schema migration: deferred by decision.
