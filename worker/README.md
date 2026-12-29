# Cloudflare Backup Worker — Delivery 4A

Delivery 4A implements the single-owner authentication/security foundation. Snapshot upload/download is deliberately not present until 4B.

## Implemented

- Dropbox OAuth Code flow with ten-minute state, PKCE S256, and offline refresh-token access.
- Fixed HTTPS callback and fixed Android custom-scheme and PWA HTTPS return URIs; callers cannot supply redirect targets.
- Dropbox stable `account_id` binding. One singleton SQLite-backed Durable Object serializes bind-once ownership and one-time handoff-ticket consumption. This is a tiny atomic guard inside the same Worker, not a second service or catalogue.
- Refresh token encrypted with AES-256-GCM before KV storage. The short-lived access token is discarded after account identity lookup.
- One-time, three-minute app handoff ticket and 30-day random bearer session. Only SHA-256 session hashes are stored.
- Disconnect removes the encrypted Dropbox token and increments a session epoch, invalidating all issued sessions without releasing the permanent owner binding.
- Strict origin allow-list, bounded JSON requests, security/no-store headers, fixed routes, and generic errors.
- Key-versioned AES-256-GCM primitives with 96-bit random nonces, 128-bit tags, key IDs, and authenticated owner/snapshot/version context. Old key versions remain decryptable while retained in the keyring.

## Bindings and secrets

Create one Cloudflare KV namespace and bind it as `BACKUP_KV`. Bind the singleton Durable Object as configured in `wrangler.toml`.

Set these with Wrangler Secrets. Never commit values or place them in the PWA bundle:

- `DROPBOX_APP_KEY`
- `DROPBOX_APP_SECRET`
- `TOKEN_ENCRYPTION_KEY` — base64 of exactly 32 random bytes; separate from backup keys.
- `BACKUP_KEYRING_JSON` — JSON object mapping key IDs to base64-encoded 32-byte keys. Retain old versions until all associated snapshots expire.

`ACTIVE_BACKUP_KEY_ID` is a non-secret Worker variable and must name a key in the keyring. Generate keys using a trusted shell, for example `openssl rand -base64 32`, and keep access-controlled offline escrow copies. Never paste generated values into chat or source control.

## Provisioning

1. Create a Dropbox app with **App Folder** access only.
2. Create a Cloudflare KV namespace and replace its placeholder ID in `wrangler.toml`.
3. Replace the Worker hostname and PWA origin placeholders. Register the exact callback URI in the Dropbox app console.
4. Generate independent token-encryption and backup keys; escrow the backup key versions and test the recovery procedure before production backup writes.
5. Configure secrets:
   ```sh
   npx wrangler secret put DROPBOX_APP_KEY --config worker/wrangler.toml
   npx wrangler secret put DROPBOX_APP_SECRET --config worker/wrangler.toml
   npx wrangler secret put TOKEN_ENCRYPTION_KEY --config worker/wrangler.toml
   npx wrangler secret put BACKUP_KEYRING_JSON --config worker/wrangler.toml
   ```
6. Deploy from the worker directory using Wrangler 4:
   ```sh
   npx wrangler@4 deploy --config wrangler.toml
   ```
7. Verify `GET /health`, then test OAuth, owner binding, and encrypted token storage before integrating the app in 4C.

Do not deploy with placeholder IDs/hostnames. No production secret values are stored in this repository.

## API contract

| Method | Path                                   | Auth             | Purpose                                                  |
| ------ | -------------------------------------- | ---------------- | -------------------------------------------------------- | ---------------------------------------------------- |
| GET    | `/health`                              | None             | Liveness only                                            |
| GET    | `/oauth/dropbox/start?platform=android | pwa`             | None                                                     | Create OAuth state/PKCE and return authorization URL |
| GET    | `/oauth/dropbox/callback`              | Dropbox redirect | Exchange code, bind owner, redirect with one-time ticket |
| POST   | `/oauth/dropbox/complete`              | One-time ticket  | Consume ticket and issue app session                     |
| GET    | `/v1/backup/status`                    | Bearer session   | Return connection status and stable account ID           |
| DELETE | `/v1/dropbox/connection`               | Bearer session   | Revoke token and all sessions; retain account binding    |

No snapshot upload/download endpoints are exposed until 4B.

## Security boundaries and remaining operational work

- KV holds encrypted refresh-token records, short-lived OAuth state, and hashed sessions. Atomic owner binding, one-time ticket consumption, and session-epoch revocation use the singleton Durable Object because KV does not provide compare-and-set/transaction semantics.
- The Worker does not yet refresh tokens or call Dropbox file APIs; those are 4B.
- Configure Cloudflare rate limiting before public production exposure. Delivery 4E adds the remaining abuse/failure acceptance tests.
- Delivery 4C must store the 30-day bearer session only in platform secure storage. Never put it in URLs, analytics, logs, or ordinary browser localStorage.
- There is no public owner-reset endpoint. Changing the bound Dropbox account requires a separately authorized operational reset with an audit trail.
- Disconnect does not release the company account binding. The same Dropbox account must reconnect.
- This code does not create, escrow, or deploy production secrets. Key custody and rotation drills remain release gates.
