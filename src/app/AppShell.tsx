import type { ReactNode } from 'react'
import { AppHeader } from './components/AppHeader'
import { AppNavigation } from './components/AppNavigation'
import type { FeatureDefinition } from './features/FeatureDefinition'
import { ResponsiveLayout } from './layout/ResponsiveLayout'
import './shell.css'
interface Props { children: ReactNode; features: readonly FeatureDefinition[]; activeFeatureId: string; onNavigate: (id: string) => void }
export function AppShell({ children, features, activeFeatureId, onNavigate }: Props) {
  return <div className="app-shell">
    <AppHeader />
    <main className="app-content">
      <ResponsiveLayout>
        <div className="layout-region layout-region--primary" data-region="primary">{children}</div>
      </ResponsiveLayout>
    </main>
    <AppNavigation features={features} activeFeatureId={activeFeatureId} onNavigate={onNavigate} />
  </div>
}
