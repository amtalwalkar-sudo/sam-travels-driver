import { createElement } from 'react'
import type { CSSProperties } from 'react'
import type { ResponsiveRegion } from '../layout/ResponsiveLayout'
import { getRegionColumnSpan } from '../layout/ResponsiveLayout'
import type { RegionColumns } from '../layout/LayoutRegion'
import type { SurfaceRegistry } from './SurfaceDefinition'

export interface SurfaceRegionDefinition {
  id: string
  order: number
  columns?: RegionColumns
  className?: string
}

export interface SurfacePlacement {
  surfaceId: string
  regionId: string
  order: number
  columns?: RegionColumns
  className?: string
  /** Whether the surface is the active navigation destination. */
  active?: boolean
}

export interface SurfaceCompositionConfig {
  regions: readonly SurfaceRegionDefinition[]
  placements: readonly SurfacePlacement[]
}

function validateIdentifier(value: string, label: string): void {
  if (!/^[a-z][a-z0-9-]*$/.test(value)) {
    throw new Error(
      `${label} must use lowercase letters, numbers, and hyphens.`,
    )
  }
}

/** Validate real region membership and per-region surface placement. */
export function validateSurfaceComposition(
  registry: SurfaceRegistry,
  composition: SurfaceCompositionConfig,
): void {
  const knownSurfaces = new Set(registry.map((surface) => surface.id))
  const knownRegions = new Set<string>()
  const regionOrders = new Set<number>()
  const placedSurfaces = new Set<string>()
  const placementOrders = new Map<string, Set<number>>()

  for (const region of composition.regions) {
    validateIdentifier(region.id, 'Surface region id')
    if (knownRegions.has(region.id)) {
      throw new Error(`Duplicate surface region id: ${region.id}`)
    }
    if (!Number.isInteger(region.order) || region.order < 0) {
      throw new Error('Surface region order must be a non-negative integer.')
    }
    if (regionOrders.has(region.order)) {
      throw new Error(`Duplicate surface region order: ${region.order}`)
    }
    for (const breakpoint of ['mobile', 'tablet', 'desktop'] as const) {
      getRegionColumnSpan(region.columns, breakpoint)
    }
    knownRegions.add(region.id)
    regionOrders.add(region.order)
  }

  for (const placement of composition.placements) {
    if (!knownSurfaces.has(placement.surfaceId)) {
      throw new Error(`Unknown surface in composition: ${placement.surfaceId}`)
    }
    if (!knownRegions.has(placement.regionId)) {
      throw new Error(
        `Unknown surface region in composition: ${placement.regionId}`,
      )
    }
    if (placedSurfaces.has(placement.surfaceId)) {
      throw new Error(
        `Surface appears more than once in composition: ${placement.surfaceId}`,
      )
    }
    if (!Number.isInteger(placement.order) || placement.order < 0) {
      throw new Error('Surface order must be a non-negative integer.')
    }

    const orders = placementOrders.get(placement.regionId) ?? new Set<number>()
    if (orders.has(placement.order)) {
      throw new Error(
        `Duplicate surface order in ${placement.regionId}: ${placement.order}`,
      )
    }
    for (const breakpoint of ['mobile', 'tablet', 'desktop'] as const) {
      getRegionColumnSpan(placement.columns, breakpoint)
    }
    orders.add(placement.order)
    placementOrders.set(placement.regionId, orders)
    placedSurfaces.add(placement.surfaceId)
  }
}

/** Compose actual responsive regions containing independently rendered surfaces. */
export function composeSurfaces(
  registry: SurfaceRegistry,
  composition: SurfaceCompositionConfig,
): ResponsiveRegion[] {
  validateSurfaceComposition(registry, composition)
  const definitions = new Map(registry.map((surface) => [surface.id, surface]))

  return [...composition.regions]
    .filter((region) =>
      composition.placements.some(
        (placement) => placement.regionId === region.id,
      ),
    )
    .sort((left, right) => left.order - right.order)
    .map((region) => {
      const placements = composition.placements
        .filter((placement) => placement.regionId === region.id)
        .sort((left, right) => left.order - right.order)
      const surfaces = placements.map((placement) => {
        const surface = definitions.get(placement.surfaceId)
        if (!surface) {
          throw new Error(
            `Unknown surface in composition: ${placement.surfaceId}`,
          )
        }
        return createElement(
          'div',
          {
            key: surface.id,
            className: ['surface-item', placement.className]
              .filter(Boolean)
              .join(' '),
            hidden: placement.active === false,
            'aria-hidden': placement.active === false,
            'data-feature-id': surface.featureId,
            style: {
              '--surface-mobile': getRegionColumnSpan(
                placement.columns,
                'mobile',
              ),
              '--surface-tablet': getRegionColumnSpan(
                placement.columns,
                'tablet',
              ),
              '--surface-desktop': getRegionColumnSpan(
                placement.columns,
                'desktop',
              ),
            } as CSSProperties,
          },
          createElement(surface.component, { active: placement.active }),
        )
      })

      return {
        id: region.id,
        content: createElement(
          'div',
          {
            className: ['surface-group', region.className]
              .filter(Boolean)
              .join(' '),
            'data-surface-region': region.id,
          },
          surfaces,
        ),
        columns: region.columns,
        className: region.className,
      }
    })
}

/** Reorder every placed surface in one region without changing ownership. */
export function reorderSurfaces(
  composition: SurfaceCompositionConfig,
  regionId: string,
  orderedSurfaceIds: readonly string[],
): SurfaceCompositionConfig {
  const current = composition.placements.filter(
    (placement) => placement.regionId === regionId,
  )
  const currentIds = current.map((placement) => placement.surfaceId)
  if (
    orderedSurfaceIds.length !== currentIds.length ||
    new Set(orderedSurfaceIds).size !== orderedSurfaceIds.length ||
    currentIds.some((id) => !orderedSurfaceIds.includes(id))
  ) {
    throw new Error(
      'Reordering must contain every surface in the region exactly once.',
    )
  }

  const byId = new Map(
    current.map((placement) => [placement.surfaceId, placement]),
  )
  const reordered = orderedSurfaceIds.map((surfaceId, order) => ({
    ...byId.get(surfaceId)!,
    order,
  }))
  return {
    ...composition,
    placements: [
      ...composition.placements.filter(
        (placement) => placement.regionId !== regionId,
      ),
      ...reordered,
    ],
  }
}

/** Move a surface into a real target region and reindex both regions. */
export function moveSurfaceToRegion(
  registry: SurfaceRegistry,
  composition: SurfaceCompositionConfig,
  surfaceId: string,
  regionId: string,
  order?: number,
): SurfaceCompositionConfig {
  validateSurfaceComposition(registry, composition)
  if (!composition.regions.some((region) => region.id === regionId)) {
    throw new Error(`Unknown target surface region: ${regionId}`)
  }

  const moving = composition.placements.find(
    (placement) => placement.surfaceId === surfaceId,
  )
  if (!moving) {
    throw new Error(`Cannot move an unplaced surface: ${surfaceId}`)
  }

  const sourceRegionId = moving.regionId
  const source = composition.placements
    .filter(
      (placement) =>
        placement.regionId === sourceRegionId &&
        placement.surfaceId !== surfaceId,
    )
    .sort((left, right) => left.order - right.order)
  const target = composition.placements
    .filter((placement) => placement.regionId === regionId)
    .filter((placement) => placement.surfaceId !== surfaceId)
    .sort((left, right) => left.order - right.order)

  const targetOrder = order ?? target.length
  if (
    !Number.isInteger(targetOrder) ||
    targetOrder < 0 ||
    targetOrder > target.length
  ) {
    throw new Error('Target surface order is outside the region bounds.')
  }

  if (sourceRegionId === regionId) {
    const orderedIds = target.map((placement) => placement.surfaceId)
    orderedIds.splice(targetOrder, 0, surfaceId)
    return reorderSurfaces(composition, regionId, orderedIds)
  }

  const moved = { ...moving, regionId }
  target.splice(targetOrder, 0, moved)
  const reindexedSource = source.map((placement, index) => ({
    ...placement,
    order: index,
  }))
  const reindexedTarget = target.map((placement, index) => ({
    ...placement,
    order: index,
  }))
  const updated: SurfaceCompositionConfig = {
    ...composition,
    placements: [
      ...composition.placements.filter(
        (placement) =>
          placement.regionId !== sourceRegionId &&
          placement.regionId !== regionId,
      ),
      ...reindexedSource,
      ...reindexedTarget,
    ],
  }
  validateSurfaceComposition(registry, updated)
  return updated
}
