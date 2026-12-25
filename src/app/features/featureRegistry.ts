import { createFeatureRegistry } from './FeatureDefinition'
import { driveFeature } from '../../features/drive/feature'

export const featureRegistry = createFeatureRegistry([driveFeature])

export function getFeatureById(id: string) {
  const feature = featureRegistry.find((candidate) => candidate.id === id)
  if (!feature) {
    throw new Error(`No feature is registered with id: ${id}`)
  }
  return feature
}
