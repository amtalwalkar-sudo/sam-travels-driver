import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ShiftSetupForm } from './ShiftSetupForm'

describe('ShiftSetupForm', () => {
  it('requires confirmation of the previous closing odometer before starting', () => {
    const markup = renderToStaticMarkup(
      <ShiftSetupForm
        odometer="12150"
        setOdometer={() => undefined}
        previousShiftExists
        hasPreviousOdometer
        needsPreviousConfirmation
        odometerConfirmed={false}
        setOdometerConfirmed={() => undefined}
        saving={false}
        onSubmit={() => undefined}
      />,
    )

    expect(markup).toContain(
      'I confirm this previous closing odometer reading.',
    )
    expect(markup).toContain('type="checkbox"')
    expect(markup).toContain('disabled=""')
  })
})
