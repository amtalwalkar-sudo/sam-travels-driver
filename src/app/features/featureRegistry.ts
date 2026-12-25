import { createFeatureRegistry } from './FeatureDefinition'
import { driveFeature } from '../../features/drive/feature'
export const featureRegistry = createFeatureRegistry([driveFeature])
export function getFeatureById(id: string) {
  return (
    featureRegistry.find((feature) => feature.id === id) ?? featureRegistry[0]!
  )
}
