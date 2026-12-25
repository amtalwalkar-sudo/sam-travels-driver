import { createElement } from 'react'
import type { ResponsiveRegion } from '../layout/ResponsiveLayout'
import type { RegionColumns } from '../layout/LayoutRegion'
import type { SurfaceRegistry } from './SurfaceDefinition'

export interface SurfacePlacement {
  surfaceId: string
  /** Named presentation region, such as primary or supporting. */
  regionId: string
  /** Unique, zero-based position across the composed screen. */
  order: number
  columns?: RegionColumns
  className?: string
}

export type SurfaceComposition = readonly SurfacePlacement[]

function validateRegionId(regionId: string): void {
  if (!/^[a-z][a-z0-9-]*$/.test(regionId)) {
    throw new Error(
      'Surface region id must use lowercase letters, numbers, and hyphens.',
    )
  }
}

/**
 * Validate placements independently from the feature-owned surface registry.
 */
export function validateSurfaceComposition(
  registry: SurfaceRegistry,
  placements: SurfaceComposition,
): void {
  const knownSurfaces = new Set(registry.map((surface) => surface.id))
  const placedSurfaces = new Set<string>()
  const positions = new Set<number>()

  for (const placement of placements) {
    if (!knownSurfaces.has(placement.surfaceId)) {
      throw new Error(`Unknown surface in composition: ${placement.surfaceId}`)
    }
    if (placedSurfaces.has(placement.surfaceId)) {
      throw new Error(
        `Surface appears more than once in composition: ${placement.surfaceId}`,
      )
    }
    if (!Number.isInteger(placement.order) || placement.order < 0) {
      throw new Error('Surface order must be a non-negative integer.')
    }
    if (positions.has(placement.order)) {
      throw new Error(`Duplicate surface order: ${placement.order}`)
    }
    validateRegionId(placement.regionId)
    placedSurfaces.add(placement.surfaceId)
    positions.add(placement.order)
  }
}

/**
 * Build layout regions from registry definitions and independent placement data.
 */
export function composeSurfaces(
  registry: SurfaceRegistry,
  placements: SurfaceComposition,
): ResponsiveRegion[] {
  validateSurfaceComposition(registry, placements)
  const definitions = new Map(registry.map((surface) => [surface.id, surface]))

  return [...placements]
    .sort((left, right) => left.order - right.order)
    .map((placement) => {
      const surface = definitions.get(placement.surfaceId)
      if (!surface) {
        throw new Error(
          `Unknown surface in composition: ${placement.surfaceId}`,
        )
      }
      return {
        id: surface.id,
        content: createElement(surface.component),
        columns: placement.columns,
        className: [
          'surface-region',
          `surface-region--${placement.regionId}`,
          placement.className,
        ]
          .filter(Boolean)
          .join(' '),
      }
    })
}

/** Reorder all currently placed surfaces without changing their ownership. */
export function reorderSurfaces(
  placements: SurfaceComposition,
  orderedSurfaceIds: readonly string[],
): SurfaceComposition {
  const currentIds = placements.map((placement) => placement.surfaceId)
  if (
    orderedSurfaceIds.length !== currentIds.length ||
    new Set(orderedSurfaceIds).size !== orderedSurfaceIds.length ||
    currentIds.some((id) => !orderedSurfaceIds.includes(id))
  ) {
    throw new Error(
      'Reordering must contain every placed surface exactly once.',
    )
  }

  const byId = new Map(
    placements.map((placement) => [placement.surfaceId, placement]),
  )
  return orderedSurfaceIds.map((surfaceId, order) => ({
    ...byId.get(surfaceId)!,
    order,
  }))
}

/**
 * Move one surface to another named region without changing its identity or owner.
 */
export function moveSurfaceToRegion(
  registry: SurfaceRegistry,
  placements: SurfaceComposition,
  surfaceId: string,
  regionId: string,
): SurfaceComposition {
  if (!placements.some((placement) => placement.surfaceId === surfaceId)) {
    throw new Error(`Cannot move an unplaced surface: ${surfaceId}`)
  }
  const updated = placements.map((placement) =>
    placement.surfaceId === surfaceId ? { ...placement, regionId } : placement,
  )
  validateSurfaceComposition(registry, updated)
  return updated
}
