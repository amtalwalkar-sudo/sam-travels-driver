# Navigation Registry Contract

## Purpose

Navigation destinations are registered independently from the App Shell and from feature screen implementations. The registry defines which destinations are available, which feature owns each destination, and the order in which destinations appear.

The App Shell hosts navigation. It does not define destination identities or own feature navigation rules.

## Destination contract

Each destination has:

- A stable, unique lowercase kebab-case `id`.
- A `featureId` identifying the registered feature that owns the destination and supplies its screen.
- A non-empty user-facing label.
- A unique, non-negative display order.

A destination cannot reference an unregistered feature. Destination IDs are stable contracts and must not be derived from labels or array positions.

## Registry operations

- `createNavigationRegistry` validates the initial registry and its default destination.
- `registerNavigationDestination` returns a new registry with an additional destination.
- `unregisterNavigationDestination` removes one destination and chooses a deterministic replacement default if necessary.
- `reorderNavigationDestinations` changes display order without changing destination identity or feature ownership.
- `resolveActiveDestination` resolves stale or removed active IDs to the configured default.
- `getOrderedNavigationDestinations` returns a display-ordered copy.

Registry updates do not mutate the source registry. The final remaining destination cannot be removed.

## Selection and fallback

The registry always has at least one destination and a valid default destination ID.

If the active destination is removed or no longer exists, the default destination becomes active. If the default itself is removed, the first remaining destination by configured order becomes the new default. Reordering does not silently change the default.

## Feature independence

A feature registers its destination through the registry. Adding a destination must not require editing App Shell internals or unrelated feature components.

The registry references feature IDs, not React components or feature-internal state. The application resolves the selected destination to its feature screen. Business behavior remains in the feature and application layers.

## Extension rules

1. Register the feature before registering a destination that references it.
2. Assign a stable destination ID and explicit order.
3. Register the destination through the navigation registry.
4. Verify default selection, active selection, removal fallback, and ordering.
5. Keep the App Shell as a generic navigation host.
6. Do not create placeholder destinations for unimplemented features.
