import { AppHeader } from './components/AppHeader'
import { AppNavigation } from './components/AppNavigation'
import type { FeatureDefinition } from './features/FeatureDefinition'
import { ResponsiveLayout } from './layout/ResponsiveLayout'
import {
  createShellComposition,
  renderShellSlots,
} from './shell/ShellComposition'
import type { AppShellCompositionInput } from './shell/ShellComposition'
import './shell.css'

interface Props {
  composition: AppShellCompositionInput
  features: readonly FeatureDefinition[]
  activeFeatureId: string
  onNavigate: (id: string) => void
}

export function AppShell({
  composition,
  features,
  activeFeatureId,
  onNavigate,
}: Props) {
  const shell = createShellComposition(composition)

  return (
    <div className="app-shell">
      <AppHeader
        leadingSlots={renderShellSlots(shell.header.leading)}
        centerSlots={renderShellSlots(shell.header.center)}
        trailingSlots={renderShellSlots(shell.header.trailing)}
        globalControls={renderShellSlots(shell.globalControls)}
      />
      <main className="app-content">
        <ResponsiveLayout regions={shell.contentRegions} />
      </main>
      <AppNavigation
        features={features}
        activeFeatureId={activeFeatureId}
        onNavigate={onNavigate}
      />
    </div>
  )
}
