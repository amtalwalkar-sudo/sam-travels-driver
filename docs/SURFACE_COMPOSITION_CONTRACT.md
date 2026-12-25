# Surface Composition Contract

## Purpose

A screen is composed from independently owned presentation surfaces inside named, responsive regions. The composition decides which region contains a surface, its order, and its responsive span. It does not decide what the surface means or how its business workflow operates.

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

Registry operations do not mutate caller-owned data. Duplicate identities and invalid ownership identifiers are rejected.

A registered surface may be absent from a particular composition. Registration describes what a feature makes available; composition describes what a screen currently displays.

## Region and placement contract

A composition has two independent parts:

- Region definitions describe actual responsive containers, their stable IDs, order, and responsive column spans.
- Surface placements assign a registered surface to one region, with an order and responsive column spans inside that region.

The composition layer groups each region's surfaces into a real nested layout container. Moving a surface changes its region membership; it is not merely a CSS label change. Reordering changes its order within the selected region.

The composition validates unknown surface or region references, duplicate surface placements, duplicate region identities, duplicate region/placement orders, invalid identifiers, and invalid responsive spans.

Changing region membership, order, or responsive spans must not require changes to the surface implementation. Removing a surface from composition must not delete its feature definition or affect another surface. Empty regions are not rendered as visible placeholders.

## Change boundaries

- Surface code may change its own presentation and explicit input contract.
- Composition code may change region membership, order, and responsive layout.
- Feature/application contracts own workflow behavior and shared state.
- The App Shell owns cross-feature presentation hosting; it does not own feature business logic.
- Navigation registration is a separate contract defined in [Navigation Registry Contract](./NAVIGATION_REGISTRY_CONTRACT.md).
- Protected global controls and shell slots are defined in [App Shell Composition Contract](./APP_SHELL_COMPOSITION_CONTRACT.md).

## Extension procedure

1. The owning feature defines a surface with a stable ID.
2. The application composition registers that definition.
3. A screen composition defines responsive regions and places surfaces inside them.
4. Surface and region spans are configured at the composition boundary.
5. Tests prove surfaces can be added, removed, moved between real regions, and reordered without changing unrelated definitions.
6. Existing workflow regression tests remain green.

Do not create placeholder surfaces for features that do not yet exist. Do not introduce a generic plugin framework, runtime drag-and-drop editor, or speculative dependency container to satisfy this contract.
