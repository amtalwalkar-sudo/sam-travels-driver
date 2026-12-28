/**
 * Restore the native floating bar after a successful business commit.
 *
 * Overlay presentation is best-effort: it must never turn a durable business
 * result into a reported submission failure.
 */
export async function restoreOverlayAfterCommittedAction(
  restoreSwipeBarAfterFormSubmit: () => Promise<void>,
): Promise<void> {
  try {
    await restoreSwipeBarAfterFormSubmit()
  } catch {
    // The business operation is already committed; presentation may recover later.
  }
}
