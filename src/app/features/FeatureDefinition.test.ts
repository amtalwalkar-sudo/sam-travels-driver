import { describe, expect, it } from 'vitest'
import { createFeatureRegistry } from './FeatureDefinition'

const screen = () => null

describe('feature registry', () => {
  it('registers independent feature destinations', () => {
    const registry = createFeatureRegistry([
      { id: 'drive', label: 'Drive', component: screen },
      { id: 'timeline', label: 'Timeline', component: screen },
    ])
    expect(registry.map((feature) => feature.id)).toEqual(['drive', 'timeline'])
  })

  it('rejects an empty registry', () => {
    expect(() => createFeatureRegistry([])).toThrow(
      'At least one feature must be registered.',
    )
  })

  it('rejects duplicate feature identifiers', () => {
    expect(() =>
      createFeatureRegistry([
        { id: 'drive', label: 'Drive', component: screen },
        { id: 'drive', label: 'Another Drive', component: screen },
      ]),
    ).toThrow('Duplicate feature id: drive')
  })

  it('rejects identifiers outside the stable lowercase feature-id format', () => {
    expect(() =>
      createFeatureRegistry([{ id: ' ', label: 'Invalid', component: screen }]),
    ).toThrow(
      'Feature id must use lowercase letters, numbers, and hyphens.',
    )
  })

  it('rejects identifiers outside the stable lowercase feature-id format', () => {
    expect(() =>
      createFeatureRegistry([
        { id: 'Drive Screen', label: 'Drive', component: screen },
      ]),
    ).toThrow(
      'Feature id must use lowercase letters, numbers, and hyphens.',
    )
  })

  it('returns a frozen registry and frozen feature definitions', () => {
    const registry = createFeatureRegistry([
      { id: 'drive', label: 'Drive', component: screen },
    ])
    expect(Object.isFrozen(registry)).toBe(true)
    expect(Object.isFrozen(registry[0])).toBe(true)
  })

  it('rejects blank navigation labels', () => {
    expect(() =>
      createFeatureRegistry([{ id: 'drive', label: '  ', component: screen }]),
    ).toThrow('Feature label cannot be empty.')
  })
})
