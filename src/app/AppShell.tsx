import { AppHeader } from './components/AppHeader'
import { AppNavigation } from './components/AppNavigation'
import { ResponsiveLayout } from './layout/ResponsiveLayout'
import {
  createShellComposition,
  renderShellSlots,
} from './shell/ShellComposition'
import type { AppShellCompositionInput } from './shell/ShellComposition'
import { resolveActiveDestination } from './navigation/NavigationRegistry'
import type { NavigationRegistry } from './navigation/NavigationRegistry'
import './shell.css'

interface Props {
  composition: AppShellCompositionInput
  navigationRegistry: NavigationRegistry
  activeDestinationId: string
  onNavigate: (id: string) => void
}

export function AppShell({
  composition,
  navigationRegistry,
  activeDestinationId,
  onNavigate,
}: Props) {
  const shell = createShellComposition(composition)
  const activeDestination = resolveActiveDestination(
    navigationRegistry,
    activeDestinationId,
  )

  return (
    <div className="app-shell">
      {import.meta.env.VITE_APP_ENV === 'test' && (
        <div className="environment-banner" role="status">
          TEST ENVIRONMENT · TEST DATA ONLY
        </div>
      )}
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
        registry={navigationRegistry}
        activeDestinationId={activeDestination.id}
        onNavigate={onNavigate}
      />
    </div>
  )
}
