# Cloudflare Backup Worker — Delivery 4A

Delivery 4A implements the single-owner authentication/security foundation. Snapshot upload/download is deliberately not present until 4B.

## Implemented

- Dropbox OAuth Code flow with ten-minute, single-use state; PKCE S256; and offline refresh-token access.
- Fixed HTTPS Dropbox callback and separately configured Android custom-scheme/PWA HTTPS return URIs. The caller chooses only the `android` or `pwa` platform enum; arbitrary redirects are rejected.
- Dropbox stable `account_id` binding. One singleton SQLite-backed Durable Object serializes ownership, OAuth state, one-time handoff tickets, sessions, and disconnect revocation.
- Refresh token encrypted with AES-256-GCM before it enters Durable Object storage. The short-lived access token is discarded after account identity lookup.
- One-time, three-minute app handoff ticket and 30-day random bearer session. Only SHA-256 session hashes are stored.
- Disconnect deletes the encrypted refresh token and increments the session epoch, invalidating every issued session without releasing the permanent owner binding.
- Strict origin allow-list, bounded JSON requests, security/no-store headers, fixed routes, and generic errors.
- Key-versioned AES-256-GCM primitives with 96-bit random nonces, 128-bit tags, key IDs, and authenticated owner/snapshot/version context. Old key versions remain decryptable while retained in the keyring.

## Bindings and secrets

Only one Cloudflare binding is required: the singleton `OWNER_GUARD` SQLite Durable Object configured in `wrangler.toml`. No KV namespace, D1 database, or separate backup catalogue is used in 4A.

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
| DELETE | `/v1/dropbox/connection`                | Bearer session   | Revoke token and all sessions; retain account binding    |

No snapshot upload/download endpoints are exposed until 4B.

## CI verification

The repository CI runs Worker TypeScript checking, Worker unit/security tests, and `npx wrangler@4 deploy --dry-run --outdir /tmp/sam-travels-backup-worker --config worker/wrangler.toml`. The dry-run validates bundling/configuration without deploying or requiring production secrets.

## Security boundaries and remaining operational work

- All control-plane state is held in the singleton Durable Object using transactions. This avoids KV eventual-consistency races for account binding, OAuth state/tickets, session issuance, and revocation. Only the refresh token ciphertext is stored; plaintext refresh/access tokens never enter persistent storage.
- The Worker does not yet refresh tokens or call Dropbox file APIs; those are 4B.
- Configure Cloudflare rate limiting before public production exposure. Delivery 4E adds the remaining abuse/failure acceptance tests.
- Delivery 4C must store the 30-day bearer session only in platform secure storage. Never put it in URLs, analytics, logs, or ordinary browser localStorage.
- There is no public owner-reset endpoint. Changing the bound Dropbox account requires a separately authorized operational reset with an audit trail.
- Disconnect does not release the company account binding. The same Dropbox account must reconnect.
- This code does not create, escrow, or deploy production secrets. Key custody and rotation drills remain release gates.
