import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { OverlayFormApp } from './OverlayFormApp'

describe('shared native overlay form entry', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('uses the shared fare form component and native bridge state', () => {
    vi.stubGlobal('window', {
      location: { search: '?overlayForm=fare' },
      NativeDriverForm: {
        getInitialState: () =>
          JSON.stringify({
            formType: 'fare',
            fareAmount: '0',
            tollAmount: '',
            parkingAmount: '',
          }),
        persistDraft: vi.fn(),
        submit: vi.fn(),
        close: vi.fn(),
      },
    })

    const markup = renderToStaticMarkup(<OverlayFormApp />)
    expect(markup).toContain('id="fare-amount"')
    expect(markup).toContain('id="toll-amount"')
    expect(markup).toContain('id="parking-amount"')
    expect(markup).toContain('Save Fare')
  })

  it('uses the shared cancellation form component', () => {
    vi.stubGlobal('window', {
      location: { search: '?overlayForm=cancellation' },
      NativeDriverForm: {
        getInitialState: () =>
          JSON.stringify({
            formType: 'cancellation',
            cancellationType: 'passenger',
            feeAmount: '0',
          }),
        persistDraft: vi.fn(),
        submit: vi.fn(),
        close: vi.fn(),
      },
    })

    const markup = renderToStaticMarkup(<OverlayFormApp />)
    expect(markup).toContain('Passenger cancellation')
    expect(markup).toContain('Cancellation fee')
    expect(markup).toContain('Save cancellation')
  })
})
