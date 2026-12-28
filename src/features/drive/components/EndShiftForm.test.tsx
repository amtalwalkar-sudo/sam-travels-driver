import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { EndShiftForm } from './EndShiftForm'

describe('EndShiftForm', () => {
  it('requires explicit confirmation before closing an unfinished pickup', () => {
    const markup = renderToStaticMarkup(
      <EndShiftForm
        startOdometerKm={12000}
        value="12100"
        onChange={vi.fn()}
        busy={false}
        unfinishedPickup
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />,
    )

    expect(markup).toContain(
      'I confirm the unfinished pickup will be recorded as a zero-fee driver cancellation.',
    )
    expect(markup).toContain('id="confirm-pickup-cancellation"')
    expect(markup).toContain('disabled=""')
  })

  it('does not require pickup cancellation confirmation from Idle', () => {
    const markup = renderToStaticMarkup(
      <EndShiftForm
        startOdometerKm={12000}
        value="12100"
        onChange={vi.fn()}
        busy={false}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />,
    )

    expect(markup).not.toContain('confirm-pickup-cancellation')
    expect(markup).toContain('Confirm end shift')
  })
})
