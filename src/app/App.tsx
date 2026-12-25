import { useState } from 'react'
import { AppShell } from './AppShell'
import {
  featureRegistry,
  getDefaultFeatureId,
  getFeatureById,
} from './features/featureRegistry'
import { createShellComposition } from './shell/ShellComposition'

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
  const [activeFeatureId, setActiveFeatureId] = useState(getDefaultFeatureId)
  const activeFeature = getFeatureById(activeFeatureId)
  const FeatureScreen = activeFeature.component
  const composition = createShellComposition({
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
  })

  return (
    <AppShell
      composition={composition}
      features={featureRegistry}
      activeFeatureId={activeFeature.id}
      onNavigate={setActiveFeatureId}
    />
  )
}
