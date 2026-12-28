import { describe, expect, it } from 'vitest'
import { restoreOverlayAfterCommittedAction } from './restoreOverlayAfterCommittedAction'

describe('post-commit overlay restoration', () => {
  it('requests restoration once after the caller confirms a commit', async () => {
    let calls = 0
    await restoreOverlayAfterCommittedAction(async () => {
      calls += 1
    })
    expect(calls).toBe(1)
  })

  it('does not propagate an overlay failure as a business submission failure', async () => {
    let calls = 0
    await expect(
      restoreOverlayAfterCommittedAction(async () => {
        calls += 1
        throw new Error('native overlay unavailable')
      }),
    ).resolves.toBeUndefined()
    expect(calls).toBe(1)
  })
})
