import type { ReactNode } from 'react'
import { AppHeader } from './components/AppHeader'
import { AppNavigation } from './components/AppNavigation'
import type { FeatureDefinition } from './features/FeatureDefinition'
import { ResponsiveLayout } from './layout/ResponsiveLayout'
import { LayoutRegion } from './layout/LayoutRegion'
import './shell.css'
interface Props {
  children: ReactNode
  features: readonly FeatureDefinition[]
  activeFeatureId: string
  onNavigate: (id: string) => void
}
export function AppShell({
  children,
  features,
  activeFeatureId,
  onNavigate,
}: Props) {
  return (
    <div className="app-shell">
      <AppHeader />
      <main className="app-content">
        <ResponsiveLayout>
          <LayoutRegion regionId="primary" className="layout-region--primary">
            {children}
          </LayoutRegion>
        </ResponsiveLayout>
      </main>
      <AppNavigation
        features={features}
        activeFeatureId={activeFeatureId}
        onNavigate={onNavigate}
      />
    </div>
  )
}
