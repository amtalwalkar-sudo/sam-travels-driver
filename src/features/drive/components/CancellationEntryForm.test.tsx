import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CancellationEntryForm } from './CancellationEntryForm'

describe('CancellationEntryForm', () => {
  it('shows required cancellation fields and allows a zero fee', () => {
    const markup = renderToStaticMarkup(
      <CancellationEntryForm
        cancellationType="passenger"
        setCancellationType={() => undefined}
        feeAmount="0"
        setFeeAmount={() => undefined}
        busy={false}
        onSubmit={() => undefined}
        onCancel={() => undefined}
      />,
    )
    expect(markup).toContain('Passenger cancellation')
    expect(markup).toContain('Cancellation fee')
    expect(markup).toContain('No fee — ₹0')
    expect(markup).toContain('Driver cancellation')
    expect(markup).toContain('value="0"')
    expect(markup).toContain('Save cancellation')
    expect(markup).toContain('not a completed passenger trip')
  })
})
