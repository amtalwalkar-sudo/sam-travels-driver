import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  getRegionColumnSpan,
  resolveLayoutBreakpoint,
  ResponsiveLayout,
  validateResponsiveRegions,
} from './ResponsiveLayout'
import type { ResponsiveRegion } from './ResponsiveLayout'

const region = (id: string, label: string): ResponsiveRegion => ({
  id,
  content: label,
  columns: { mobile: 12, tablet: 6, desktop: 4 },
})

describe('ResponsiveLayout composition', () => {
  it(
    'adds, removes, and reorders independent regions using configuration order',
    () => {
      const original = [region('drive', 'Drive'), region('summary', 'Summary')]
      const expanded = [...original, region('alerts', 'Alerts')]
      const reordered = [expanded[2], expanded[0]]
      const originalMarkup = renderToStaticMarkup(
        <ResponsiveLayout regions={original} />,
      )
      const expandedMarkup = renderToStaticMarkup(
        <ResponsiveLayout regions={expanded} />,
      )
      const reorderedMarkup = renderToStaticMarkup(
        <ResponsiveLayout regions={reordered} />,
      )

      expect(originalMarkup).toContain('data-region="drive"')
      expect(originalMarkup).toContain('data-region="summary"')
      expect(originalMarkup).not.toContain('Alerts')
      expect(expandedMarkup).toContain('data-region="alerts"')
      expect(reorderedMarkup.indexOf('data-region="alerts"')).toBeLessThan(
        reorderedMarkup.indexOf('data-region="drive"'),
      )
      expect(reorderedMarkup).not.toContain('data-region="summary"')
    },
  )

  it(
    'rejects duplicate region identities and invalid column spans',
    () => {
      expect(() =>
        validateResponsiveRegions([region('drive', 'A'), region('drive', 'B')]),
      ).toThrow('Duplicate layout region id: drive')
      expect(() =>
        getRegionColumnSpan({ desktop: 13 }, 'desktop'),
      ).toThrow('must be an integer from 1 to 12')
    },
  )
})

describe('responsive breakpoints', () => {
  it.each([
    [0, 'mobile'],
    [759, 'mobile'],
    [760, 'tablet'],
    [1039, 'tablet'],
    [1040, 'desktop'],
    [1440, 'desktop'],
  ] as const)('resolves %i px to %s', (width, expected) => {
    expect(resolveLayoutBreakpoint(width)).toBe(expected)
  })

  it(
    'uses the configured column span at each breakpoint with full-width fallback',
    () => {
      const columns = { mobile: 12, tablet: 6, desktop: 4 }
      expect(getRegionColumnSpan(columns, 'mobile')).toBe(12)
      expect(getRegionColumnSpan(columns, 'tablet')).toBe(6)
      expect(getRegionColumnSpan(columns, 'desktop')).toBe(4)
      expect(getRegionColumnSpan({}, 'desktop')).toBe(12)
    },
  )

  it(
    'keeps the stylesheet media queries aligned with the tested breakpoints',
    () => {
      const stylesheet = readFileSync(
        new URL('../shell.css', import.meta.url),
        'utf8',
      )
      expect(stylesheet).toContain('@media (min-width: 760px)')
      expect(stylesheet).toContain('@media (min-width: 1040px)')
    },
  )

  it('rejects invalid viewport widths', () => {
    expect(() => resolveLayoutBreakpoint(Number.NaN)).toThrow(
      'Viewport width must be a non-negative finite number.',
    )
    expect(() => resolveLayoutBreakpoint(-1)).toThrow(
      'Viewport width must be a non-negative finite number.',
    )
  })
})
