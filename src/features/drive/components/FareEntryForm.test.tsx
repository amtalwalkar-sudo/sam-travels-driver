import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { FareEntryForm } from './FareEntryForm'

describe('FareEntryForm', () => {
  it('requires a non-negative fare while leaving toll and parking optional', () => {
    const markup = renderToStaticMarkup(
      <FareEntryForm
        fareAmount="0"
        setFareAmount={() => undefined}
        tollAmount=""
        setTollAmount={() => undefined}
        parkingAmount=""
        setParkingAmount={() => undefined}
        busy={false}
        onSubmit={() => undefined}
      />,
    )

    expect(markup).toContain('id="fare-amount"')
    expect(markup).toContain('min="0"')
    expect(markup).toContain('required=""')
    expect(markup).toContain(
      'Fare is required. Enter 0 if no fare was collected.',
    )
    expect(markup).toContain('id="toll-amount"')
    expect(markup).toContain('id="parking-amount"')
  })

  it('shows a retryable error inside the visible fare form surface', () => {
    const markup = renderToStaticMarkup(
      <FareEntryForm
        fareAmount="0"
        setFareAmount={() => undefined}
        tollAmount=""
        setTollAmount={() => undefined}
        parkingAmount=""
        setParkingAmount={() => undefined}
        busy={false}
        onSubmit={() => undefined}
        error="Could not save. Your entries are still here; please retry."
      />,
    )

    expect(markup).toContain('role="alert"')
    expect(markup).toContain(
      'Could not save. Your entries are still here; please retry.',
    )
    expect(markup).toContain('Save Fare')
  })
})
