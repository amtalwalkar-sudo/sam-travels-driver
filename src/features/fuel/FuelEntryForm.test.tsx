import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { FuelEntryForm, type FuelEntryFormProps } from './FuelEntryForm'

function props(
  overrides: Partial<FuelEntryFormProps> = {},
): FuelEntryFormProps {
  return {
    open: true,
    amountPaid: '250',
    pricePerKg: '78.50',
    odometerKm: '12345',
    partialTankFill: true,
    latestOdometerKm: 12000,
    activeShiftStartedAt: '2026-12-28T08:00:00+05:30',
    activeShiftStartOdometerKm: 11900,
    eventAtLocal: '2026-12-28T08:30',
    busy: false,
    locked: false,
    recoveryBlocked: false,
    message: '',
    quantity: 3.185,
    onOpenFuelForm: vi.fn(),
    onCloseFuelForm: vi.fn(),
    onSubmitFuel: vi.fn(),
    onAmountPaidChange: vi.fn(),
    onPricePerKgChange: vi.fn(),
    onOdometerKmChange: vi.fn(),
    onPartialTankFillChange: vi.fn(),
    onEventAtLocalChange: vi.fn(),
    ...overrides,
  }
}

describe('FuelEntryForm', () => {
  it('renders the established fuel fields and reference context', () => {
    const html = renderToStaticMarkup(<FuelEntryForm {...props()} />)
    expect(html).toContain('Add CNG refill')
    expect(html).toContain('Current odometer (km)')
    expect(html).toContain('Price per kg (₹)')
    expect(html).toContain('Refill amount (₹)')
    expect(html).toContain('Calculated quantity (kg)')
    expect(html).toContain('Refuelled at')
    expect(html).toContain('Partial tank fill')
    expect(html).toContain('Previous fuel odometer:')
    expect(html).toContain('12,000 km')
    expect(html).toContain('3.185')
  })

  it('preserves required input validation and the shared UI contracts', () => {
    const html = renderToStaticMarkup(<FuelEntryForm {...props()} />)
    expect((html.match(/ required/g) ?? []).length).toBe(4)
    expect(html).toContain('for="fuel-odometer"')
    expect(html).toContain('for="fuel-price"')
    expect(html).toContain('for="fuel-amount"')
    expect(html).toContain('for="fuel-event-at"')
    expect(html).toContain('readonly=""')
    expect(html).toContain('data-ui-component="dialog-surface"')
    expect(html).toContain('data-ui-component="field-label"')
    expect(html).toContain('data-ui-component="action-button"')
    expect(html).toContain('type="submit"')
  })

  it('keeps save unavailable while busy and preserves the failure message', () => {
    const html = renderToStaticMarkup(
      <FuelEntryForm
        {...props({ busy: true, message: 'Local write failed.' })}
      />,
    )
    expect(html).toContain('Local write failed.')
    expect(html).toContain('Saving fuel…')
    expect(html).toContain('disabled=""')
  })

  it('locks the exact pending payload after an uncertain save and offers replay', () => {
    const html = renderToStaticMarkup(
      <FuelEntryForm
        {...props({ locked: true, message: 'The save result is uncertain.' })}
      />,
    )
    expect(html).toContain('Retry same fuel save')
    expect(html).toContain('Save outcome is uncertain.')
    expect(html).toContain('disabled=""')
  })

  it('blocks new fuel writes when a previous retry journal is unreadable', () => {
    const html = renderToStaticMarkup(
      <FuelEntryForm
        {...props({
          locked: true,
          recoveryBlocked: true,
          message: 'A previous fuel save could not be recovered safely.',
        })}
      />,
    )
    expect(html).toContain('Fuel recovery blocked')
    expect(html).toContain(
      'New fuel writes are blocked to prevent a duplicate.',
    )
    expect(html).toContain('disabled=""')
  })

  it('renders no dialog when closed while retaining the Fuel entry point', () => {
    const html = renderToStaticMarkup(
      <FuelEntryForm {...props({ open: false })} />,
    )
    expect(html).toContain('>Fuel</button>')
    expect(html).not.toContain('Add CNG refill')
  })
})
