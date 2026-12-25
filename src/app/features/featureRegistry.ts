import { createFeatureRegistry } from './FeatureDefinition'
import { driveFeature } from '../../features/drive/feature'
import { timelineFeature } from '../../features/timeline/feature'

export const featureRegistry = createFeatureRegistry([
  driveFeature,
  timelineFeature,
])

export function getDefaultFeatureId(): string {
  const defaultFeature = featureRegistry[0]
  if (!defaultFeature) {
    throw new Error('At least one feature must be registered.')
  }
  return defaultFeature.id
}

export function getFeatureById(id: string) {
  const feature = featureRegistry.find((candidate) => candidate.id === id)
  if (!feature) {
    throw new Error(`No feature is registered with id: ${id}`)
  }
  return feature
}
