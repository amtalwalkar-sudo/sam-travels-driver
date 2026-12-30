# Backup Delivery 4 — Dropbox cloud backup specification

Status: **FROZEN — approved product and architecture direction**
Applies to: PR #43, `backup/phase-1-snapshot-foundation`.
Scope: one Sam Travels owner/driver, one vehicle, one company-controlled Dropbox account.

## 1. User experience

1. The driver opens Backup Settings and taps **Connect Dropbox**.
2. Dropbox presents its own sign-in and consent screen. The driver authorizes the Sam Travels app.
3. The driver returns to the app. The connection is retained; no encryption key, recovery phrase, backup password, or second backup account is presented.
4. Backups run automatically when due and when the app has a suitable foreground/network opportunity. A backup failure never blocks driver operations.
5. On a replacement device, the driver installs the app, connects the same Dropbox account, and explicitly chooses a compatible backup to restore.

Dropbox authorization is the identity and ownership boundary for this single-owner backup service. There is no separate app-account login in this delivery. The repository audit found no existing app authentication implementation to reuse.

## 2. Frozen architecture

- One Cloudflare Worker is the only remote application service. It owns OAuth callback/token handling, owner authorization, encryption/decryption, upload/download orchestration, backup listing, retention enforcement, and minimal status responses.
- One Dropbox account is used. The Dropbox app must request restricted **App Folder** access, not full Dropbox access.
- Dropbox stores encrypted snapshot objects and their minimal metadata. It is the backup destination, not a live database or synchronization service.
- The existing provider-independent Backup Engine and eight-dataset package remain the source of snapshot contents. The Worker/storage adapter must not duplicate dataset definitions or business logic.
- One singleton SQLite-backed Durable Object inside the same Worker holds the small security/control-plane state: bound Dropbox account ID, OAuth state, one-time handoff tickets, hashed sessions, session epoch, and the encrypted refresh-token envelope. Its transactions provide atomic bind-once ownership, single-use state/tickets, and session revocation without KV eventual-consistency races. It is not a separate service, backup catalogue, or operational database. No KV or D1 namespace is required for Delivery 4A. Snapshot history is discovered from Dropbox.
- No microservices, message broker, live sync engine, multi-driver provisioning, invitation system, per-driver Dropbox accounts, or speculative fleet support.

## 3. Authentication and account ownership

- Dropbox OAuth is the sole user-facing sign-in/consent step for backup. Use the server-side OAuth Code flow with offline access/refresh-token capability. Validate OAuth state and bind the callback to the initiating app flow. Use fixed, separately configured PWA HTTPS and Android custom-scheme return URIs; the client selects only the platform enum, never an arbitrary redirect URL.
- The Worker exchanges the authorization code, identifies the Dropbox account using the stable Dropbox account identifier, and binds the service to the one approved company account. Do not use display name or email as the ownership key.
- The Worker retains the refresh token server-side; never return it to browser storage, Android WebView storage, logs, source control, or client configuration. Protect the stored token at rest using the Worker-held key; persist only its encrypted envelope inside the Worker-bound Durable Object.
- Every backup/list/download/delete request must be authorized against the bound Dropbox account. Client-supplied owner IDs are never trusted.
- Reconnecting a different Dropbox account must not silently replace the bound owner. It must fail safely and require an explicit owner-controlled administrative reset procedure.
- No standalone OPAQUE/PIN login, PIN recovery flow, ARK device-enrollment protocol, app-account database, or second credential is to be introduced for Delivery 4. The existing decision-register requirements for OPAQUE/PIN/ARK are superseded for this backup-only scope because the audit found no implementation and Dropbox OAuth directly satisfies the approved sign-in experience. Revisit only if the product later introduces an identity need independent of Dropbox.

## 4. Encryption and key custody

- Encryption is centrally recoverable: the Worker can decrypt valid backups for an authorized replacement-device restore. The driver never receives or manages encryption keys.
- The Worker encrypts the validated snapshot before it is written to Dropbox. The Worker decrypts only after authorizing a restore request. Transport uses HTTPS.
- Use authenticated encryption with a unique nonce per object and bind the format version, snapshot ID, owner identity, and key version as authenticated context. Reject authentication-tag failures and malformed envelopes; never attempt a permissive plaintext fallback.
- Keep key material only in Cloudflare Worker Secrets, never in Durable Object storage as plaintext, client bundles, Git, CI logs, or application storage. Dropbox OAuth client secrets also remain Worker Secrets.
- Version encryption keys explicitly. New writes use the active key version; old versions remain available for decrypting retained backups. Key rotation must not make older snapshots unreadable.
- Maintain a documented, access-controlled offline escrow/continuity copy of each required key version outside the repository and outside the Worker deployment account. Losing all copies of a key version makes backups encrypted with it unrecoverable. Key custody and restore drills are release gates.
- Do not log snapshot payloads, OAuth codes, access/refresh tokens, plaintext records, or encryption material. Log only bounded operational metadata and redacted failure categories.

## 5. Backup and restore behavior

- Local IndexedDB/SQLite remains the authoritative operational state. Backup is asynchronous and best-effort.
- Daily full snapshots are the initial schedule. Do not introduce incremental/delta chains in this delivery.
- Trigger a due backup when the app is next active and online; Android may use a platform-appropriate scheduled worker, while PWA backup is opportunistic on launch/foreground/connectivity. Do not promise exact wall-clock execution when the operating system/browser does not guarantee it.
- Uploads are idempotent by snapshot ID. Interrupted/ambiguous uploads must be safely retried without producing corrupt or duplicate logical snapshots.
- Verify the stored encrypted object after upload by reading it back and validating its authenticated envelope and plaintext package digest through the Worker.
- Show simple connection state, last successful backup time, and last failure/retry state. Never show a success state until remote verification completes.
- Start with 30 daily snapshots. Retention deletion must never remove the only known-good compatible backup; apply retention only after a newer verified backup exists. Monthly archives are not part of this delivery.
- Restore is always explicit. Show snapshot date/platform and compatibility result before confirmation. The existing restore engine remains responsible for package validation and safe local application: safety copy, journal, rollback, read-back verification, and fail-closed recovery.
- Never merge cloud data into live state and never automatically overwrite local data. An incompatible/corrupt backup is rejected without mutation.

## 6. Security and failure requirements

- Core driver operations remain fully usable offline and never wait for backup.
- OAuth denial, token expiry/revocation, Worker outage, Dropbox outage, network loss, quota/rate limits, storage errors, encryption failures, and corrupt objects are visible as backup-status failures only; they must not affect operational records.
- Enforce request size limits, strict package/envelope validation, owner authorization, rate limits, and safe error responses.
- Use least-privilege Worker bindings. Keep secrets in Cloudflare Secrets and rotate them through a documented procedure.
- Do not expose a general Dropbox proxy. The Worker supports only the required backup operations against the app's restricted folder.
- Security review must include OAuth state/CSRF, token custody, account-binding/reset protection, key-version rotation, object integrity, replay/idempotency, retention safety, and restore authorization.

## 7. Repository authentication compatibility audit

Audited PR #43 head `41ef31672fd21f83420775a82500273d57328347` on 2026-12-30.

- The complete Git tree contains no application auth, OPAQUE, PIN, ARK, identity, device-enrollment, or Worker source modules.
- `src/main.tsx` performs local restore recovery before mounting React; it has no authentication or remote-service bootstrap.
- `package.json` and `package-lock.json` contain no OPAQUE/OPRF, authentication, JWT, Cloudflare Worker, or Dropbox SDK implementation dependencies.
- `.env.example` contains only the Geoapify browser key.
- `docs/DECISION_REGISTER.md` contains OPAQUE/PIN/ARK as unimplemented security requirements, not as evidence of shipped functionality.
- No existing app login or backend authentication service can be reused.

Conclusion: for the frozen single-owner backup product, Dropbox OAuth is the only sign-in/authorization experience. Do not create a separate OPAQUE/PIN/ARK account system solely to support backup. This does not claim that Dropbox OAuth has already been implemented; it is the approved Delivery 4 design.

## Delivery 4A implementation record — 2026-12-30

**Status: IMPLEMENTED and CI-validated.** This closes the Worker/security foundation code scope. Production deployment and live Dropbox OAuth remain pending because the repository contains no Cloudflare/Dropbox account credentials or production secrets; no live connection or remote backup is claimed.

- Worker source: `worker/src/`; deployment configuration and secret runbook: `worker/README.md` and `worker/wrangler.toml`.
- OAuth: fixed HTTPS Dropbox callback, PKCE S256, offline refresh-token access, atomic single-use state, and separate fixed PWA/Android return paths.
- Ownership: singleton SQLite-backed Durable Object atomically binds the first Dropbox `account_id`; different accounts are rejected without replacing the bound owner.
- Credentials: refresh token encrypted with AES-256-GCM before persistence; only the encrypted envelope is stored. The short-lived access token is discarded after identity lookup.
- Sessions: one-time handoff ticket, 30-day opaque bearer session with only its SHA-256 hash stored, and disconnect revocation through the session epoch.
- Encryption: reusable AES-256-GCM envelope with random 96-bit nonce, 128-bit authentication tag, key ID, and authenticated owner/snapshot context. Backup keyring parsing and old-key decryption are tested.
- Security tests cover tampering/context binding, key rotation, concurrent first-owner binding, single-use OAuth state/tickets, different-account rejection, session revocation, origin restrictions, and request-size limits.
- **PWA CI:** run `52629377115` — success on `7a6cc56b7296c7e383a16007a8ac6d5d2b3d7d1e`; formatting, app and Worker typechecks, lint, **52 test files / 258 tests**, Cloudflare Wrangler 4.177.0 dry-run bundle validation, and PWA production build passed.
- **Android workflow:** run `52629377147` — success on the same SHA. Android-specific build/migration jobs were correctly skipped because the changes are Worker/docs-only.
- PR #43 remains open and unmerged.

**External provisioning still required before live Preview use:** create or reuse exactly one Dropbox App Folder application, register both Preview and Production Worker callback URLs in that app, confirm the Worker/PWA hostnames, provision only the Preview Worker, and securely configure the initial token-encryption and backup-key secrets with an offline escrow copy. Production remains dormant before launch. Placeholder values remain in `wrangler.toml`; never deploy them unchanged. Delivery 4B subsequently implemented Dropbox token refresh and encrypted snapshot upload/list/download.

## Delivery 4B implementation record — Dropbox storage adapter

**Status: IMPLEMENTED and CI-validated.**

- Added a Worker-only Dropbox App Folder adapter. It uses the existing singleton owner Durable Object and does not add KV, D1, a second service, or a backup catalogue.
- Each Dropbox operation obtains a short-lived access token by decrypting the stored refresh token inside the Worker and using Dropbox's refresh-token grant. Access tokens are never persisted or returned to the app. A provider-rotated refresh token is re-encrypted with the dedicated token-encryption key before being saved.
- The upload endpoint accepts the provider-independent eight-dataset package over HTTPS, validates format/version, exact dataset inventory, schema version 1, object records, record counts, and canonical SHA-256 digests, then encrypts the complete package with the active versioned AES-256-GCM key before writing it to Dropbox.
- Objects use deterministic `/snapshots/{snapshotId}.json` paths. A duplicate ID or ambiguous upload retry is accepted only after downloading the existing object, authenticating/decrypting it with owner/snapshot/key-version AAD, and matching its plaintext digest to the attempted package.
- The Worker reads every newly uploaded object back and verifies its authenticated plaintext digest before returning success. Listing returns snapshot IDs, Dropbox modification timestamps, and object sizes. Download authenticates/decrypts and revalidates the full package before returning it to the authorized app session.
- Retention is capped at 30 objects. Deletion runs only after the just-uploaded object passes read-back verification and appears as the newest Dropbox object; it preserves that new verified copy and keeps the other newest objects. No monthly archive tier is introduced.
- Dropbox 429 and 5xx responses and network failures receive bounded retries. Upload retries are idempotent; revoked refresh credentials fail with a reauthorization-required response. Request/package size is bounded and Dropbox errors are not exposed as raw provider responses.
- Automated adapter tests cover refresh-token use, encrypted upload/read-back/list/download, duplicate snapshot IDs, corrupted objects, invalid package checksums, revoked credentials, owner-scoped token read/update, authenticated-route protection, and 30-object retention.
- Final code implementation SHA: `fc9738cd6712fb7e4be09b7ff319e66a856693f2`.
- PWA CI `52637866863`: SUCCESS on the exact code SHA — formatting, app/Worker typechecks, Wrangler 4.177.0 dry-run, lint, **53 test files / 266 tests**, and production build.
- Android workflow `52637861367`: SUCCESS on the exact code SHA; Android-specific jobs correctly skipped for Worker/docs-only changes.
- No live Dropbox connection or production deployment is claimed. Cloudflare/Dropbox provisioning and production secrets remain external prerequisites. App UI/scheduling is Delivery 4C; replacement-device restore orchestration is Delivery 4D.

## 8. Delivery sequence and exit gates

1. **4A — Worker and security foundation:** Worker project/configuration, OAuth state/code flow, single-owner account binding, encrypted refresh-token persistence, key-versioned authenticated encryption, request contracts, secret/deployment runbook, and security tests.
2. **4B — Dropbox storage adapter:** App Folder integration, verified encrypted upload/download, listing, idempotent retry, quota/rate-limit handling, and retention safety.
3. **4C — App integration and scheduling:** backup settings/connect/disconnect/status UI, platform-neutral orchestration, PWA opportunistic trigger, Android scheduled work, and no-network/no-auth failure isolation.
4. **4D — Restore and replacement-device flow:** list compatible snapshots, explicit confirmation, authorized download/decrypt, then existing restore engine; exercise device-loss/replacement scenarios.
5. **4E — Hardening and acceptance:** OAuth/security review, key escrow/rotation drill, corruption/revocation/outage tests, retention tests, physical Android acceptance, docs and exact-head CI.

Delivery 4 is complete only when the full end-to-end backup and replacement-device restore flow is verified. A green build or successful upload alone is not completion.

## 9. Explicit exclusions

No live cloud sync, multi-driver or multi-vehicle support, multiple Dropbox accounts, user-managed keys, user-visible recovery secrets, separate app login, OPAQUE/PIN/ARK backup authentication, microservices, message brokers, D1 backup catalogue, incremental backup chains, automatic restore, or cloud merge.

## Delivery 4C — app integration and daily scheduling

The Backup destination is now part of application navigation. It provides Dropbox connect/disconnect, connection state, last verified backup, manual backup, and remote snapshot history. OAuth uses the fixed PWA/Android callback URIs and one-time ticket exchange. The 30-day bearer session is stored encrypted at rest: Android Keystore AES-GCM, or PWA IndexedDB with a non-extractable WebCrypto wrapping key. The token is not stored in localStorage or a URL.

Snapshot creation remains provider-independent and uses the existing BackupEngine. The last-success timestamp changes only after the Worker confirms a verified upload. PWA backup is opportunistic on app launch, foreground resume, and connectivity restoration. Android WorkManager schedules a connected daily due marker; the app captures/uploads on the next resume so WebView drafts and pending commands are included. Exact wall-clock execution is not promised while the OS/browser suspends the app.

## Delivery 4D — explicit replacement-device restore

The Backup screen lists remote snapshots. A selected object is downloaded and fully validated against the registered eight-dataset inventory before the destructive confirmation prompt. The prompt names the snapshot timestamp and source platform and explains that local data will be replaced. Cancel performs no mutation. Confirmed restore uses the existing BackupRestoreEngine and platform adapter, including safety snapshot, durable restore journal, replacement, read-back verification, commit, and rollback/fail-closed recovery. There is no merge or automatic restore.

CI verifies the software integration. Production OAuth, live Dropbox upload/download, physical replacement-device acceptance, and key escrow/restore drills require the external Cloudflare/Dropbox setup and physical devices; they are not claimed as CI-tested.

## Cloudflare Preview and Production environment separation

The Worker configuration now requires an explicit Wrangler environment:

- Preview Worker: `sam-travels-backup-preview`, URL `https://sam-travels-backup-preview.amtalwalkar.workers.dev`.
- Production Worker: `sam-travels-backup`, URL `https://sam-travels-backup.amtalwalkar.workers.dev`.

Preview and Production have separate Worker deployments, Durable Object namespaces, fixed OAuth callback URLs, PWA return URIs, and origin allow-lists. The project uses exactly one Dropbox App Folder application; register both Worker callback URLs in that same app and reuse its app key/secret. For the pre-launch phase, use one initial token-encryption key, one backup keyring, and the existing `/snapshots` location configured by `BACKUP_ROOT_PATH`; operate Preview only and leave Production dormant. The Preview PWA return URI targets the confirmed Pages branch alias `https://integration-backup-foundatio.sam-travels-driver.pages.dev/backup/oauth/callback`. Production currently targets `https://sam-travels-driver.pages.dev`. Before launch, introduce separate Production encryption keys and set distinct single-folder `BACKUP_ROOT_PATH` values (for example, `/preview-snapshots` and `/production-snapshots`), then verify isolation and recovery before enabling Production backup traffic.

Set `VITE_BACKUP_WORKER_URL` as a plain-text build variable separately in Cloudflare Pages Preview and Production:

- Preview: `https://sam-travels-backup-preview.amtalwalkar.workers.dev`
- Production: `https://sam-travels-backup.amtalwalkar.workers.dev`

The app fails closed when this variable is absent; it does not silently route an unconfigured Preview build to Production. Rebuild Pages after changing the variable. Never put Dropbox credentials or encryption keys in Pages build variables; those remain isolated Cloudflare Worker Secrets. CI performs Wrangler dry-run validation for both Worker environments and never deploys either.
