import type { ComponentType } from 'react'

export interface FeatureDefinition {
  readonly id: string
  readonly label: string
  readonly component: ComponentType<{ active?: boolean }>
}

export function createFeatureRegistry(
  features: readonly FeatureDefinition[],
): readonly FeatureDefinition[] {
  if (features.length === 0) {
    throw new Error('At least one feature must be registered.')
  }

  const seen = new Set<string>()
  for (const feature of features) {
    if (!/^[a-z][a-z0-9-]*$/.test(feature.id)) {
      throw new Error(
        'Feature id must use lowercase letters, numbers, and hyphens.',
      )
    }
    if (!feature.label.trim()) {
      throw new Error('Feature label cannot be empty.')
    }
    if (seen.has(feature.id)) {
      throw new Error(`Duplicate feature id: ${feature.id}`)
    }
    seen.add(feature.id)
  }
  return Object.freeze(
    features.map((feature) => Object.freeze({ ...feature })),
  )
}
