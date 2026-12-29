import { describe, expect, it } from 'vitest'
import type { Shift } from '../../domain/shift/Shift'
import { shouldRefreshDriveWorkspace } from './useDriveWorkspace'

const activeShift = {
  id: 'shift-active' as never,
} as unknown as Shift

describe('shouldRefreshDriveWorkspace', () => {
  it('refreshes a visible active shift so overlay changes reach the PWA', () => {
    expect(shouldRefreshDriveWorkspace(activeShift, 'visible')).toBe(true)
  })

  it('does not refresh the inactive shift setup screen and overwrite odometer edits', () => {
    expect(shouldRefreshDriveWorkspace(null, 'visible')).toBe(false)
  })

  it('does not poll while the PWA document is hidden', () => {
    expect(shouldRefreshDriveWorkspace(activeShift, 'hidden')).toBe(false)
  })
})
