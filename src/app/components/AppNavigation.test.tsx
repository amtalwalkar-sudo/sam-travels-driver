import type { ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { AppNavigation } from './AppNavigation'
import { createNavigationRegistry } from '../navigation/NavigationRegistry'

const registry = createNavigationRegistry(
  [
    { id: 'drive', featureId: 'drive', label: 'Drive', order: 0 },
    { id: 'timeline', featureId: 'timeline', label: 'Timeline', order: 1 },
  ],
  ['drive', 'timeline'],
)

describe('AppNavigation', () => {
  it('renders registered destinations and marks the active destination', () => {
    const tree = AppNavigation({
      registry,
      activeDestinationId: 'timeline',
      onNavigate: () => undefined,
    })
    const buttons = tree.props.children as ReactElement<{
      'aria-current'?: string
      children: string
    }>[]

    expect(buttons).toHaveLength(2)
    expect(buttons[1]!.props['aria-current']).toBe('page')
    expect(buttons[0]!.props['aria-current']).toBeUndefined()
    expect(buttons.map((button) => button.props.children)).toEqual([
      'Drive',
      'Timeline',
    ])
  })

  it('invokes the selected destination callback when activated', () => {
    const onNavigate = vi.fn()
    const tree = AppNavigation({
      registry,
      activeDestinationId: 'drive',
      onNavigate,
    })
    const buttons = tree.props.children as ReactElement<{
      onClick: () => void
    }>[]

    buttons[1]!.props.onClick()

    expect(onNavigate).toHaveBeenCalledOnce()
    expect(onNavigate).toHaveBeenCalledWith('timeline')
  })

  it('falls back to the configured default if the active ID is stale', () => {
    const tree = AppNavigation({
      registry,
      activeDestinationId: 'removed',
      onNavigate: () => undefined,
    })
    const buttons = tree.props.children as ReactElement<{
      'aria-current'?: string
      children: string
    }>[]

    expect(buttons[0]!.props['aria-current']).toBe('page')
  })
})
