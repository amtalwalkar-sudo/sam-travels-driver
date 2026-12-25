import { describe, expect, it } from 'vitest'
import {
  createNavigationRegistry,
  getOrderedNavigationDestinations,
  registerNavigationDestination,
  reorderNavigationDestinations,
  resolveActiveDestination,
  unregisterNavigationDestination,
} from './NavigationRegistry'

const availableFeatures = ['drive', 'timeline', 'performance']
const initialDestinations = [
  { id: 'drive', featureId: 'drive', label: 'Drive', order: 0 },
  { id: 'timeline', featureId: 'timeline', label: 'Timeline', order: 1 },
]

describe('navigation registry', () => {
  it('validates stable destination IDs, feature ownership, and ordering', () => {
    expect(() =>
      createNavigationRegistry(
        [
          ...initialDestinations,
          { id: 'drive', featureId: 'performance', label: 'Performance', order: 2 },
        ],
        availableFeatures,
      ),
    ).toThrow('Duplicate navigation destination id: drive')
    expect(() =>
      createNavigationRegistry(
        [
          {
            id: 'reports',
            featureId: 'missing-feature',
            label: 'Reports',
            order: 2,
          },
        ],
        availableFeatures,
      ),
    ).toThrow(
      'Navigation destination references an unknown feature: missing-feature',
    )
  })

  it('registers destinations independently without mutating the source', () => {
    const original = createNavigationRegistry(
      initialDestinations,
      availableFeatures,
    )
    const extended = registerNavigationDestination(
      original,
      {
        id: 'performance',
        featureId: 'performance',
        label: 'Performance',
        order: 2,
      },
      availableFeatures,
    )

    expect(original.destinations.map((destination) => destination.id)).toEqual([
      'drive',
      'timeline',
    ])
    expect(
      getOrderedNavigationDestinations(extended).map(
        (destination) => destination.id,
      ),
    ).toEqual(['drive', 'timeline', 'performance'])
    expect(Object.isFrozen(extended.destinations)).toBe(true)
  })

  it('chooses the first remaining destination when the default is removed', () => {
    const registry = createNavigationRegistry(
      initialDestinations,
      availableFeatures,
      'drive',
    )
    const updated = unregisterNavigationDestination(registry, 'drive')

    expect(updated.defaultDestinationId).toBe('timeline')
    expect(resolveActiveDestination(updated, 'drive').id).toBe('timeline')
  })

  it('does not allow the last destination to be removed', () => {
    const registry = createNavigationRegistry(
      [initialDestinations[0]!],
      availableFeatures,
    )

    expect(() => unregisterNavigationDestination(registry, 'drive')).toThrow(
      'Cannot remove the last navigation destination.',
    )
  })

  it('reorders destinations without changing their feature ownership', () => {
    const registry = createNavigationRegistry(
      initialDestinations,
      availableFeatures,
    )
    const reordered = reorderNavigationDestinations(registry, [
      'timeline',
      'drive',
    ])

    expect(
      getOrderedNavigationDestinations(reordered).map(
        (destination) => destination.id,
      ),
    ).toEqual(['timeline', 'drive'])
    expect(
      reordered.destinations.find((destination) => destination.id === 'drive')
        ?.featureId,
    ).toBe('drive')
  })

  it('falls back to the configured default for an unknown active destination', () => {
    const registry = createNavigationRegistry(
      initialDestinations,
      availableFeatures,
      'drive',
    )

    expect(resolveActiveDestination(registry, 'removed-destination').id).toBe(
      'drive',
    )
  })
})
