import { describe, expect, it } from 'vitest'
import {
  createSurfaceRegistry,
  registerSurface,
  unregisterSurface,
} from './SurfaceDefinition'

const DriveSurface = () => null
const TimelineSurface = () => null

describe('surface registry', () => {
  it(
    'registers surfaces owned by independent features without mutating the source',
    () => {
      const original = createSurfaceRegistry([
        { id: 'drive-status', featureId: 'drive', component: DriveSurface },
      ])
      const extended = registerSurface(original, {
        id: 'timeline-summary',
        featureId: 'timeline',
        component: TimelineSurface,
      })

      expect(original.map((surface) => surface.id)).toEqual(['drive-status'])
      expect(extended.map((surface) => surface.id)).toEqual([
        'drive-status',
        'timeline-summary',
      ])
      expect(Object.isFrozen(extended)).toBe(true)
      expect(Object.isFrozen(extended[0])).toBe(true)
    },
  )

  it('removes only the selected surface', () => {
    const registry = createSurfaceRegistry([
      { id: 'drive-status', featureId: 'drive', component: DriveSurface },
      {
        id: 'timeline-summary',
        featureId: 'timeline',
        component: TimelineSurface,
      },
    ])

    expect(
      unregisterSurface(registry, 'drive-status').map((surface) => surface.id),
    ).toEqual(['timeline-summary'])
  })

  it('rejects duplicate identities and invalid ownership identifiers', () => {
    expect(() =>
      createSurfaceRegistry([
        { id: 'drive-status', featureId: 'drive', component: DriveSurface },
        {
          id: 'drive-status',
          featureId: 'timeline',
          component: TimelineSurface,
        },
      ]),
    ).toThrow('Duplicate surface id: drive-status')
    expect(() =>
      createSurfaceRegistry([
        { id: 'Drive Status', featureId: 'drive', component: DriveSurface },
      ]),
    ).toThrow('Surface id must use lowercase letters, numbers, and hyphens.')
  })
})
