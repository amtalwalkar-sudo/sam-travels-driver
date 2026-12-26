import { featureRegistry } from '../features/featureRegistry'
import { createNavigationRegistry } from './NavigationRegistry'

export const navigationRegistry = createNavigationRegistry(
  [
    { id: 'drive', featureId: 'drive', label: 'Drive', order: 0 },
    { id: 'timeline', featureId: 'timeline', label: 'Timeline', order: 1 },
  ],
  featureRegistry.map((feature) => feature.id),
)
