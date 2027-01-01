# Dual-environment acceptance and release gates

Status: acceptance automation added for review; external service provisioning and physical-device acceptance remain independently required.

<!-- prettier-ignore-start -->

## Governing rule

Test and Production are two independently accepted deployments of one functional baseline. A pass in one environment never grants a pass in the other.

The intentional application-functionality difference is fixed:
- Test exposes the Reset operation for disposable test data.
- Production does not expose Reset and its Worker rejects snapshot-wide deletion.
- All other driver functionality and workflows must remain equivalent. Credentials, API keys, Worker deployments, OAuth registrations, owner bindings, storage namespaces, backup data and encryption material remain environment-specific.

## Automated checks

The GitHub Actions workflow `.github/workflows/environment-acceptance.yml` runs manually and on a daily schedule. It checks both configured Worker URLs independently:

1. URL identity is pinned to the expected Test or Production Worker hostname.
2. Health endpoint responds with the expected environment payload and response header.
3. CORS allows the Android WebView origin (`https://localhost`), the legacy Capacitor origin (`capacitor://localhost`), and the matching PWA origin.
4. OAuth preflight succeeds for both origins.
5. OAuth-start completes Worker configuration validation and returns a Dropbox authorization URL.
6. The unauthenticated reset boundary is correct: Test returns 401 (route exists but requires a session); Production returns 404 (route disabled).
7. The live Geoapify key returns a usable reverse-geocoding response for a fixed public Mumbai test coordinate.

Required GitHub Actions secret:
- `VITE_GEOAPIFY_API_KEY` — currently shared Geoapify build key used by the app.

The Worker endpoints are fixed public service URLs in the workflow, not secrets.

The OAuth-start smoke check creates only a short-lived, unconsumed OAuth state record (10-minute expiry). It does not authorize a Dropbox account, exchange tokens, or upload, restore, or delete snapshots. The reset-boundary probes carry no bearer token and cannot delete data.

The Geoapify smoke check makes one reverse-geocoding request against a fixed public coordinate. It does not send driver, trip, fare, cancellation, fuel or other operational data.

## Required real integration acceptance

Automated service probes are necessary but are not sufficient. The following remain separate gates:

### Test environment
- Driver workflows and forms: verify the Test app on the real phone.
- GPS capture and Timeline: verify on the affected/current build.
- Geoapify: verify actual Android WebView origin, address quality and attribution.
- Dropbox OAuth: complete Android authorization with the Test Dropbox app.
- Backup upload/list/download: use disposable Test records.
- Restore: restore into Test only.
- Offline/relaunch/process recovery: verify on the real phone.
- Reset: must be available and Test-only.

### Production environment
- Driver workflows and forms: verify the Production app on the real phone.
- GPS capture and Timeline: verify on the affected/current build.
- Geoapify: verify actual Android WebView origin, address quality and attribution.
- Dropbox OAuth: complete Android authorization with the Production Dropbox app.
- Backup upload/list/download: use disposable, controlled Production verification data only.
- Restore: restore into Production only, then return to the approved empty state before release.
- Offline/relaunch/process recovery: verify on the real phone.
- Reset: must be absent; the Worker route must return 404.

Do not run a Test reset against Production. Never share Dropbox authorization, Worker owner bindings, Durable Object namespaces, storage or encryption keys between environments.

## Promotion and release rule

1. Run normal CI and Android build/instrumentation gates on the proposed shared code.
2. Run this dual-environment smoke workflow; both environments must pass independently.
3. Complete outstanding real-phone acceptance for each installed app. Reuse existing passing evidence only when it applies to the exact current build and configuration; repeat only checks affected by a change or lacking current evidence.
4. Complete Android Dropbox OAuth and backup/restore separately in each environment.
5. Confirm Production is empty and no Test artifacts, credentials or backups are referenced by Production.
6. Only then consider promotion/build/release. This workflow never deploys a Worker, changes Cloudflare settings, promotes branches, publishes an APK, or mutates Production data.

## Limits

GitHub Actions cannot prove that a real phone's installed WebView, OS permissions, overlay lifecycle, or user-driven Dropbox consent works. Nor can an HTTP smoke test prove backup recovery end-to-end. Those require real-device checks. Cloudflare and Dropbox provisioning must be completed in their respective dashboards; no secret value belongs in chat or source control.

<!-- prettier-ignore-end -->
