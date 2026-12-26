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
  arrivedAt?: string
}

export function CancellationEntryForm(props: Props) {
  return (
    <ContextualFormSurface title="Cancel pickup">
      <form
        className="end-shift-form driver-context-form"
        onSubmit={props.onSubmit}
      >
        <h3>Cancel pickup</h3>
        {props.arrivedAt && (
          <p className="form-context">
            Arrived at{' '}
            {new Date(props.arrivedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </p>
        )}
        <fieldset className="cancellation-type-options">
          <legend>Who cancelled?</legend>
          <button
            type="button"
            aria-pressed={props.cancellationType === 'driver'}
            className={
              props.cancellationType === 'driver'
                ? 'choice-button selected'
                : 'choice-button'
            }
            disabled={props.busy}
            onClick={() => props.setCancellationType('driver')}
          >
            Driver cancellation
          </button>
          <button
            type="button"
            aria-pressed={props.cancellationType === 'passenger'}
            className={
              props.cancellationType === 'passenger'
                ? 'choice-button selected'
                : 'choice-button'
            }
            disabled={props.busy}
            onClick={() => props.setCancellationType('passenger')}
          >
            Passenger cancellation
          </button>
        </fieldset>
        <label htmlFor="cancellation-fee">Cancellation fee (₹)</label>
        <button
          type="button"
          className="zero-fee-button"
          disabled={props.busy}
          onClick={() => props.setFeeAmount('0')}
        >
          No fee — ₹0
        </button>
        <input
          id="cancellation-fee"
          autoFocus
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          required
          value={props.feeAmount}
          onChange={(event) => props.setFeeAmount(event.target.value)}
          placeholder="Enter fee received"
        />
        <span className="form-hint">
          This is recorded as a cancellation, not a completed passenger trip.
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
