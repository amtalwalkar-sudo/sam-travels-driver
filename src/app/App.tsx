import { useState } from 'react'
import { AppShell } from './AppShell'
import {
  getFeatureById,
} from './features/featureRegistry'
import {
  navigationRegistry,
} from './navigation/navigationRegistry'
import { resolveActiveDestination } from './navigation/NavigationRegistry'

function BrandSlot() {
  return (
    <div>
      <p className="eyebrow">SAM TRAVELS</p>
      <h1>Driver workspace</h1>
    </div>
  )
}

function ConnectionStatusSlot() {
  return (
    <span className="connection-state">
      <span className="status-dot" />
      Offline ready
    </span>
  )
}

export default function App() {
  const [activeDestinationId, setActiveDestinationId] = useState(
    navigationRegistry.defaultDestinationId,
  )
  const activeDestination = resolveActiveDestination(
    navigationRegistry,
    activeDestinationId,
  )
  const activeFeature = getFeatureById(activeDestination.featureId)
  const FeatureScreen = activeFeature.component
  const composition = {
    header: {
      leading: [
        {
          id: 'brand',
          ownerId: 'app-shell',
          component: BrandSlot,
          order: 0,
        },
      ],
      center: [],
      trailing: [
        {
          id: 'connection-status',
          ownerId: 'app-shell',
          component: ConnectionStatusSlot,
          order: 0,
        },
      ],
    },
    globalControls: [],
    requiredGlobalControlIds: [],
    contentRegions: [
      {
        id: 'primary',
        content: <FeatureScreen />,
        columns: { mobile: 12, tablet: 12, desktop: 12 },
        className: 'layout-region--primary',
      },
    ],
  }

  return (
    <AppShell
      composition={composition}
      navigationRegistry={navigationRegistry}
      activeDestinationId={activeDestination.id}
      onNavigate={setActiveDestinationId}
    />
  )
}
