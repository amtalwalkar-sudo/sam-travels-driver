# Reverse geocoded GPS addresses

## Runtime boundary

The app saves the original GPS snapshot locally first. Address enrichment is optional secondary work and never participates in shift, trip, cancellation, or fuel business commits.

Geoapify is the first provider adapter. The application manager depends only on the provider-independent reverse-geocoding contract and the local location-enrichment repository. To replace the provider, implement that contract and change the adapter selected in src/app/addressEnrichment.ts. Do not change GPS capture, domain models, persistence consumers, or Timeline UI to accommodate a provider response.

## Native floating-overlay GPS snapshots

The floating Android service obtains its one point-in-time fix directly through
Android's LocationManager. It sends only raw coordinates, accuracy, and capture
time to the private overlay WebView. The shared TypeScript canonicalization
boundary assigns the stable snapshot ID and pending status. PWA geolocation uses
that same factory, so both paths produce the identical persisted snapshot shape
without independently generating identities.

Both paths then pass through the same Driver Operations Engine and the same
SQLite source of truth. The private overlay WebView does not start a second
Address Enrichment Manager. Pending snapshots from either capture path are
discovered by the existing manager when the main app starts or returns to the
foreground (or on another legitimate connectivity trigger while foregrounded).
Address enrichment updates the existing parent record by snapshot ID; it never
creates a new coordinate or merges separate captures. No separate database,
geocoding queue, or background geocoding service is added to the floating overlay.

## API key configuration

The build reads the optional Vite variable VITE_GEOAPIFY_API_KEY. The repository includes .env.example as a name-only template.

For GitHub Actions builds, configure a repository Actions secret named VITE_GEOAPIFY_API_KEY. The PWA, Android debug/emulator build, and signed Android release workflows pass this value to the Vite build. If it is absent, the app still builds and operates normally; address enrichment remains disabled and snapshots stay pending until a configured build is installed.

A key embedded in PWA JavaScript or an APK is public and extractable. Storing it as a GitHub secret prevents accidental source-control disclosure; it does not make the runtime key secret. Create a dedicated Geoapify project key for this app, restrict browser/PWA origins to the actual hosted origin, and apply the narrowest supported Android WebView origin restriction (the current Capacitor Android origin is expected to be https://localhost; verify the generated WebView origin before configuring it). Geoapify's documented restrictions do not bind a key cryptographically to an Android package name or signing certificate. Keep conservative project quota limits and monitor usage. Do not use a privileged account credential.

Do not put the key in source code, commit a populated .env file, or send driver identity, shift, trip, fare, cancellation, or fuel data to the provider. Requests contain only coordinates and necessary geocoding parameters.

## Address display and attribution

Timeline displays the primary road/locality/place line and secondary neighbourhood/city line. Every provider-matched address is explicitly labelled approximate; the original GPS coordinates remain authoritative. GPS accuracy is shown when available, and missing accuracy is called out. Full formatted address is expandable when present. Pending or unresolved snapshots continue to show their original coordinates and GPS accuracy. If the provider reports a matched address distance, Timeline discloses that distance rather than presenting a nearby match as the exact GPS point.

Attribution is normalized into generic per-address metadata by the provider adapter and stored with the address. Timeline renders those stored attribution items without naming or depending on a provider. Geoapify results include Powered by Geoapify and © OpenStreetMap contributors. Keep the required links and attribution visible.

## Processing and failure policy

- Capacitor Network status events trigger Android processing; browser online/offline events are PWA triggers.
- Application startup and foreground return are additional legitimate triggers.
- Online state is only a hint. The actual reverse-geocoding request is the provider reachability check; there is no separate ping.
- Requests use bounded batches and concurrency. Failed snapshots remain pending.
- No polling, persisted retry timestamp, retry scheduler, exponential backoff, outbox table, or permanent background service exists.
- A request timeout bounds an individual network call; it is not a retry timer.
- CI uses fake providers and never calls Geoapify.

## Provider replacement

The provider-specific implementation belongs only in src/infrastructure/geocoding. The provider selection is composed in src/app/addressEnrichment.ts. Keep provider response fields out of the domain contract. The domain stores normalized address lines, optional full address, optional match distance, and generic attribution items. It does not store Geoapify response objects.

## Processing limits

The shared manager processes at most 12 snapshots in one batch, with concurrency 3, and at most 60 snapshots per legitimate trigger. It discovers pending snapshots from the existing parent-record stores and does not create a separate queue. A request timeout bounds each provider call; it is not a retry timer. Failed snapshots remain pending until another legitimate trigger.

## Live validation status

Automated CI uses fake providers only; it never calls Geoapify. Before physical-phone acceptance, configure the dedicated `VITE_GEOAPIFY_API_KEY` build secret and verify:

- Reverse-geocoding quality at representative locations in the intended Maharashtra operating area.
- The actual PWA origin restriction and Android WebView origin restriction on the installed app.
- Provider quota limits and required attribution in the deployed UI.

Do not treat a client-side API key as secret: it is extractable from the PWA bundle or APK. The optional key is injected at build time and is not committed to the repository. If absent, enrichment remains disabled and GPS snapshots continue to work normally as pending records.

## Canonical capture identity and single-owner persistence — verified 2026-12-29

Every new GPS capture is normalized through the shared
`canonicalizeGeoLocationCapture` domain factory. The PWA capture adapter and
the native-overlay command adapter use that same factory and produce the same
pending snapshot shape: one capture ID, latitude, longitude, capture time,
optional accuracy, and pending address status. The native Android service
transports the raw location fix; it does not create a second snapshot identity
or a second coordinate.

Snapshot ownership follows the operational lifecycle:

- A pickup-start or pickup-arrival capture is initially owned by the active
  shift while the driver is on the pickup leg.
- Starting a trip transfers those pickup captures to the trip and clears them
  from the shift in the same persistence transition.
- Cancelling a pickup transfers its pickup-start and pickup-arrival captures
  to the cancellation record and clears them from the shift.
- A separate cancellation-action capture remains the cancellation's
  `location`. When an unfinished pickup is closed by ending the shift, the
  end-of-shift capture remains on the shift's `endLocation`; it is not copied
  into the cancellation.
- Reverse geocoding enriches the existing snapshot by ID. It never captures a
  new coordinate, merges distinct captures because their coordinates match,
  or creates a second location record.

The cancellation pickup-start snapshot is persisted as
`pickup_location_json` in Android SQLite. The native database schema is now
version 15, with an additive v14→v15 migration. Browser IndexedDB stores the
same cancellation property in its existing record. Pending discovery and
address updates include cancellation-owned pickup snapshots on both platforms.

New transitions have one owning operational record per capture. Legacy records
remain readable; Timeline retains a fallback for pre-transfer cancellation
records, and enrichment continues to update legacy references by their
existing snapshot ID. No destructive historical rewrite is performed.

Automated verification is recorded in the Delivery 5 final hardening section
of `docs/ROADMAP.md` and `docs/IMPLEMENTATION_EXECUTION_PLAN.md`.
