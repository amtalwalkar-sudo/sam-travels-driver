import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { AppNavigation } from './AppNavigation'
import type { FeatureDefinition } from '../features/FeatureDefinition'

const screen = () => null
const features: readonly FeatureDefinition[] = [
  { id: 'drive', label: 'Drive', component: screen },
  { id: 'timeline', label: 'Timeline', component: screen },
]

describe('AppNavigation', () => {
  it('renders only registered features and marks the active destination', () => {
    const markup = renderToStaticMarkup(
      <AppNavigation
        features={features}
        activeFeatureId="timeline"
        onNavigate={() => undefined}
      />,
    )

    expect(markup).toContain('Drive')
    expect(markup).toContain('Timeline')
    expect(markup).toContain('aria-current="page"')
    expect(markup).not.toContain('Fuel')
  })

  it('renders navigation destinations as actionable buttons', () => {
    const markup = renderToStaticMarkup(
      <AppNavigation
        features={features}
        activeFeatureId="drive"
        onNavigate={vi.fn()}
      />,
    )

    expect(markup.match(/<button/g)).toHaveLength(2)
    expect(markup).toContain('type="button"')
  })
})
