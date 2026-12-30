import { createFeatureRegistry } from './FeatureDefinition'
import { driveFeature } from '../../features/drive/feature'
import { timelineFeature } from '../../features/timeline/feature'
import { backupFeature } from '../../features/backup/feature'
export const featureRegistry = createFeatureRegistry([
  driveFeature,
  timelineFeature,
  backupFeature,
])
export function getDefaultFeatureId(): string {
  const feature = featureRegistry[0]
  if (!feature) throw new Error('At least one feature must be registered.')
  return feature.id
}
export function getFeatureById(id: string) {
  const feature = featureRegistry.find((candidate) => candidate.id === id)
  if (!feature) throw new Error(`No feature is registered with id: ${id}`)
  return feature
}
