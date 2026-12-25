export interface NavigationItem {
  id: string
  label: string
  availability: 'active' | 'reserved'
}

// The registry keeps destinations declarative. Reserved items remain inert
// until their feature screens are implemented.
export const navigationRegistry: readonly NavigationItem[] = [
  { id: 'drive', label: 'Drive', availability: 'active' },
  { id: 'timeline', label: 'Timeline', availability: 'reserved' },
  { id: 'fuel', label: 'Fuel', availability: 'reserved' },
  { id: 'history', label: 'History', availability: 'reserved' },
]

export function AppNavigation() {
  return (
    <nav className="bottom-nav" aria-label="Main navigation">
      {navigationRegistry.map((item) => (
        <span
          key={item.id}
          aria-current={item.id === 'drive' ? 'page' : undefined}
        >
          {item.label}
        </span>
      ))}
    </nav>
  )
}
