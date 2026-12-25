import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  composeSurfaces,
  moveSurfaceToRegion,
  reorderSurfaces,
  validateSurfaceComposition,
} from './SurfaceComposition'
import { createSurfaceRegistry } from './SurfaceDefinition'
import type { SurfacePlacement } from './SurfaceComposition'
import { ResponsiveLayout } from '../layout/ResponsiveLayout'

function DriveSurface() {
  return <p>Drive surface</p>
}

function TimelineSurface() {
  return <p>Timeline surface</p>
}

const registry = createSurfaceRegistry([
  { id: 'drive-status', featureId: 'drive', component: DriveSurface },
  { id: 'timeline-summary', featureId: 'timeline', component: TimelineSurface },
])

const placements: SurfacePlacement[] = [
  { surfaceId: 'drive-status', regionId: 'primary', order: 0 },
  { surfaceId: 'timeline-summary', regionId: 'supporting', order: 1 },
]

describe('independent surface composition', () => {
  it('renders registered surfaces in configured order', () => {
    const markup = renderToStaticMarkup(
      <ResponsiveLayout regions={composeSurfaces(registry, placements)} />,
    )
    expect(markup.indexOf('Drive surface')).toBeLessThan(
      markup.indexOf('Timeline surface'),
    )
    expect(markup).toContain('data-region="drive-status"')
    expect(markup).toContain('data-region="timeline-summary"')
  })

  it('reorders surfaces without changing their definitions or owners', () => {
    const reordered = reorderSurfaces(placements, [
      'timeline-summary',
      'drive-status',
    ])
    const regions = composeSurfaces(registry, reordered)

    expect(regions.map((region) => region.id)).toEqual([
      'timeline-summary',
      'drive-status',
    ])
    expect(registry.map((surface) => surface.featureId)).toEqual([
      'drive',
      'timeline',
    ])
  })

  it('moves one surface between named regions independently of its component', () => {
    const moved = moveSurfaceToRegion(
      registry,
      placements,
      'timeline-summary',
      'primary',
    )
    const regions = composeSurfaces(registry, moved)

    expect(regions[1]?.className).toContain('surface-region--primary')
    expect(registry[1]?.component).toBe(TimelineSurface)
  })

  it('rejects unknown, duplicate, and ambiguously ordered placements', () => {
    expect(() =>
      validateSurfaceComposition(registry, [
        ...placements,
        { surfaceId: 'missing', regionId: 'primary', order: 2 },
      ]),
    ).toThrow('Unknown surface in composition: missing')
    expect(() =>
      validateSurfaceComposition(registry, [
        ...placements,
        { surfaceId: 'drive-status', regionId: 'primary', order: 2 },
      ]),
    ).toThrow('Surface appears more than once in composition: drive-status')
    expect(() =>
      validateSurfaceComposition(registry, [
        placements[0]!,
        { ...placements[1]!, order: 0 },
      ]),
    ).toThrow('Duplicate surface order: 0')
  })

  it('requires reorder requests to contain each placed surface exactly once', () => {
    expect(() => reorderSurfaces(placements, ['drive-status'])).toThrow(
      'Reordering must contain every placed surface exactly once.',
    )
  })
})
