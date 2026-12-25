# Surface Composition Contract

## Purpose

A screen is a composition of independently owned presentation surfaces. The composition decides where and in what order a surface appears; it does not decide what the surface means or how its business workflow operates.

This contract is developer-configurable composition. It does not require an in-app drag-and-drop editor.

## Ownership and identity

- Every surface has a stable, unique, lowercase kebab-case `id`.
- Every surface declares its owning feature through `featureId`.
- The owning feature owns the component and its presentation behavior.
- A surface must not reach into another feature's internal state, storage, or component implementation.
- Shared operational behavior must be accessed through application-facing contracts and the Driver Operations Engine.
- A surface component is presentation only. It must not become a second authority for business rules or persisted workflow state.

## Registry contract

`createSurfaceRegistry` validates a set of surface definitions.
`registerSurface` returns a new registry with one additional definition.
`unregisterSurface` returns a registry without the selected definition.

Registry operations do not mutate the caller's array or the existing definitions. Duplicate identities and invalid ownership identifiers are rejected.

A registered surface may be absent from a particular composition. Registration describes what a feature makes available; composition describes what a screen currently displays.

## Composition contract

A `SurfacePlacement` references a registered surface and supplies:

- `regionId`: named presentation region such as `primary` or `supporting`.
- `order`: unique, non-negative position in the screen composition.
- Optional responsive column spans and presentation class names.

The composition layer validates unknown references, duplicate placements, invalid region identifiers, and ambiguous ordering. It creates layout regions from the registry and placement data without changing the registered component or its feature ownership.

Changing placement, order, or responsive spans must not require changes to the surface implementation. Removing a surface from composition must not delete its feature definition or affect another surface.

## Change boundaries

- Surface code may change its own presentation and explicit input contract.
- Composition code may change placement and responsive layout.
- Feature/application contracts own workflow behavior and shared state.
- The App Shell owns cross-feature presentation hosting; it does not own feature business logic.
- Navigation registration is a separate contract and is implemented in the later shell/navigation milestone.
- Protected global controls and shell slots are governed by the App Shell contract in that later milestone.

## Extension procedure

1. The owning feature defines a surface with a stable ID.
2. The application composition registers that definition.
3. A screen composition places the surface in a named region and assigns an order.
4. Responsive spans are configured at the composition boundary.
5. Tests prove the new surface can be added, removed, moved, and reordered without changing unrelated definitions.
6. Existing workflow regression tests remain green.

Do not create placeholder surfaces for features that do not yet exist. Do not introduce a generic plugin framework, runtime drag-and-drop editor, or speculative dependency container to satisfy this contract.
