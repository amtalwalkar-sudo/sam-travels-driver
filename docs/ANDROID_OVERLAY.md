# Native Android floating bar

## First implementation boundary

The first overlay increment is a **draggable, read-only shortcut shell**. It is deliberately not yet the swipeable trip-event/fare interface.

- The user explicitly grants Android's display-over-other-apps permission.
- The user starts and stops the floating bar from the Sam Travels app.
- Android runs the bar as a foreground service with a visible notification.
- The bar reads the active-shift indicator from the same `DriverStateDatabase` used by the Capacitor repository bridge and refreshes that read-only indicator every two seconds while visible. A database read failure is shown as unavailable rather than incorrectly claiming there is no active shift.
- Tapping the bar opens the main driver workspace.
- The bar does not create, edit, or complete operational records.

All operational commands continue through the TypeScript Driver Operations Engine. The native service is not allowed to duplicate shift, trip, fare, or fuel business rules. This first increment proves the native overlay host, permission path, service lifecycle, draggable WindowManager surface, and shared local read path before interactive trip controls are added.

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
