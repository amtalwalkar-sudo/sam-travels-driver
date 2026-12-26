# Native Android floating bar

## Current implementation boundary

The native overlay is a state-aware companion, not a second workflow engine.

- Android's display-over-other-apps permission is requested during app startup. Granting it is optional for core shift and trip operations.
- A successfully committed shift start activates the foreground overlay service automatically; a successfully committed shift end closes it.
- Android runs the bar as a foreground service with a visible notification.
- The bar reads the active shift and current driver state from the same `DriverStateDatabase` used by the Capacitor repository bridge and refreshes the state/timer while visible.
- The full-width bar presents the current state's valid dominant action. Cancel Pickup is shown only at At Pickup.
- A compact FUEL action is always available and hands off to the shared PWA Fuel form. Fare, cancellation, and fuel forms are not implemented as duplicate native business forms.
- The bar does not create, edit, or complete operational records directly. All commands and writes use the shared TypeScript Driver Operations Engine and repository contracts.

The service owns only native presentation, gesture handling, and lifecycle. Business rules, validation, and operational persistence remain in the shared application/domain layers.

## Android lifecycle and permission notes

Android can stop a foreground service or terminate the app process. The notification makes the service visible to the user; it does not guarantee uninterrupted execution. The service is restartable and reads durable state again when recreated. Overlay permission can be revoked at any time and must be checked before every start.

The service uses Android's `specialUse` foreground-service category with a declared subtype because the user-visible floating driver control is not a data transfer or media playback task. Distribution policy and device-specific permission behavior still need real-device verification.

## Acceptance still pending

- Install and launch on a physical Android device.
- Grant/revoke overlay permission and verify the app reports the actual state.
- Display the bar above another app; drag it; tap to reopen Sam Travels.
- Verify the label updates within approximately two seconds after a shift is committed through the Driver Operations Engine, without restarting the overlay.
- Stop/restart the service and verify it re-reads persisted state.
- Return to the app after Android revokes or restores overlay permission; verify the foreground reconciliation stops or restarts the companion without changing shift data.
- End a shift while a service start is still pending; verify serialized reconciliation leaves the overlay stopped.
- Verify behavior after process termination and device reboot.
- Implement the swipeable trip-event/fare interface only after the shared command bridge is designed and tested.

## Global Fuel action

The expanded native bar also exposes a compact **FUEL** action as a deliberate global utility exception to the one-dominant-driving-action rule. It is always available during an active shift, including Passenger Trip.

- Tapping FUEL minimizes the native bar to its timer bubble and opens the same PWA Fuel form used by the app-header shortcut.
- The form writes through the shared Driver Operations Engine and the same local SQLite/IndexedDB repository contract; the overlay must not create fuel records directly.
- The fuel form records CNG quantity, unit price, calculated total, odometer, event/record timestamps, and the Partial Tank Fill flag.
- Closing or successfully saving the form restores the expanded bar when the service is still running.
- Opening/saving/cancelling Fuel must not mutate the current shift, trip, state timer, or pending operational form.
- Verify this handoff physically on Android in Going to Pickup, At Pickup, Passenger Trip, and Fare Pending.
