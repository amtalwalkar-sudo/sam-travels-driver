# UI Architecture Verification Contract

## Verification principles

Verification must exercise behavior, not only inspect component markup or rely on documentation. Each contract must have focused unit tests and integration tests at the boundary where it is used.

## Surface registry tests

- Register surfaces owned by different features.
- Prove registration returns a new registry and does not mutate the original.
- Remove one surface and prove unrelated surfaces remain registered.
- Reject duplicate IDs, malformed IDs, and missing ownership.

## Composition tests

- Render independent registered surfaces from composition configuration.
- Add and remove a surface without modifying another surface definition.
- Reorder surfaces and verify rendered order.
- Move a surface between named regions without changing its identity, component, or owner.
- Reject unknown surface references, duplicate placements, duplicate order values, and incomplete reorder requests.
- Verify responsive column spans remain associated with the intended surface after reordering.

## App Shell tests (Run 2)

- Register, remove, and reorder header slots.
- Compose main content from registered surfaces.
- Verify global controls remain in protected shell-owned locations.
- Verify the global Fuel shortcut remains present across driver states and responsive breakpoints once implemented.
- Verify shell composition changes do not alter feature workflow behavior.

## Navigation tests (Run 3)

- Register and remove destinations independently.
- Reject duplicate or malformed destination IDs.
- Verify active destination selection and deterministic fallback when a destination is removed.
- Verify destination ordering and interaction.
- Verify adding a destination does not require editing unrelated feature components.

## Regression tests (Run 4)

- Run all existing Driver Operations Engine and Drive restoration/workflow tests.
- Verify UI composition does not change application commands, persistence calls, transaction outcomes, or offline workflow behavior.
- Run formatting, TypeScript typecheck, ESLint, Vitest, and production build.
- Confirm all required GitHub Actions checks pass on the exact final `main` SHA after merge.

## Evidence and reporting

For each requirement, report separately whether it is implemented, covered by a test, CI verified, and (where applicable) device verified. Include exact commit SHA, PR link, workflow run ID, check conclusions, and test totals. Do not claim physical Android verification unless a physical device was used for that test.
