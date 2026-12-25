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

function renderState(driverState: Shift['driverState']) {
  return renderToStaticMarkup(
    <DriverStatePanel
      shift={{ ...baseShift, driverState }}
      timer="00:12:34"
      tripBusy={false}
      pendingFareEndedAt="2026-01-01T08:30:00.000Z"
      onStartTrip={() => undefined}
      onEndTrip={() => undefined}
      onRequestCancellation={() => undefined}
    />,
  )
}

describe('DriverStatePanel', () => {
  it('shows Going to Pickup immediately after shift start', () => {
    const markup = renderState('going-to-pickup')
    expect(markup).toContain('Going to Pickup')
    expect(markup).toContain('on your way to the next pickup')
    expect(markup).toContain('00:12:34')
    expect(markup).toContain('Swipe to Start Trip')
    expect(markup).toContain('Cancel pickup')
    expect(markup).toContain('data-driver-state="going-to-pickup"')
  })

  it('shows the passenger-on-board state and End Trip action', () => {
    const markup = renderState('passenger-onboard')
    expect(markup).toContain('Passenger On Board')
    expect(markup).toContain('Swipe to End Trip')
    expect(markup).not.toContain('Cancel pickup')
  })

  it('shows fare entry as the blocking next action', () => {
    const markup = renderState('fare-pending')
    expect(markup).toContain('Fare Entry Required')
    expect(markup).toContain('Trip ended at')
    expect(markup).not.toContain('state-timer')
    expect(markup).not.toContain('Swipe to Start Trip')
  })
})
