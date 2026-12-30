import { describe, expect, it } from 'vitest'
import sharedStyles from './app.css?raw'
import driveStyles from '../features/drive/drive.css?raw'
import fuelStyles from '../features/fuel/fuel.css?raw'
import timelineStyles from '../features/timeline/timeline.css?raw'

describe('feature stylesheet ownership', () => {
  it('keeps feature-owned selectors out of the shared application stylesheet', () => {
    expect(sharedStyles).not.toMatch(
      /\.(?:driver-state-panel|swipe-action|fuel-entry-form|timeline-screen)\b/,
    )
  })

  it('keeps Drive, Fuel, and Timeline styles in their owning feature files', () => {
    expect(driveStyles).toContain('.driver-state-panel')
    expect(fuelStyles).toContain('.fuel-entry-form')
    expect(timelineStyles).toContain('.timeline-screen')
  })
})
