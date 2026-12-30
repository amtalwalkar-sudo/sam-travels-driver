import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const readStyle = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8')

const sharedStyles = readStyle('./app.css')
const shellStyles = readStyle('./shell.css')
const driveStyles = readStyle('../features/drive/drive.css')
const fuelStyles = readStyle('../features/fuel/fuel.css')
const timelineStyles = readStyle('../features/timeline/timeline.css')

function selectorsFrom(stylesheet: string): string[] {
  return stylesheet
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .match(/([^{}]+)\{/g)!
    .map((block) => block.slice(0, -1).trim())
    .filter((selector) => selector && !selector.startsWith('@'))
    .flatMap((selector) => selector.split(',').map((part) => part.trim()))
}

describe('feature stylesheet ownership', () => {
  it('keeps Drive, Fuel, and Timeline selectors out of shared application CSS', () => {
    const featureSelector =
      /#fare-amount|\.(?:welcome-panel|driver-[\w-]+|drive-[\w-]+|shift-[\w-]+|swipe-[\w-]+|fare-[\w-]+|fuel-[\w-]+|timeline-[\w-]+|cancellation-[\w-]+|overlay-panel|form-context)/

    expect(
      selectorsFrom(sharedStyles).filter((selector) =>
        featureSelector.test(selector),
      ),
    ).toEqual([])
  })

  it('keeps generic heading and control styling out of shared CSS', () => {
    const selectors = selectorsFrom(sharedStyles)
    expect(selectors).not.toContain('h1')
    expect(selectors).not.toContain('h2')
    expect(selectors).not.toContain('p')
    expect(selectors).not.toContain('button')
    expect(selectors).not.toContain('input')
  })

  it('keeps representative feature selectors in their owning stylesheets', () => {
    expect(selectorsFrom(driveStyles)).toContain(
      '.drive-screen .driver-state-panel',
    )
    expect(selectorsFrom(driveStyles)).toContain('.drive-screen #fare-amount')
    expect(selectorsFrom(fuelStyles)).toContain('.fuel-screen .fuel-entry-form')
    expect(selectorsFrom(timelineStyles)).toContain('.timeline-screen')
  })

  it('uses shared semantic tokens instead of raw palette values', () => {
    for (const stylesheet of [
      sharedStyles,
      shellStyles,
      driveStyles,
      fuelStyles,
      timelineStyles,
    ]) {
      expect(stylesheet).toMatch(/var\(--app-(?:color|radius|space)-/)
      expect(stylesheet).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      expect(stylesheet).not.toMatch(/\b(?:rgb|hsl)a?\(/)
    }
  })

  it('scopes every feature selector to its owning feature root', () => {
    const owned = [
      [driveStyles, '.drive-screen'],
      [fuelStyles, '.fuel-screen'],
      [timelineStyles, '.timeline-screen'],
    ] as const
    for (const [stylesheet, root] of owned) {
      const unscoped = selectorsFrom(stylesheet).filter(
        (selector) =>
          selector !== root &&
          !selector.startsWith(`${root} `) &&
          !selector.startsWith(`${root}:`) &&
          !selector.startsWith(`${root}[`),
      )
      expect(unscoped).toEqual([])
    }
  })

  it('does not let one feature stylesheet own another feature namespace', () => {
    expect(selectorsFrom(driveStyles).join('\n')).not.toMatch(
      /\.fuel-[\w-]+|\.timeline-[\w-]+/,
    )
    expect(selectorsFrom(fuelStyles).join('\n')).not.toMatch(
      /\.driver-[\w-]+|\.timeline-[\w-]+/,
    )
    expect(selectorsFrom(timelineStyles).join('\n')).not.toMatch(
      /\.driver-[\w-]+|\.fuel-[\w-]+/,
    )
  })
})
