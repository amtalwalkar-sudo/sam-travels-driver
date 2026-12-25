import { featureRegistry } from '../features/featureRegistry'
import { createNavigationRegistry } from './NavigationRegistry'

export const navigationRegistry = createNavigationRegistry(
  [{ id: 'drive', featureId: 'drive', label: 'Drive', order: 0 }],
  featureRegistry.map((feature) => feature.id),
)
