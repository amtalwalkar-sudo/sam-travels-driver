import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { AppShell } from '../AppShell'
import { createNavigationRegistry } from '../navigation/NavigationRegistry'
import {
  composeSurfaces,
  reorderSurfaces,
} from '../surfaces/SurfaceComposition'
import type { SurfaceCompositionConfig } from '../surfaces/SurfaceComposition'
import { createSurfaceRegistry } from '../surfaces/SurfaceDefinition'
import { createShellComposition } from './ShellComposition'

function DriveStateSurface() {
  return <p>Current driver state</p>
}

function TimelineSurface() {
  return <p>Recent timeline</p>
}

function BrandSlot() {
  return <h1>Sam Travels</h1>
}

function FuelShortcut() {
  return <button type="button">Fuel shortcut</button>
}

function ConnectionSlot() {
  return <span>Offline ready</span>
}

const surfaces = createSurfaceRegistry([
  { id: 'drive-state', featureId: 'drive', component: DriveStateSurface },
  { id: 'timeline-summary', featureId: 'timeline', component: TimelineSurface },
])

const navigationRegistry = createNavigationRegistry(
  [
    { id: 'drive', featureId: 'drive', label: 'Drive', order: 0 },
    { id: 'timeline', featureId: 'timeline', label: 'Timeline', order: 1 },
  ],
  ['drive', 'timeline'],
)

const surfaceComposition: SurfaceCompositionConfig = {
  regions: [
    { id: 'main', order: 0, columns: { mobile: 12, tablet: 12, desktop: 8 } },
    {
      id: 'supporting',
      order: 1,
      columns: { mobile: 12, tablet: 6, desktop: 4 },
    },
  ],
  placements: [
    {
      surfaceId: 'drive-state',
      regionId: 'main',
      order: 0,
      columns: { mobile: 12, tablet: 12, desktop: 12 },
    },
    {
      surfaceId: 'timeline-summary',
      regionId: 'main',
      order: 1,
      columns: { mobile: 12, tablet: 12, desktop: 12 },
    },
  ],
}

function renderShell(config: SurfaceCompositionConfig) {
  const composition = createShellComposition({
    header: {
      leading: [
        { id: 'brand', ownerId: 'app-shell', component: BrandSlot, order: 0 },
      ],
      center: [],
      trailing: [
        {
          id: 'connection',
          ownerId: 'app-shell',
          component: ConnectionSlot,
          order: 0,
        },
      ],
    },
    globalControls: [
      { id: 'fuel', ownerId: 'fuel', component: FuelShortcut, order: 0 },
    ],
    requiredGlobalControlIds: ['fuel'],
    contentRegions: composeSurfaces(surfaces, config),
  })

  return renderToStaticMarkup(
    <AppShell
      composition={composition}
      navigationRegistry={navigationRegistry}
      activeDestinationId="drive"
      onNavigate={() => undefined}
    />,
  )
}

describe('surface, shell, and navigation architecture integration', () => {
  it('composes independent surfaces with protected controls and registered navigation', () => {
    const markup = renderShell(surfaceComposition)

    expect(markup).toContain('Sam Travels')
    expect(markup).toContain('Offline ready')
    expect(markup).toContain('Fuel shortcut')
    expect(markup).toContain('Current driver state')
    expect(markup).toContain('Recent timeline')
    expect(markup).toContain('Drive</button>')
    expect(markup).toContain('Timeline</button>')
    expect(markup.indexOf('Current driver state')).toBeLessThan(
      markup.indexOf('Recent timeline'),
    )
  })

  it('allows surface rearrangement without changing shell controls or navigation', () => {
    const reordered = reorderSurfaces(surfaceComposition, 'main', [
      'timeline-summary',
      'drive-state',
    ])
    const markup = renderShell(reordered)

    expect(markup.indexOf('Recent timeline')).toBeLessThan(
      markup.indexOf('Current driver state'),
    )
    expect(markup).toContain('Fuel shortcut')
    expect(markup).toContain('Drive</button>')
    expect(markup).toContain('Timeline</button>')
    expect(navigationRegistry.defaultDestinationId).toBe('drive')
  })
})
