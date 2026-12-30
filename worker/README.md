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

## Production and Test environments

| Setting          | Production                                           | Test / Sandbox                                            |
| ---------------- | ---------------------------------------------------- | --------------------------------------------------------- |
| Worker           | `sam-travels-backup`                                 | `sam-travels-backup-test`                                 |
| Worker URL       | `https://sam-travels-backup.amtalwalkar.workers.dev` | `https://sam-travels-backup-test.amtalwalkar.workers.dev` |
| PWA origin       | `https://sam-travels-driver.pages.dev`               | `https://test.sam-travels-driver.pages.dev`               |
| Android callback | `samtravels://backup/dropbox/callback`               | `samtravelstest://backup/dropbox/callback`                |
| Environment      | `production`                                         | `test`                                                    |
| Dropbox          | Production App Folder app                            | Separate Test App Folder app                              |
| Durable Object   | Production namespace                                 | Separate Test namespace                                   |
| Encryption       | Production-only keys                                 | Different Test-only keys                                  |

The Worker returns `X-Sam-Travels-Environment`; the app refuses cloud backup actions if the response does not match its compiled environment. The Production Worker returns 404 for `DELETE /v1/backups`. Deleting all snapshots is Test-only.

The existing Cloudflare Workers Builds integration remains the Production deployment path. It deploys the default configuration:

```sh
npx wrangler@4 deploy --config worker/wrangler.toml
```

Create a separate Workers Builds deployment for Test, using the same repository and this build command:

```sh
npx wrangler@4 deploy --env test --config worker/wrangler.toml
```

Do not change or replace the Production build. The Test environment has its own Worker script, Durable Object namespace, and rate-limit namespaces.

## Test Dropbox app and secrets

Create a separate Dropbox App Folder application for Test. Grant only `account_info.read`, `files.metadata.read`, `files.content.read`, and `files.content.write`. Register this exact redirect URI:

```
https://sam-travels-backup-test.amtalwalkar.workers.dev/oauth/dropbox/callback
```

Configure these four secrets on the Test Worker environment only. Use new values; never reuse Production keys or credentials:

- `DROPBOX_APP_KEY`
- `DROPBOX_APP_SECRET`
- `TOKEN_ENCRYPTION_KEY` — base64 of a new 32-byte key
- `BACKUP_KEYRING_JSON` — a new keyring with Test-only key material

Secure-prompt commands:

```sh
npx wrangler@4 secret put DROPBOX_APP_KEY --env test --config worker/wrangler.toml
npx wrangler@4 secret put DROPBOX_APP_SECRET --env test --config worker/wrangler.toml
npx wrangler@4 secret put TOKEN_ENCRYPTION_KEY --env test --config worker/wrangler.toml
npx wrangler@4 secret put BACKUP_KEYRING_JSON --env test --config worker/wrangler.toml
```

The Test Worker's `BACKUP_ROOT_PATH` is `/snapshots` inside the separate Test Dropbox App Folder. It is not a subfolder of the Production Dropbox app.

## Pages and Android configuration

Set Cloudflare Pages variables independently:

- Production: `VITE_APP_ENV=production` and the existing Production Worker URL.
- Preview/Test: `VITE_APP_ENV=test` and `VITE_BACKUP_WORKER_URL=https://sam-travels-backup-test.amtalwalkar.workers.dev`.

The Test Worker allows only the stable `https://test.sam-travels-driver.pages.dev` Pages branch origin (plus the Capacitor origins). Arbitrary preview deployment URLs are intentionally rejected.

Keep the existing GitHub Actions secret `VITE_BACKUP_WORKER_URL` for Production. Add `VITE_BACKUP_WORKER_TEST_URL` for the sandbox APK. An absent Test secret leaves sandbox cloud backup disabled; there is no Production fallback.

The Android sandbox APK uses application ID `com.samtravels.driver.sandbox`, label **Sam Travels Driver TEST**, and callback scheme `samtravelstest`. It installs alongside Production `com.samtravels.driver`. Android app-private SQLite, WebView storage, preferences and files are isolated by package identity. The PWA sandbox uses a distinct IndexedDB name and Test Pages origin.

See [the environment provisioning checklist](../docs/TEST_PRODUCTION_ISOLATION_SETUP.md) for the external setup and acceptance steps.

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

The repository CI runs Worker TypeScript checking, Worker unit/security tests, and a single `npx wrangler@4 deploy --dry-run --outdir /tmp/sam-travels-backup-worker --config worker/wrangler.toml`. The dry-run validates the one-Worker bundle without deploying or requiring runtime secrets.

## Security boundaries and remaining operational work

- All control-plane state is held in the singleton Durable Object using transactions. This avoids KV eventual-consistency races for account binding, OAuth state/tickets, session issuance, and revocation. Only the refresh token ciphertext is stored; plaintext refresh/access tokens never enter persistent storage.
- Access tokens are short-lived and are refreshed server-side for each Dropbox operation. They are not stored in the Durable Object. The refresh token remains encrypted with the separate `TOKEN_ENCRYPTION_KEY`.
- Configure Cloudflare rate limiting before public operational exposure. Delivery 4E adds the remaining abuse/failure acceptance tests.
- Delivery 4C stores the 30-day bearer session in Android Keystore-backed AES-GCM storage or PWA IndexedDB encrypted with a non-extractable WebCrypto key. Never put it in URLs, analytics, logs, or ordinary browser localStorage.
- There is no public owner-reset endpoint. Changing the bound Dropbox account requires a separately authorized operational reset with an audit trail.
- Disconnect does not release the company account binding. The same Dropbox account must reconnect.
- This code does not create, escrow, or deploy production secrets. Key custody and rotation drills remain release gates.

## App integration and restore (Deliveries 4C and 4D)

The app's Backup destination completes OAuth using the fixed PWA or Android callback, consumes the one-time ticket, and persists the returned session only in the platform vault. PWA sessions are AES-GCM encrypted in IndexedDB using a non-extractable WebCrypto key; Android sessions are encrypted with an Android Keystore key.

The app uses the provider-independent snapshot engine and uploads only complete eight-dataset packages. Last-success metadata advances only after the Worker verifies the remote object. PWA uploads are opportunistic on launch, foreground, and connectivity. Android WorkManager schedules a connected daily due marker; the app captures/uploads on resume so browser drafts and pending commands are included. Neither platform guarantees an exact execution time while suspended.

Restore downloads and validates the complete snapshot before showing a destructive confirmation. The existing restore engine then captures a safety copy, journals the operation, applies the package, reads it back, verifies all datasets, and commits or rolls back. Restore is explicit; it never merges or automatically overwrites local data.
