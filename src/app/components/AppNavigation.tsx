import {
  getOrderedNavigationDestinations,
  resolveActiveDestination,
} from '../navigation/NavigationRegistry'
import type { NavigationRegistry } from '../navigation/NavigationRegistry'

interface Props {
  registry: NavigationRegistry
  activeDestinationId: string
  onNavigate: (id: string) => void
}

export function AppNavigation({
  registry,
  activeDestinationId,
  onNavigate,
}: Props) {
  const activeDestination = resolveActiveDestination(
    registry,
    activeDestinationId,
  )

  return (
    <nav className="bottom-nav" aria-label="Main navigation">
      {getOrderedNavigationDestinations(registry).map((destination) => (
        <button
          key={destination.id}
          type="button"
          className="nav-item"
          aria-current={
            destination.id === activeDestination.id ? 'page' : undefined
          }
          onClick={() => onNavigate(destination.id)}
        >
          {destination.label}
        </button>
      ))}
    </nav>
  )
}
