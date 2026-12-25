export interface NavigationDestinationDefinition {
  id: string
  /** Feature that owns the destination and supplies its screen. */
  featureId: string
  label: string
  order: number
}

export interface NavigationRegistry {
  destinations: readonly NavigationDestinationDefinition[]
  defaultDestinationId: string
}

function validateIdentifier(value: string, label: string): void {
  if (!/^[a-z][a-z0-9-]*$/.test(value)) {
    throw new Error(
      `${label} must use lowercase letters, numbers, and hyphens.`,
    )
  }
}

export function getOrderedNavigationDestinations(
  registry: NavigationRegistry,
): NavigationDestinationDefinition[] {
  return [...registry.destinations].sort(
    (left, right) => left.order - right.order,
  )
}

/** Create an immutable navigation registry validated against registered features. */
export function createNavigationRegistry(
  destinations: readonly NavigationDestinationDefinition[],
  availableFeatureIds: readonly string[],
  defaultDestinationId?: string,
): NavigationRegistry {
  if (destinations.length === 0) {
    throw new Error('At least one navigation destination must be registered.')
  }

  const availableFeatures = new Set(availableFeatureIds)
  const seenIds = new Set<string>()
  const seenOrders = new Set<number>()

  for (const destination of destinations) {
    validateIdentifier(destination.id, 'Navigation destination id')
    validateIdentifier(destination.featureId, 'Navigation feature id')
    if (!availableFeatures.has(destination.featureId)) {
      throw new Error(
        `Navigation destination references an unknown feature: ${destination.featureId}`,
      )
    }
    if (!destination.label.trim()) {
      throw new Error('Navigation destination label cannot be empty.')
    }
    if (seenIds.has(destination.id)) {
      throw new Error(
        `Duplicate navigation destination id: ${destination.id}`,
      )
    }
    if (!Number.isInteger(destination.order) || destination.order < 0) {
      throw new Error(
        'Navigation destination order must be a non-negative integer.',
      )
    }
    if (seenOrders.has(destination.order)) {
      throw new Error(
        `Duplicate navigation destination order: ${destination.order}`,
      )
    }
    seenIds.add(destination.id)
    seenOrders.add(destination.order)
  }

  const selectedDefault =
    defaultDestinationId ??
    getOrderedNavigationDestinations({ destinations, defaultDestinationId: '' })[0]
      ?.id
  if (!selectedDefault || !seenIds.has(selectedDefault)) {
    throw new Error(
      `Default navigation destination is not registered: ${selectedDefault ?? ''}`,
    )
  }

  return Object.freeze({
    destinations: Object.freeze(
      destinations.map((destination) => Object.freeze({ ...destination })),
    ),
    defaultDestinationId: selectedDefault,
  })
}

/** Add a destination without mutating the existing registry. */
export function registerNavigationDestination(
  registry: NavigationRegistry,
  destination: NavigationDestinationDefinition,
  availableFeatureIds: readonly string[],
): NavigationRegistry {
  return createNavigationRegistry(
    [...registry.destinations, destination],
    availableFeatureIds,
    registry.defaultDestinationId,
  )
}

/** Remove one destination and deterministically replace the default if needed. */
export function unregisterNavigationDestination(
  registry: NavigationRegistry,
  destinationId: string,
): NavigationRegistry {
  const destinations = registry.destinations.filter(
    (destination) => destination.id !== destinationId,
  )
  if (destinations.length === 0) {
    throw new Error('Cannot remove the last navigation destination.')
  }

  const defaultDestinationId =
    registry.defaultDestinationId === destinationId
      ? getOrderedNavigationDestinations({
          destinations,
          defaultDestinationId: '',
        })[0]!.id
      : registry.defaultDestinationId

  return createNavigationRegistry(
    destinations,
    destinations.map((destination) => destination.featureId),
    defaultDestinationId,
  )
}

/** Reorder all registered destinations without changing feature ownership. */
export function reorderNavigationDestinations(
  registry: NavigationRegistry,
  orderedDestinationIds: readonly string[],
): NavigationRegistry {
  const currentIds = registry.destinations.map((destination) => destination.id)
  if (
    orderedDestinationIds.length !== currentIds.length ||
    new Set(orderedDestinationIds).size !== orderedDestinationIds.length ||
    currentIds.some((id) => !orderedDestinationIds.includes(id))
  ) {
    throw new Error(
      'Reordering must contain every navigation destination exactly once.',
    )
  }

  const byId = new Map(
    registry.destinations.map((destination) => [
      destination.id,
      destination,
    ]),
  )
  const reordered = orderedDestinationIds.map((id, order) => ({
    ...byId.get(id)!,
    order,
  }))
  return createNavigationRegistry(
    reordered,
    registry.destinations.map((destination) => destination.featureId),
    registry.defaultDestinationId,
  )
}

/** Resolve stale or removed active IDs to the registry's deterministic default. */
export function resolveActiveDestination(
  registry: NavigationRegistry,
  activeDestinationId: string,
): NavigationDestinationDefinition {
  return (
    registry.destinations.find(
      (destination) => destination.id === activeDestinationId,
    ) ??
    registry.destinations.find(
      (destination) => destination.id === registry.defaultDestinationId,
    )!
  )
}
