# UI Architecture Implementation Contract

This document is the standing implementation instruction for future Sam Travels Driver screen and shell work.

## Non-negotiable rules

1. Build and reuse the typed composition contracts before adding one-off screen wiring.
2. Keep surface identity stable and ownership explicit.
3. Keep surface definitions separate from screen placement and order.
4. Keep presentation composition separate from business behavior, persistence, validation, and operational state.
5. Moving a surface must change its actual region membership, not just its presentation class.
6. Never let a surface read or modify another feature's internal implementation.
7. Use stable application-facing contracts for shared operations and data.
8. Keep the App Shell generic. Feature-specific business logic belongs to the feature and application layers.
9. Keep shell regions, global controls, and navigation independently configurable when those contracts are introduced.
10. Protect required global controls and essential driver workflow actions from accidental removal or hiding.
11. Prefer small, focused modules. Do not introduce a framework or abstraction without a demonstrated need.
12. Do not add empty placeholders for speculative future modules.
13. Do not implement an in-app drag-and-drop editor unless explicitly requested.

## Required workflow for every UI extension

1. Inspect the existing contracts and identify the owning feature.
2. Add or update the feature-owned surface definition.
3. Register the surface through the shared registry.
4. Place it through composition configuration; do not hardcode it into unrelated screens.
5. Define responsive spans at the composition boundary.
6. Add tests for registration, removal, placement, reordering, and relevant breakpoints.
7. Run existing driver workflow regression tests.
8. Update the architecture documentation if a contract changes.
9. Report implementation and verification separately. Never describe an untested behavior as verified.

## Scope protection

A visual rearrangement must not change Driver Operations Engine commands, validation, local persistence, transaction boundaries, idempotency, offline behavior, or PWA/Android shared workflow state.

Do not rewrite working application or domain code merely to make a visual composition change easier. If a contract change genuinely requires a cross-layer change, document the reason and add regression tests before merging.

## Truthful progress reporting

For every milestone, report each requirement using these distinct states:

- **Implemented:** code exists in the target branch or merged commit.
- **Tested:** a relevant automated test exercises the behavior.
- **CI verified:** the relevant required GitHub Actions checks passed on the exact commit being reported.
- **Device verified:** a physical-device acceptance test was actually performed. Never infer this from a successful Android build.
- **Remaining:** code, tests, CI, or device verification is still outstanding.

Always include the branch or PR, changed files, test evidence, CI run and commit SHA when available. State blockers plainly. Do not claim completion based only on a plan, code diff, local reasoning, or an earlier commit's green CI.

## Milestone sequencing

- Run 1: independent surface registry, composition contract, tests, and this documentation.
- Run 2: configurable App Shell, header slots, global controls, and responsive shell regions.
- Run 3: independent navigation registry and integration of the composition contracts.
- Run 4: cross-contract regression suite, failure fixes, CI, merge, and final-main verification.

A milestone is not complete merely because its documentation is merged. The implementation, tests, and required CI evidence must support the documented behavior.
