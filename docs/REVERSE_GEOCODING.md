# Reverse geocoded GPS addresses

## Runtime boundary

The app saves the original GPS snapshot locally first. Address enrichment is optional secondary work and never participates in shift, trip, cancellation, or fuel business commits.

Geoapify is the first provider adapter. The application manager depends only on the provider-independent reverse-geocoding contract and the local location-enrichment repository. To replace the provider, implement that contract and change the adapter selected in src/app/addressEnrichment.ts. Do not change GPS capture, domain models, persistence consumers, or Timeline UI to accommodate a provider response.

## Native floating-overlay GPS snapshots

The floating Android service captures locations directly through Android's
LocationManager, rather than through the PWA geolocation helper. Those snapshots
are created with a unique ID and addressStatus pending, then persisted by the
existing Driver Operations Engine into the existing SQLite shift/trip/cancellation
records. They are not given a separate database or geocoding queue.

The private overlay WebView does not start another Address Enrichment Manager.
Pending overlay snapshots are discovered when the main app starts or returns to
the foreground (or on another legitimate connectivity trigger while it is
foregrounded). This keeps geocoding event-driven and avoids adding a background
geocoding service to the floating overlay.

## API key configuration

The build reads the optional Vite variable VITE_GEOAPIFY_API_KEY. The repository includes .env.example as a name-only template.

For GitHub Actions builds, configure a repository Actions secret named VITE_GEOAPIFY_API_KEY. The PWA, Android debug/emulator build, and signed Android release workflows pass this value to the Vite build. If it is absent, the app still builds and operates normally; address enrichment remains disabled and snapshots stay pending until a configured build is installed.

A key embedded in PWA JavaScript or an APK is public and extractable. Storing it as a GitHub secret prevents accidental source-control disclosure; it does not make the runtime key secret. Create a dedicated Geoapify project key for this app, restrict browser/PWA origins to the actual hosted origin, and apply the narrowest supported Android WebView origin restriction (the current Capacitor Android origin is expected to be https://localhost; verify the generated WebView origin before configuring it). Geoapify's documented restrictions do not bind a key cryptographically to an Android package name or signing certificate. Keep conservative project quota limits and monitor usage. Do not use a privileged account credential.

Do not put the key in source code, commit a populated .env file, or send driver identity, shift, trip, fare, cancellation, or fuel data to the provider. Requests contain only coordinates and necessary geocoding parameters.

## Address display and attribution

Timeline displays the primary road/locality/place line and secondary neighbourhood/city line. Full formatted address is expandable when present. Pending or unresolved snapshots continue to show their original coordinates and GPS accuracy. If the provider reports a matched address distance, Timeline discloses that distance rather than presenting a nearby match as the exact GPS point.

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
