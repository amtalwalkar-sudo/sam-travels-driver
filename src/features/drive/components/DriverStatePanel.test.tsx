import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Shift } from '../../../domain/shift/Shift'
import { DriverStatePanel } from './DriverStatePanel'

const shift: Shift = {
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

describe('DriverStatePanel', () => {
  it('shows the current driver state, timer and next workflow action', () => {
    const markup = renderToStaticMarkup(
      <DriverStatePanel
        shift={shift}
        timer="00:12:34"
        tripBusy={false}
        onStartTrip={() => undefined}
        onEndTrip={() => undefined}
        onRequestCancellation={() => undefined}
      />,
    )

    expect(markup).toContain('Going to Pickup')
    expect(markup).toContain('00:12:34')
    expect(markup).toContain('Swipe right to Start Trip')
    expect(markup).toContain('Cancel pickup')
  })
})
