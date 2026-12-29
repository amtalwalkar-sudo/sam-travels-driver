import { useEffect, useState } from 'react'
import { startAddressEnrichment } from './addressEnrichment'
import { OverlayPermissionStartup } from './OverlayPermissionStartup'
import { FuelShortcut } from '../features/fuel/FuelShortcut'
import DriveScreen from '../features/drive/DriveScreen'
import { AppShell } from './AppShell'
import { featureRegistry, getFeatureById } from './features/featureRegistry'
import {
  createNavigationRegistry,
  resolveActiveDestination,
} from './navigation/NavigationRegistry'
import { composeSurfaces } from './surfaces/SurfaceComposition'
import type { SurfaceCompositionConfig } from './surfaces/SurfaceComposition'
import { createSurfaceRegistry } from './surfaces/SurfaceDefinition'

// The application composition root is the only place that connects feature
// registrations to navigation. The navigation module itself stays generic.
const navigationRegistry = createNavigationRegistry(
  [
    { id: 'drive', featureId: 'drive', label: 'Drive', order: 0 },
    { id: 'timeline', featureId: 'timeline', label: 'Timeline', order: 1 },
  ],
  featureRegistry.map((feature) => feature.id),
)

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

function AppWorkspace() {
  const [activeDestinationId, setActiveDestinationId] = useState(
    navigationRegistry.defaultDestinationId,
  )
  const activeDestination = resolveActiveDestination(
    navigationRegistry,
    activeDestinationId,
  )
  const activeFeature = getFeatureById(activeDestination.featureId)
  const FeatureScreen = activeFeature.component
  const surfaceId = `${activeFeature.id}-main`
  const surfaceRegistry = createSurfaceRegistry([
    {
      id: surfaceId,
      featureId: activeFeature.id,
      component: FeatureScreen,
    },
  ])
  const surfaceComposition: SurfaceCompositionConfig = {
    regions: [
      {
        id: 'primary',
        order: 0,
        columns: { mobile: 12, tablet: 12, desktop: 12 },
      },
    ],
    placements: [
      {
        surfaceId,
        regionId: 'primary',
        order: 0,
        columns: { mobile: 12, tablet: 12, desktop: 12 },
      },
    ],
  }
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
    globalControls: [
      {
        id: 'fuel',
        ownerId: 'fuel',
        component: FuelShortcut,
        order: 0,
      },
    ],
    requiredGlobalControlIds: ['fuel'],
    contentRegions: composeSurfaces(surfaceRegistry, surfaceComposition),
  }

  return (
    <>
      {activeFeature.id !== 'drive' && (
        <div aria-hidden="true" style={{ display: 'none' }}>
          <DriveScreen />
        </div>
      )}
      <AppShell
        composition={composition}
        navigationRegistry={navigationRegistry}
        activeDestinationId={activeDestination.id}
        onNavigate={setActiveDestinationId}
      />
    </>
  )
}

export default function App() {
  useEffect(() => startAddressEnrichment(), [])

  return (
    <OverlayPermissionStartup>
      <AppWorkspace />
    </OverlayPermissionStartup>
  )
}
