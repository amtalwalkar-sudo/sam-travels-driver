import type { FormEvent } from 'react'
import { ContextualFormSurface } from './ContextualFormSurface'

interface Props {
  fareAmount: string
  setFareAmount: (value: string) => void
  tollAmount: string
  setTollAmount: (value: string) => void
  parkingAmount: string
  setParkingAmount: (value: string) => void
  busy: boolean
  tripEndedAt?: string | null
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}

export function FareEntryForm(props: Props) {
  const amounts = [
    props.fareAmount,
    props.tollAmount,
    props.parkingAmount,
  ]
  const total = amounts.reduce(
    (sum, amount) => sum + Number(amount || 0),
    0,
  )
  return (
    <ContextualFormSurface title="Fare entry">
      <form
        className="end-shift-form driver-context-form"
        onSubmit={props.onSubmit}
      >
        <h3>Trip ended · Add fare</h3>
        {props.tripEndedAt && (
          <p className="form-context">
            Trip ended at{' '}
            {new Date(props.tripEndedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>
        )}
        <label htmlFor="fare-amount">Fare amount (₹)</label>
        <input
          id="fare-amount"
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          required
          value={props.fareAmount}
          onChange={(event) => props.setFareAmount(event.target.value)}
          placeholder="Enter fare"
        />
        <label htmlFor="toll-amount">Toll (₹) — optional</label>
        <input
          id="toll-amount"
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          value={props.tollAmount}
          onChange={(event) => props.setTollAmount(event.target.value)}
          placeholder="0"
        />
        <label htmlFor="parking-amount">Parking (₹) — optional</label>
        <input
          id="parking-amount"
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          value={props.parkingAmount}
          onChange={(event) => props.setParkingAmount(event.target.value)}
          placeholder="0"
        />
        <output className="fare-total" aria-live="polite">
          Total: ₹{total.toFixed(2)}
        </output>
        <span className="form-hint">
          Fare is required. Enter 0 if no fare was collected. Toll and parking
          can be left blank.
        </span>
        <button
          type="submit"
          disabled={props.busy || !props.fareAmount.trim()}
        >
          {props.busy ? 'Saving fare…' : 'Save Fare'}
        </button>
      </form>
    </ContextualFormSurface>
  )
}
