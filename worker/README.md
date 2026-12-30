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

## Bindings and secrets

Only one Cloudflare binding is required: the singleton `OWNER_GUARD` SQLite Durable Object configured in `wrangler.toml`. No KV namespace, D1 database, or separate backup catalogue is used. Snapshot history is discovered from Dropbox.

Set these with Wrangler Secrets. Never commit values or place them in the PWA bundle:

- `DROPBOX_APP_KEY`
- `DROPBOX_APP_SECRET`
- `TOKEN_ENCRYPTION_KEY` — base64 of exactly 32 random bytes; separate from backup keys.
- `BACKUP_KEYRING_JSON` — JSON object mapping key IDs to base64-encoded 32-byte keys. Retain old versions until all associated snapshots expire.

`ACTIVE_BACKUP_KEY_ID` is a non-secret Worker variable and must name a key in the keyring. Generate keys using a trusted shell, for example `openssl rand -base64 32`, and keep access-controlled offline escrow copies. Never paste generated values into chat or source control.

## Provisioning

1. Create a Dropbox app with **App Folder** access only.
2. Replace the Worker hostname and PWA origin placeholders in `wrangler.toml`. Register the exact callback URI in the Dropbox app console.
3. Generate independent token-encryption and backup keys; escrow the backup key versions and test the recovery procedure before production backup writes.
4. Configure secrets:
   ```sh
   npx wrangler secret put DROPBOX_APP_KEY --config worker/wrangler.toml
   npx wrangler secret put DROPBOX_APP_SECRET --config worker/wrangler.toml
   npx wrangler secret put TOKEN_ENCRYPTION_KEY --config worker/wrangler.toml
   npx wrangler secret put BACKUP_KEYRING_JSON --config worker/wrangler.toml
   ```
5. Deploy from the worker directory using Wrangler 4:
   ```sh
   npx wrangler@4 deploy --config wrangler.toml
   ```
6. Verify `GET /health`, then test OAuth, owner binding, and encrypted token storage before integrating the app in 4C.

Do not deploy with placeholder hostnames. No production secret values are stored in this repository.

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
