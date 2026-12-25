import type { ComponentType } from 'react'

export interface SurfaceDefinition {
  /** Stable identity used by composition and diagnostics. */
  id: string
  /** Feature that owns this surface and its presentation behavior. */
  featureId: string
  /**
   * A presentation component; business rules remain in application contracts.
   */
  component: ComponentType
}

export type SurfaceRegistry = readonly SurfaceDefinition[]

function validateIdentifier(value: string, label: string): void {
  if (!value.trim() || value !== value.trim()) {
    throw new Error(
      `${label} must be non-empty and have no surrounding whitespace.`,
    )
  }
  if (!/^[a-z][a-z0-9-]*$/.test(value)) {
    throw new Error(
      `${label} must use lowercase letters, numbers, and hyphens.`,
    )
  }
}

/**
 * Validate and freeze the registry boundary without mutating caller-owned data.
 */
export function createSurfaceRegistry(
  surfaces: readonly SurfaceDefinition[],
): SurfaceRegistry {
  const seen = new Set<string>()
  for (const surface of surfaces) {
    validateIdentifier(surface.id, 'Surface id')
    validateIdentifier(surface.featureId, 'Surface feature id')
    if (!surface.component) {
      throw new Error(`Surface ${surface.id} must provide a component.`)
    }
    if (seen.has(surface.id)) {
      throw new Error(`Duplicate surface id: ${surface.id}`)
    }
    seen.add(surface.id)
  }
  return Object.freeze(
    surfaces.map((surface) => Object.freeze({ ...surface })),
  )
}

/** Register a feature-owned surface by returning a new validated registry. */
export function registerSurface(
  registry: SurfaceRegistry,
  surface: SurfaceDefinition,
): SurfaceRegistry {
  return createSurfaceRegistry([...registry, surface])
}

/**
 * Remove only the requested surface; all other definitions remain unchanged.
 */
export function unregisterSurface(
  registry: SurfaceRegistry,
  surfaceId: string,
): SurfaceRegistry {
  return createSurfaceRegistry(
    registry.filter((surface) => surface.id !== surfaceId),
  )
}
