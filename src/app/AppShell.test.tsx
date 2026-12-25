import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { AppShell } from './AppShell'
import type { FeatureDefinition } from './features/FeatureDefinition'
import { createShellComposition } from './shell/ShellComposition'

function Brand() {
  return <h1>Sam Travels</h1>
}

function Connection() {
  return <span>Offline ready</span>
}

function DriveScreen() {
  return <p>Drive screen</p>
}

const feature: FeatureDefinition = {
  id: 'drive',
  label: 'Drive',
  component: DriveScreen,
}

describe('AppShell', () => {
  it(
    'composes configured header, controls, content, and navigation',
    () => {
      const composition = createShellComposition({
        header: {
          leading: [
            { id: 'brand', ownerId: 'app-shell', component: Brand, order: 0 },
          ],
          center: [],
          trailing: [
            {
              id: 'connection',
              ownerId: 'app-shell',
              component: Connection,
              order: 0,
            },
          ],
        },
        globalControls: [],
        contentRegions: [{ id: 'drive-main', content: <DriveScreen /> }],
      })
      const markup = renderToStaticMarkup(
        <AppShell
          composition={composition}
          features={[feature]}
          activeFeatureId="drive"
          onNavigate={() => undefined}
        />,
      )

      expect(markup).toContain('Sam Travels')
      expect(markup).toContain('Offline ready')
      expect(markup).toContain('Drive screen')
      expect(markup).toContain('aria-label="Main navigation"')
      expect(markup).toContain('Drive</button>')
    },
  )
})
