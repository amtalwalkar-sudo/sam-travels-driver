import { describe, expect, it } from 'vitest'
import { getSwipeProgress } from './SwipeAction'

describe('SwipeAction progress', () => {
  it('normalizes drag distance into a bounded progress value', () => {
    expect(getSwipeProgress(0, 200)).toBe(0)
    expect(getSwipeProgress(100, 200)).toBe(0.5)
    expect(getSwipeProgress(300, 200)).toBe(1)
    expect(getSwipeProgress(-20, 200)).toBe(0)
  })

  it('does not report progress when there is no available track', () => {
    expect(getSwipeProgress(100, 0)).toBe(0)
  })
})
