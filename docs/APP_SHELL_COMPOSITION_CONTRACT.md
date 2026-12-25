# App Shell Composition Contract

## Purpose

The App Shell is a configurable presentation host. It owns shared chrome and layout coordination, but it does not own feature business rules, feature state, or persistence.

The shell is configured by the application composition. This is developer-controlled composition, not an in-app drag-and-drop editor.

## Header slots

The header has three independently configurable slot regions:

- `leading`
- `center`
- `trailing`

Each slot has a stable ID, an owning feature or shell owner, a component, and an explicit order within its region. Adding, removing, or reordering a slot changes composition configuration, not the unrelated slot implementation.

A slot must not access another feature's internal state or storage. Shared behavior is supplied through explicit component contracts and application-facing operations.

## Global controls

Global controls are independently registered shell slots rendered in the shared header control area. Their stable IDs are unique across all header slots and global controls.

The composition may declare required global control IDs. The shell rejects a composition that omits any required control. This is the protection mechanism for persistent controls such as the future Fuel shortcut: once the owning feature registers the Fuel control, the application composition must declare `fuel` as required so it cannot be accidentally removed during unrelated layout changes.

This milestone establishes the control registration and protection contract. It does not invent a placeholder Fuel workflow before the Fuel feature exists.

## Responsive content regions

The main content area receives the existing responsive region configuration. Each region retains its stable ID, reading order, responsive column spans, and independent content component.

Header slots and global controls are composed separately from content regions. Rearranging content must not alter header controls, and changing header slots must not change feature content or driver workflow state.

## Validation

The shell composition validates:

- Stable lowercase kebab-case slot IDs and owner IDs.
- Unique slot IDs across all shell regions.
- Unique non-negative order values within each slot region.
- Presence of every required global control.
- Valid responsive content region identities and column spans.

Invalid composition fails immediately rather than silently hiding a required control or rendering ambiguous order.

## Extension rules

1. A feature owns the component it registers.
2. The application composition places that component in a shell slot.
3. Global controls are registered separately from screen content.
4. Required global controls are declared explicitly and tested.
5. Responsive layout is configured at the shell/content composition boundary.
6. The App Shell remains presentation-only and does not become a second workflow engine.

Navigation destination registration is a separate contract and is implemented in Run 3.
