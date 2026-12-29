export type BrowserRecoveryState = {
  drafts: Array<{ key: string; value: string }>
  pendingCommands: Array<{ key: string; value: string }>
  fingerprint: string
}

/** Captures recoverable browser/WebView localStorage state without mutation. */
export function captureBrowserRecoveryState(): BrowserRecoveryState {
  const storage = globalThis.localStorage
  if (!storage) {
    throw new Error(
      'Browser recovery storage is unavailable; backup cannot be complete.',
    )
  }
  const drafts: BrowserRecoveryState['drafts'] = []
  const pendingCommands: BrowserRecoveryState['pendingCommands'] = []
  const fingerprintEntries: Array<[string, string]> = []
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (!key) continue
    const isDraft =
      key.startsWith('sam-travels:fare-draft:') ||
      key.startsWith('sam-travels:cancellation-draft:')
    const isPendingFuelWrite =
      key === 'sam-travels-driver:pending-fuel-write:v1'
    if (!isDraft && !isPendingFuelWrite) continue
    const value = storage.getItem(key)
    if (value === null) continue
    fingerprintEntries.push([key, value])
    if (isDraft) drafts.push({ key, value })
    if (isPendingFuelWrite) pendingCommands.push({ key, value })
  }
  fingerprintEntries.sort(([left], [right]) => left.localeCompare(right))
  return {
    drafts,
    pendingCommands,
    fingerprint: JSON.stringify(fingerprintEntries),
  }
}
