import { useState } from 'react'
import { AppShell } from './AppShell'
import {
  featureRegistry,
  getDefaultFeatureId,
  getFeatureById,
} from './features/featureRegistry'

export default function App() {
  const [activeFeatureId, setActiveFeatureId] = useState(getDefaultFeatureId)
  const activeFeature = getFeatureById(activeFeatureId)
  const FeatureScreen = activeFeature.component

  return (
    <AppShell
      features={featureRegistry}
      activeFeatureId={activeFeature.id}
      onNavigate={setActiveFeatureId}
      regions={[
        {
          id: 'primary',
          content: <FeatureScreen />,
          columns: { mobile: 12, tablet: 12, desktop: 12 },
          className: 'layout-region--primary',
        },
      ]}
    />
  )
}
