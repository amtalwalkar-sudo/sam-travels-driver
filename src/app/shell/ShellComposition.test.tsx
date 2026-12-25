import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  createShellComposition,
  renderShellSlots,
} from './ShellComposition'
import { ResponsiveLayout } from '../layout/ResponsiveLayout'

function FirstSlot() {
  return <span>First slot</span>
}

function SecondSlot() {
  return <span>Second slot</span>
}

function FuelControl() {
  return <button type="button">Fuel</button>
}

const contentRegions = [
  {
    id: 'drive',
    content: <p>Drive content</p>,
    columns: { mobile: 12, tablet: 12, desktop: 8 },
  },
]

describe('configurable App Shell composition', () => {
  it('renders header slots and global controls in configured order', () => {
    const shell = createShellComposition({
      header: {
        leading: [
          { id: 'second', ownerId: 'drive', component: SecondSlot, order: 1 },
          { id: 'first', ownerId: 'drive', component: FirstSlot, order: 0 },
        ],
        center: [],
        trailing: [],
      },
      globalControls: [
        { id: 'fuel', ownerId: 'fuel', component: FuelControl, order: 0 },
      ],
      requiredGlobalControlIds: ['fuel'],
      contentRegions,
    })
    const headerMarkup = renderToStaticMarkup(
      <>
        {renderShellSlots(shell.header.leading)}
        {renderShellSlots(shell.globalControls)}
      </>,
    )

    expect(headerMarkup.indexOf('First slot')).toBeLessThan(
      headerMarkup.indexOf('Second slot'),
    )
    expect(headerMarkup).toContain('Fuel')
  })

  it('protects required global controls from accidental removal', () => {
    expect(() =>
      createShellComposition({
        header: { leading: [], center: [], trailing: [] },
        globalControls: [],
        requiredGlobalControlIds: ['fuel'],
        contentRegions,
      }),
    ).toThrow('Required global control is missing: fuel')
  })

  it(
    'rejects duplicate slot identities across header and global controls',
    () => {
      expect(() =>
        createShellComposition({
          header: {
            leading: [
              {
                id: 'brand',
                ownerId: 'app-shell',
                component: FirstSlot,
                order: 0,
              },
            ],
            center: [],
            trailing: [],
          },
          globalControls: [
            { id: 'brand', ownerId: 'fuel', component: FuelControl, order: 0 },
          ],
          contentRegions,
        }),
      ).toThrow('Duplicate shell slot id: brand')
    },
  )

  it('keeps responsive content regions independently composable', () => {
    const shell = createShellComposition({
      header: { leading: [], center: [], trailing: [] },
      globalControls: [],
      contentRegions: [
        ...contentRegions,
        {
          id: 'supporting',
          content: <p>Supporting content</p>,
          columns: { mobile: 12, tablet: 6, desktop: 4 },
        },
      ],
    })
    const markup = renderToStaticMarkup(
      <ResponsiveLayout regions={shell.contentRegions} />,
    )

    expect(markup).toContain('data-region="drive"')
    expect(markup).toContain('data-region="supporting"')
    expect(markup).toContain('Supporting content')
  })
})
