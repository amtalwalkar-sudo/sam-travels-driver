import type { ComponentType } from 'react'

export interface FeatureDefinition {
  id: string
  label: string
  component: ComponentType<{ active?: boolean }>
}

export function createFeatureRegistry(
  features: readonly FeatureDefinition[],
): readonly FeatureDefinition[] {
  if (features.length === 0) {
    throw new Error('At least one feature must be registered.')
  }

  const seen = new Set<string>()
  for (const feature of features) {
    if (!feature.id.trim()) {
      throw new Error('Feature id cannot be empty.')
    }
    if (feature.id !== feature.id.trim()) {
      throw new Error('Feature id cannot contain surrounding whitespace.')
    }
    if (!feature.label.trim()) {
      throw new Error('Feature label cannot be empty.')
    }
    if (seen.has(feature.id)) {
      throw new Error(`Duplicate feature id: ${feature.id}`)
    }
    seen.add(feature.id)
  }
  return [...features]
}
