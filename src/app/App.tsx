import { useState } from 'react'
import { AppShell } from './AppShell'
import { featureRegistry, getFeatureById } from './features/featureRegistry'
export default function App() {
  const [activeFeatureId, setActiveFeatureId] = useState('drive')
  const activeFeature = getFeatureById(activeFeatureId)
  const FeatureScreen = activeFeature.component
  return (
    <AppShell
      features={featureRegistry}
      activeFeatureId={activeFeature.id}
      onNavigate={setActiveFeatureId}
    >
      <FeatureScreen />
    </AppShell>
  )
}
