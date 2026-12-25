import { AppHeader } from './components/AppHeader'
import { AppNavigation } from './components/AppNavigation'
import type { FeatureDefinition } from './features/FeatureDefinition'
import { ResponsiveLayout } from './layout/ResponsiveLayout'
import type { ResponsiveRegion } from './layout/ResponsiveLayout'
import './shell.css'

interface Props {
  regions: readonly ResponsiveRegion[]
  features: readonly FeatureDefinition[]
  activeFeatureId: string
  onNavigate: (id: string) => void
}

export function AppShell({
  regions,
  features,
  activeFeatureId,
  onNavigate,
}: Props) {
  return (
    <div className="app-shell">
      <AppHeader />
      <main className="app-content">
        <ResponsiveLayout regions={regions} />
      </main>
      <AppNavigation
        features={features}
        activeFeatureId={activeFeatureId}
        onNavigate={onNavigate}
      />
    </div>
  )
}
