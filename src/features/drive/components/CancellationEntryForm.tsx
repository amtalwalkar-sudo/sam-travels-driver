import type { FormEvent } from 'react'
import type { CancellationType } from '../../../domain/trip/Cancellation'
import { ContextualFormSurface } from './ContextualFormSurface'

interface Props {
  cancellationType: CancellationType | ''
  setCancellationType: (value: CancellationType | '') => void
  feeAmount: string
  setFeeAmount: (value: string) => void
  busy: boolean
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onCancel: () => void
}

export function CancellationEntryForm(props: Props) {
  return (
    <ContextualFormSurface title="Cancel pickup">
      <form
        className="end-shift-form driver-context-form"
        onSubmit={props.onSubmit}
      >
        <h3>Record cancellation</h3>
        <label htmlFor="cancellation-type">Who cancelled?</label>
        <select
          id="cancellation-type"
          required
          value={props.cancellationType}
          onChange={(event) =>
            props.setCancellationType(
              event.target.value as CancellationType | '',
            )
          }
        >
          <option value="">Select cancellation type</option>
          <option value="driver">Driver cancellation</option>
          <option value="passenger">Passenger cancellation</option>
        </select>
        <label htmlFor="cancellation-fee">Cancellation fee (₹)</label>
        <input
          id="cancellation-fee"
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          required
          value={props.feeAmount}
          onChange={(event) => props.setFeeAmount(event.target.value)}
          placeholder="Enter 0 if no fee was received"
        />
        <span className="form-hint">
          A cancellation is recorded separately; it is not a completed
          passenger trip.
        </span>
        <button
          type="submit"
          disabled={
            props.busy || !props.cancellationType || !props.feeAmount.trim()
          }
        >
          {props.busy ? 'Saving cancellation…' : 'Save cancellation'}
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={props.busy}
          onClick={props.onCancel}
        >
          Keep current pickup
        </button>
      </form>
    </ContextualFormSurface>
  )
}
