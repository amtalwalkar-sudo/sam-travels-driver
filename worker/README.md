# Cloudflare Backup Worker — Deliveries 4A and 4B

Deliveries 4A and 4B establish the Worker security foundation and restricted Dropbox App Folder adapter. Deliveries 4C and 4D add app-side connection, secure session storage, daily due scheduling, backup history, and explicit replacement-device restore.

## Implemented

- Dropbox OAuth Code flow with ten-minute, single-use state; PKCE S256; and offline refresh-token access.
- Fixed HTTPS Dropbox callback and separately configured Android custom-scheme/PWA HTTPS return URIs. The caller chooses only the `android` or `pwa` platform enum; arbitrary redirects are rejected.
- Dropbox stable `account_id` binding. One singleton SQLite-backed Durable Object serializes ownership, OAuth state, one-time handoff tickets, sessions, and disconnect revocation.
- Refresh token encrypted with AES-256-GCM before it enters Durable Object storage. The short-lived access token is discarded after account identity lookup.
- One-time, three-minute app handoff ticket and 30-day random bearer session. Only SHA-256 session hashes are stored.
- Disconnect deletes the encrypted refresh token and increments the session epoch, invalidating every issued session without releasing the permanent owner binding.
- Strict origin allow-list, bounded JSON requests, security/no-store headers, fixed routes, and generic errors.
- Key-versioned AES-256-GCM primitives with 96-bit random nonces, 128-bit tags, key IDs, and authenticated owner/snapshot/version context. Old key versions remain decryptable while retained in the keyring.
- Each storage operation decrypts the stored refresh token inside the Worker, obtains a short-lived Dropbox access token, and discards it after the request. A rotated refresh token is re-encrypted with the dedicated token key before persistence.
- Snapshot upload validates the package envelope, exact eight-dataset inventory, schema version 1, record counts, and canonical SHA-256 digests before encryption. Plaintext is never written to Dropbox.
- Dropbox objects use deterministic `/snapshots/{snapshotId}.json` paths. An ambiguous retry or existing path is accepted only after downloading, decrypting, and verifying the existing object against the same snapshot payload.
- Upload success is reported only after a read-back decrypt/digest check. Listing returns bounded snapshot metadata; download revalidates the encrypted envelope, authenticated context, package inventory, and dataset digests.
- Retention is capped at 30 verified snapshot objects. Deletion is attempted only after the just-uploaded object has been read back successfully and appears as the newest Dropbox object. Monthly archives are not created.

## Environment isolation

The Worker has two explicitly named Cloudflare deployment environments. Keep Production dormant until launch preparation. Before launch, use Preview for all live Dropbox testing; do not operate both environments against real user backups.

| Setting                                  | Preview                                                             | Production                                           |
| ---------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------- |
| Worker                                   | `sam-travels-backup-preview`                                        | `sam-travels-backup`                                 |
| Worker URL                               | `https://sam-travels-backup-preview.amtalwalkar.workers.dev`        | `https://sam-travels-backup.amtalwalkar.workers.dev` |
| PWA origin                               | `https://integration-backup-foundatio.sam-travels-driver.pages.dev` | `https://sam-travels-driver.pages.dev`               |
| OAuth callback                           | Preview Worker `/oauth/dropbox/callback`                            | Production Worker `/oauth/dropbox/callback`          |
| Durable Object                           | Preview namespace                                                   | Production namespace                                 |
| Backup key ID (initial pre-launch setup) | `backup-2026-01`                                                    | `backup-2026-01`                                     |

The preview Pages branch hostname is derived from the current integration branch. If the Pages project uses a different branch-alias hostname, update the preview PWA return URI and exact origin allow-list in `wrangler.toml` before provisioning. Do not add a wildcard origin. The production Pages hostname shown here is the repository's current Pages URL; confirm the actual production custom domain, if one is configured, and use that exact origin consistently.

Use one Dropbox App Folder application for the project and register both exact Worker callback URLs in that same app. Reuse the same Dropbox app key and secret in both Worker environments. Before launch, provision and use Preview only, with one initial token-encryption key and one backup keyring; Production remains dormant. The two Worker environments retain separate Durable Object namespaces and a configurable `BACKUP_ROOT_PATH`; both currently point to `/snapshots` in the single Dropbox App Folder. At launch, set Preview and Production to distinct roots without changing the storage adapter code. Do not activate Production backup traffic until launch preparation establishes separate Production encryption keys and a separate Production backup path, then verifies isolation and recovery.

## Bindings and secrets

Each Worker environment has its own singleton SQLite Durable Object binding named `OWNER_GUARD`. Cloudflare creates an isolated namespace per environment. No KV namespace, D1 database, or separate backup catalogue is used. Snapshot history is discovered from that environment's Dropbox App Folder.

Cloudflare Worker Secrets are scoped per environment. Configure the four secrets in Preview now; configure Production only during launch preparation. Never commit values or place them in the PWA bundle:

- `DROPBOX_APP_KEY`
- `DROPBOX_APP_SECRET`
- `TOKEN_ENCRYPTION_KEY` — base64 of exactly 32 random bytes; separate from backup keys.
- `BACKUP_KEYRING_JSON` — JSON object mapping key IDs to base64-encoded 32-byte keys. Retain old versions until all associated snapshots expire.

`ACTIVE_BACKUP_KEY_ID` is a non-secret environment variable and must name a key in the configured keyring. For the initial pre-launch setup, use the same initial key IDs and key material in both environment configurations, but operate Preview only. Generate keys using a trusted shell, for example `openssl rand -base64 32`, and keep an access-controlled offline escrow copy. Never paste generated values into chat or source control. Before Production is activated, create and escrow separate Production keys and set distinct single-folder `BACKUP_ROOT_PATH` values (for example, `/preview-snapshots` and `/production-snapshots`).

## Provisioning

1. Create or reuse exactly one Dropbox App Folder application for Sam Travels Driver. Give it only App Folder access and register both Worker callback URLs in this single app: `https://sam-travels-backup-preview.amtalwalkar.workers.dev/oauth/dropbox/callback` and `https://sam-travels-backup.amtalwalkar.workers.dev/oauth/dropbox/callback`.
2. Confirm the Pages branch alias and production Pages origin. If either differs from the values in `wrangler.toml`, correct the PWA return URI and origin allow-list before deployment.
3. Generate one initial 32-byte token-encryption key and one initial 32-byte backup key. Keep one access-controlled offline escrow copy and test recovery. Production-specific keys and a separate backup path are a launch-preparation task, not a pre-launch requirement.
4. Configure the four Worker secrets in Preview only. Use the single Dropbox app credentials and the two initial encryption values generated above. The commands prompt securely; do not place secret values in CI or source control:

   ```sh
   npx wrangler@4 secret put DROPBOX_APP_KEY --env preview --config worker/wrangler.toml
   npx wrangler@4 secret put DROPBOX_APP_SECRET --env preview --config worker/wrangler.toml
   npx wrangler@4 secret put TOKEN_ENCRYPTION_KEY --env preview --config worker/wrangler.toml
   npx wrangler@4 secret put BACKUP_KEYRING_JSON --env preview --config worker/wrangler.toml
   ```

   Do not provision or deploy Production backup traffic yet. Before launch, configure Production secrets, distinct Production keys, and a separate Production Dropbox path, then test isolation and restore.

5. For pre-launch Android Preview testing, set the GitHub Actions repository secret `VITE_BACKUP_WORKER_URL` to the Preview Worker URL. Android CI and release workflows pass this value into the Vite build; when the secret is absent, cloud backup remains disabled rather than defaulting to Production. Change it to the Production Worker URL only during launch preparation. Do not put Dropbox credentials or encryption keys in this secret.
6. Set Cloudflare Pages build variable `VITE_BACKUP_WORKER_URL` for Preview now: `https://sam-travels-backup-preview.amtalwalkar.workers.dev`. Leave the Production Pages variable unset until launch preparation. Set it to `https://sam-travels-backup.amtalwalkar.workers.dev` only when Production Worker secrets, keys, and storage isolation are ready. Use a plain-text Pages environment variable and trigger a new build after changing it. A missing value intentionally disables cloud backup; the app never falls back to the Production Worker.
7. Deploy only the intended Worker environment:
   ```sh
   npx wrangler@4 deploy --env preview --config worker/wrangler.toml
   # Production is a separate, deliberate operation:
   npx wrangler@4 deploy --env production --config worker/wrangler.toml
   ```
8. Verify `GET /health` for each Worker and perform OAuth/account-binding/upload/restore smoke tests against Preview first. Production provisioning and deployment require explicit operational authorization and are not part of CI.

Do not deploy until exact hostnames, Dropbox callbacks, secrets, and key escrow are confirmed. No production secret values are stored in this repository.

## API contract

| Method | Path                                    | Auth             | Purpose                                                  |
| ------ | --------------------------------------- | ---------------- | -------------------------------------------------------- |
| GET    | `/health`                               | None             | Liveness only                                            |
| GET    | `/oauth/dropbox/start?platform=android` | None             | Start Android OAuth with PKCE                            |
| GET    | `/oauth/dropbox/start?platform=pwa`     | None             | Start PWA OAuth with PKCE                                |
| GET    | `/oauth/dropbox/callback`               | Dropbox redirect | Exchange code, bind owner, redirect with one-time ticket |
| POST   | `/oauth/dropbox/complete`               | One-time ticket  | Consume ticket and issue app session                     |
| GET    | `/v1/backup/status`                     | Bearer session   | Return connection status and stable account ID           |
| POST   | `/v1/backups`                           | Bearer session   | Validate, encrypt, upload, read back, verify and retain  |
| GET    | `/v1/backups`                           | Bearer session   | List stored snapshot metadata                            |
| GET    | `/v1/backups/{snapshotId}`              | Bearer session   | Download, decrypt and validate one snapshot              |
| DELETE | `/v1/dropbox/connection`                | Bearer session   | Revoke token and all sessions; retain account binding    |

Upload request body: `{ "snapshot": <BackupPackage> }`. The Worker accepts up to 9 MiB of JSON request data and rejects unsupported format versions, any inventory other than the eight registered dataset IDs, schema versions other than 1, malformed records, count mismatches, and checksum mismatches. Snapshot IDs are restricted to 16–80 URL-safe characters. A repeated ID maps to the same Dropbox object; an existing object is treated as idempotent only if its decrypted content matches exactly.

## CI verification

The repository CI runs Worker TypeScript checking, Worker unit/security tests, and `npx wrangler@4 deploy --dry-run --outdir /tmp/sam-travels-backup-worker --config worker/wrangler.toml`. The dry-run validates bundling/configuration without deploying or requiring production secrets.

## Security boundaries and remaining operational work

- All control-plane state is held in the singleton Durable Object using transactions. This avoids KV eventual-consistency races for account binding, OAuth state/tickets, session issuance, and revocation. Only the refresh token ciphertext is stored; plaintext refresh/access tokens never enter persistent storage.
- Access tokens are short-lived and are refreshed server-side for each Dropbox operation. They are not stored in the Durable Object. The refresh token remains encrypted with the separate `TOKEN_ENCRYPTION_KEY`.
- Configure Cloudflare rate limiting before public production exposure. Delivery 4E adds the remaining abuse/failure acceptance tests.
- Delivery 4C stores the 30-day bearer session in Android Keystore-backed AES-GCM storage or PWA IndexedDB encrypted with a non-extractable WebCrypto key. Never put it in URLs, analytics, logs, or ordinary browser localStorage.
- There is no public owner-reset endpoint. Changing the bound Dropbox account requires a separately authorized operational reset with an audit trail.
- Disconnect does not release the company account binding. The same Dropbox account must reconnect.
- This code does not create, escrow, or deploy production secrets. Key custody and rotation drills remain release gates.

## App integration and restore (Deliveries 4C and 4D)

The app's Backup destination completes OAuth using the fixed PWA or Android callback, consumes the one-time ticket, and persists the returned session only in the platform vault. PWA sessions are AES-GCM encrypted in IndexedDB using a non-extractable WebCrypto key; Android sessions are encrypted with an Android Keystore key.

The app uses the provider-independent snapshot engine and uploads only complete eight-dataset packages. Last-success metadata advances only after the Worker verifies the remote object. PWA uploads are opportunistic on launch, foreground, and connectivity. Android WorkManager schedules a connected daily due marker; the app captures/uploads on resume so browser drafts and pending commands are included. Neither platform guarantees an exact execution time while suspended.

Restore downloads and validates the complete snapshot before showing a destructive confirmation. The existing restore engine then captures a safety copy, journals the operation, applies the package, reads it back, verifies all datasets, and commits or rolls back. Restore is explicit; it never merges or automatically overwrites local data.
