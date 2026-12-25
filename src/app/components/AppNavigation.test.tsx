import type { ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { AppNavigation } from './AppNavigation'
import type { FeatureDefinition } from '../features/FeatureDefinition'

const screen = () => null
const features: readonly FeatureDefinition[] = [
  { id: 'drive', label: 'Drive', component: screen },
  { id: 'timeline', label: 'Timeline', component: screen },
]

describe('AppNavigation', () => {
  it(
    'renders only registered features and marks the active destination',
    () => {
      const tree = AppNavigation({
        features,
        activeFeatureId: 'timeline',
        onNavigate: () => undefined,
      })
      const markup = tree.props.children as ReactElement<{
        'aria-current'?: string
        children: string
      }>[]

      expect(markup).toHaveLength(2)
      expect(markup[1].props['aria-current']).toBe('page')
      expect(markup[0].props['aria-current']).toBeUndefined()
      expect(markup.map((item) => item.props.children)).toEqual([
        'Drive',
        'Timeline',
      ])
    },
  )

  it(
    'invokes the selected destination callback when a navigation button is activated',
    () => {
      const onNavigate = vi.fn()
      const tree = AppNavigation({
        features,
        activeFeatureId: 'drive',
        onNavigate,
      })
      const buttons = tree.props.children as ReactElement<{
        onClick: () => void
      }>[]

      buttons[1].props.onClick()

      expect(onNavigate).toHaveBeenCalledOnce()
      expect(onNavigate).toHaveBeenCalledWith('timeline')
    },
  )
})
