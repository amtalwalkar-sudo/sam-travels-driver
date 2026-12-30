import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  composeSurfaces,
  moveSurfaceToRegion,
  reorderSurfaces,
  validateSurfaceComposition,
} from './SurfaceComposition'
import type { SurfaceCompositionConfig } from './SurfaceComposition'
import { createSurfaceRegistry } from './SurfaceDefinition'
import { ResponsiveLayout } from '../layout/ResponsiveLayout'

function DriveSurface({ active = true }: { active?: boolean }) {
  return <p>Drive surface {active ? 'active' : 'inactive'}</p>
}

function TimelineSurface({ active = true }: { active?: boolean }) {
  return <p>Timeline surface {active ? 'active' : 'inactive'}</p>
}

const registry = createSurfaceRegistry([
  { id: 'drive-status', featureId: 'drive', component: DriveSurface },
  { id: 'timeline-summary', featureId: 'timeline', component: TimelineSurface },
])

const composition: SurfaceCompositionConfig = {
  regions: [
    {
      id: 'primary',
      order: 0,
      columns: { mobile: 12, tablet: 12, desktop: 8 },
    },
    {
      id: 'supporting',
      order: 1,
      columns: { mobile: 12, tablet: 6, desktop: 4 },
    },
  ],
  placements: [
    {
      surfaceId: 'drive-status',
      regionId: 'primary',
      order: 0,
      columns: { mobile: 12, tablet: 12, desktop: 12 },
    },
    {
      surfaceId: 'timeline-summary',
      regionId: 'primary',
      order: 1,
      columns: { mobile: 12, tablet: 12, desktop: 12 },
    },
  ],
}

function renderComposition(config: SurfaceCompositionConfig) {
  return renderToStaticMarkup(
    <ResponsiveLayout regions={composeSurfaces(registry, config)} />,
  )
}

describe('independent surface composition', () => {
  it('renders independently owned surfaces inside their configured region', () => {
    const markup = renderComposition(composition)

    expect(markup.indexOf('Drive surface')).toBeLessThan(
      markup.indexOf('Timeline surface'),
    )
    expect(markup).toContain('data-region="primary"')
    expect(markup).toContain('data-surface-region="primary"')
  })

  it('keeps inactive surfaces mounted but hidden from the active layout', () => {
    const inactiveComposition: SurfaceCompositionConfig = {
      ...composition,
      placements: composition.placements.map((placement) => ({
        ...placement,
        active: placement.surfaceId === 'drive-status',
      })),
    }
    const markup = renderComposition(inactiveComposition)

    expect(markup).toContain('data-feature-id="drive"')
    expect(markup).toContain('data-feature-id="timeline"')
    expect(markup).toContain('hidden=""')
    expect(markup).toContain('Drive surface active')
    expect(markup).toContain('Timeline surface inactive')
  })

  it('reorders surfaces without changing their definitions or owners', () => {
    const reordered = reorderSurfaces(composition, 'primary', [
      'timeline-summary',
      'drive-status',
    ])
    const markup = renderComposition(reordered)

    expect(markup.indexOf('Timeline surface')).toBeLessThan(
      markup.indexOf('Drive surface'),
    )
    expect(registry.map((surface) => surface.featureId)).toEqual([
      'drive',
      'timeline',
    ])
  })

  it('moves a surface into a different actual responsive region', () => {
    const moved = moveSurfaceToRegion(
      registry,
      composition,
      'timeline-summary',
      'supporting',
    )
    const markup = renderComposition(moved)

    const supportingRegion = markup.indexOf('data-surface-region="supporting"')
    expect(supportingRegion).toBeGreaterThan(-1)
    expect(markup.indexOf('Timeline surface')).toBeGreaterThan(supportingRegion)
    expect(markup.indexOf('Drive surface')).toBeLessThan(supportingRegion)
  })

  it('rejects unknown surfaces, regions, duplicate placements, and order values', () => {
    expect(() =>
      validateSurfaceComposition(registry, {
        ...composition,
        placements: [
          ...composition.placements,
          {
            surfaceId: 'missing',
            regionId: 'primary',
            order: 2,
          },
        ],
      }),
    ).toThrow('Unknown surface in composition: missing')
    expect(() =>
      validateSurfaceComposition(registry, {
        ...composition,
        placements: [
          ...composition.placements,
          {
            surfaceId: 'drive-status',
            regionId: 'primary',
            order: 2,
          },
        ],
      }),
    ).toThrow('Surface appears more than once in composition: drive-status')
    expect(() =>
      validateSurfaceComposition(registry, {
        ...composition,
        placements: [
          composition.placements[0]!,
          { ...composition.placements[1]!, order: 0 },
        ],
      }),
    ).toThrow('Duplicate surface order in primary: 0')
    expect(() =>
      validateSurfaceComposition(registry, {
        ...composition,
        placements: [{ ...composition.placements[0]!, regionId: 'unknown' }],
      }),
    ).toThrow('Unknown surface region in composition: unknown')
  })

  it('rejects incomplete reorder requests and invalid moves', () => {
    expect(() =>
      reorderSurfaces(composition, 'primary', ['drive-status']),
    ).toThrow(
      'Reordering must contain every surface in the region exactly once.',
    )
    expect(() =>
      moveSurfaceToRegion(registry, composition, 'timeline-summary', 'unknown'),
    ).toThrow('Unknown target surface region: unknown')
  })
})
