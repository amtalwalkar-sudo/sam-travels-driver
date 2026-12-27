import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Shift } from '../../../domain/shift/Shift'
import { DriverStatePanel } from './DriverStatePanel'

const baseShift: Shift = {
  id: 'shift-1' as never,
  startedAt: '2026-01-01T08:00:00.000Z',
  startOdometerKm: 12000,
  endedAt: null,
  endOdometerKm: null,
  status: 'active',
  driverState: 'going-to-pickup',
  stateEnteredAt: '2026-01-01T08:00:00.000Z',
  activeTripId: null,
}

function renderState(
  driverState: Shift['driverState'],
  onOpenFareForm?: () => void,
) {
  return renderToStaticMarkup(
    <DriverStatePanel
      shift={{ ...baseShift, driverState }}
      timer="00:12:34"
      tripBusy={false}
      onStartPickupLeg={() => undefined}
      onArriveAtPickup={() => undefined}
      onStartTrip={() => undefined}
      onEndTrip={() => undefined}
      onRequestCancellation={() => undefined}
      onOpenFareForm={onOpenFareForm}
    />,
  )
}

describe('DriverStatePanel', () => {
  it('shows Idle immediately after shift start', () => {
    const markup = renderState('idle')
    expect(markup).toContain('Idle')
    expect(markup).toContain('Swipe to Go to Pickup')
    expect(markup).toContain('00:12:34')
    expect(markup).not.toContain('Cancel pickup')
    expect(markup).toContain('data-driver-state="idle"')
  })

  it('shows Going to Pickup with an arrival-only swipe and no cancellation', () => {
    const markup = renderState('going-to-pickup')
    expect(markup).toContain('Going to Pickup')
    expect(markup).toContain('Swipe to Arrive at Pickup')
    expect(markup).not.toContain('Cancel pickup')
  })

  it('shows At Pickup with Start Trip and Cancel Pickup', () => {
    const markup = renderState('at-pickup')
    expect(markup).toContain('At Pickup')
    expect(markup).toContain('Swipe to Start Trip')
    expect(markup).toContain('Cancel pickup')
  })

  it('shows the passenger trip state and End Trip action', () => {
    const markup = renderState('passenger-onboard')
    expect(markup).toContain('Passenger Trip')
    expect(markup).toContain('Swipe to End Trip')
    expect(markup).not.toContain('Cancel pickup')
  })

  it('leaves fare entry to its contextual pop-up form', () => {
    expect(renderState('fare-pending')).toBe('')
  })

  it('offers a reopen action after the fare form is dismissed', () => {
    expect(renderState('fare-pending', () => undefined)).toContain('Enter fare')
  })
})
