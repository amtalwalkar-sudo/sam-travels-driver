import { describe, expect, it } from 'vitest'
import { getOverlayLifecycleAction } from './overlayLifecycle'

describe('overlay lifecycle policy', () => {
  it('starts the overlay only for an active shift with permission', () => {
    expect(
      getOverlayLifecycleAction({
        hasActiveShift: true,
        permissionGranted: true,
        running: false,
        supported: true,
      }),
    ).toBe('start')
  })

  it('stops a running overlay when the shift has ended', () => {
    expect(
      getOverlayLifecycleAction({
        hasActiveShift: false,
        permissionGranted: true,
        running: true,
        supported: true,
      }),
    ).toBe('stop')
  })

  it('stops a running overlay if Android permission is revoked', () => {
    expect(
      getOverlayLifecycleAction({
        hasActiveShift: true,
        permissionGranted: false,
        running: true,
        supported: true,
      }),
    ).toBe('stop')
  })

  it('does not block the active shift when permission is unavailable', () => {
    expect(
      getOverlayLifecycleAction({
        hasActiveShift: true,
        permissionGranted: false,
        running: false,
        supported: true,
      }),
    ).toBe('none')
  })

  it('does nothing when the platform has no overlay support', () => {
    expect(
      getOverlayLifecycleAction({
        hasActiveShift: true,
        permissionGranted: true,
        running: false,
        supported: false,
      }),
    ).toBe('none')
  })

  it('does not restart an already running overlay', () => {
    expect(
      getOverlayLifecycleAction({
        hasActiveShift: true,
        permissionGranted: true,
        running: true,
        supported: true,
      }),
    ).toBe('none')
  })
})
