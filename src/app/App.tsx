import { useEffect, useMemo, useState } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'
import {
  startAddressEnrichment,
  requestAddressEnrichment,
} from './addressEnrichment'
import {
  startLocationSnapshotPolling,
  getLatestLocationSnapshot,
  captureLocationSnapshot,
} from '../infrastructure/platform/LocationSnapshot'
import { OverlayPermissionStartup } from './OverlayPermissionStartup'
import { FuelShortcut } from '../features/fuel/FuelShortcut'
import DriveScreen from '../features/drive/DriveScreen'
import { AppShell } from './AppShell'
import { createDriverStateRepository } from '../infrastructure/persistence/createDriverStateRepository'
import { driverOperations } from './driverOperations'
import { nativeOverlay } from '../infrastructure/platform/OverlayControl'
import { DriverRuntimeProvider } from '../runtime/DriverRuntimeContext'
import {
  BackupCoordinator,
  createDefaultBackupDatasetRegistry,
  type BackupRestoreAdapter,
} from '../application/backup'
import { BackupRuntimeProvider } from '../runtime/BackupRuntimeContext'
import { BackupWorkerGateway } from '../infrastructure/backup/BackupWorkerGateway'
import { createBackupSessionStore } from '../infrastructure/backup/BackupSessionStore'
import { LocalStorageBackupMetadataStore } from '../infrastructure/backup/BackupMetadataStore'
import { APP_ENVIRONMENT } from '../infrastructure/backup/BackupEnvironment'
import { featureRegistry, getFeatureById } from './features/featureRegistry'
import {
  createNavigationRegistry,
  resolveActiveDestination,
} from './navigation/NavigationRegistry'
import { composeSurfaces } from './surfaces/SurfaceComposition'
import type { SurfaceCompositionConfig } from './surfaces/SurfaceComposition'
import { createSurfaceRegistry } from './surfaces/SurfaceDefinition'
const nativeBackupVault = registerPlugin<{
  consumeBackupOAuthCallback(): Promise<{ uri: string | null }>
}>('BackupVault')

const navigationRegistry = createNavigationRegistry(
  [
    { id: 'drive', featureId: 'drive', label: 'Drive', order: 0 },
    { id: 'timeline', featureId: 'timeline', label: 'Timeline', order: 1 },
    { id: 'backup', featureId: 'backup', label: 'Backup', order: 2 },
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
  const backupRuntime = useMemo(() => {
    const adapter =
      createDriverStateRepository() as unknown as BackupRestoreAdapter
    const registry = createDefaultBackupDatasetRegistry()
    const gateway = new BackupWorkerGateway()
    return {
      coordinator: new BackupCoordinator(
        registry,
        adapter,
        gateway,
        new LocalStorageBackupMetadataStore(),
      ),
      session: createBackupSessionStore(),
      gateway,
      environment: APP_ENVIRONMENT as 'test' | 'production',
    }
  }, [])
  const [activeDestinationId, setActiveDestinationId] = useState(() =>
    window.location.pathname === '/backup/oauth/callback' ||
    new URLSearchParams(window.location.search).has('ticket') ||
    new URLSearchParams(window.location.search).has('error')
      ? 'backup'
      : navigationRegistry.defaultDestinationId,
  )
  useEffect(() => startLocationSnapshotPolling(), [])
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let active = true
    const consumeCallback = () => {
      void nativeBackupVault.consumeBackupOAuthCallback().then(({ uri }) => {
        if (active && uri) {
          sessionStorage.setItem('sam-travels:backup-oauth-callback', uri)
          setActiveDestinationId('backup')
          window.dispatchEvent(new Event('sam-travels:backup-oauth-callback'))
        }
      })
    }
    consumeCallback()
    window.addEventListener('focus', consumeCallback)
    document.addEventListener('visibilitychange', consumeCallback)
    return () => {
      active = false
      window.removeEventListener('focus', consumeCallback)
      document.removeEventListener('visibilitychange', consumeCallback)
    }
  }, [])
  const activeDestination = resolveActiveDestination(
    navigationRegistry,
    activeDestinationId,
  )
  const activeFeature = getFeatureById(activeDestination.featureId)
  const FeatureScreen = activeFeature.component
  const surfaceId = `${activeFeature.id}-main`
  const surfaceRegistry = createSurfaceRegistry([
    { id: surfaceId, featureId: activeFeature.id, component: FeatureScreen },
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
        { id: 'brand', ownerId: 'app-shell', component: BrandSlot, order: 0 },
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
      { id: 'fuel', ownerId: 'fuel', component: FuelShortcut, order: 0 },
    ],
    requiredGlobalControlIds: ['fuel'],
    contentRegions: composeSurfaces(surfaceRegistry, surfaceComposition),
  }
  return (
    <BackupRuntimeProvider value={backupRuntime}>
      <>
        {activeFeature.id !== 'drive' && (
          <div aria-hidden="true" style={{ display: 'none' }}>
            {/* Keep Drive's workspace and overlay listeners mounted, but pause its presentation clock. */}
            <DriveScreen active={false} />
          </div>
        )}
        <AppShell
          composition={composition}
          navigationRegistry={navigationRegistry}
          activeDestinationId={activeDestination.id}
          onNavigate={setActiveDestinationId}
        />
      </>
    </BackupRuntimeProvider>
  )
}
const driverRuntime = {
  operations: driverOperations,
  overlay: nativeOverlay,
  getLatestLocationSnapshot,
  captureLocationSnapshot,
  requestAddressEnrichment,
  isNativePlatform: () => Capacitor.isNativePlatform(),
}

export default function App() {
  useEffect(() => startAddressEnrichment(), [])
  return (
    <OverlayPermissionStartup>
      <DriverRuntimeProvider value={driverRuntime}>
        <AppWorkspace />
      </DriverRuntimeProvider>
    </OverlayPermissionStartup>
  )
}
