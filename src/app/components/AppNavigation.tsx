import type { FeatureDefinition } from '../features/FeatureDefinition'
interface Props {
  features: readonly FeatureDefinition[]
  activeFeatureId: string
  onNavigate: (id: string) => void
}
export function AppNavigation({
  features,
  activeFeatureId,
  onNavigate,
}: Props) {
  return (
    <nav className="bottom-nav" aria-label="Main navigation">
      {features.map((feature) => (
        <button
          key={feature.id}
          type="button"
          className="nav-item"
          aria-current={feature.id === activeFeatureId ? 'page' : undefined}
          onClick={() => onNavigate(feature.id)}
        >
          {feature.label}
        </button>
      ))}
    </nav>
  )
}
