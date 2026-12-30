import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const sharedStyles = readFileSync(new URL('./app.css', import.meta.url), 'utf8')
const driveStyles = readFileSync(
  new URL('../features/drive/drive.css', import.meta.url),
  'utf8',
)
const fuelStyles = readFileSync(
  new URL('../features/fuel/fuel.css', import.meta.url),
  'utf8',
)
const timelineStyles = readFileSync(
  new URL('../features/timeline/timeline.css', import.meta.url),
  'utf8',
)

describe('feature stylesheet ownership', () => {
  it('keeps feature-owned selectors out of the shared application stylesheet', () => {
    expect(sharedStyles).not.toMatch(
      /\\.(?:driver-state-panel|swipe-action|fuel-entry-form|timeline-screen)\\b/,
    )
  })

  it('keeps Drive, Fuel, and Timeline styles in their owning feature files', () => {
    expect(driveStyles).toContain('.driver-state-panel')
    expect(fuelStyles).toContain('.fuel-entry-form')
    expect(timelineStyles).toContain('.timeline-screen')
  })
})
