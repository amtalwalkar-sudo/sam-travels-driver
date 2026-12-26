import type { FormEvent } from 'react'
import { ContextualFormSurface } from './ContextualFormSurface'
import formContract from '../../../../contracts/driver-form-contract.json'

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
  const fields = formContract.fare.fields
  const fareField = fields[0]!
  const tollField = fields[1]!
  const parkingField = fields[2]!
  const total =
    Number(props.fareAmount || 0) +
    Number(props.tollAmount || 0) +
    Number(props.parkingAmount || 0)
  const tripEndedTime = props.tripEndedAt
    ? new Date(props.tripEndedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null
  return (
    <ContextualFormSurface title={formContract.fare.title}>
      <form
        className="end-shift-form driver-context-form"
        onSubmit={props.onSubmit}
      >
        <h3>{formContract.fare.heading}</h3>
        {tripEndedTime && (
          <p className="form-context">Trip ended at {tripEndedTime}</p>
        )}
        <label htmlFor="fare-amount">{fareField.label}</label>
        <input
          id="fare-amount"
          autoFocus
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          required
          value={props.fareAmount}
          onChange={(event) => props.setFareAmount(event.target.value)}
          placeholder={fareField.placeholder}
        />
        <label htmlFor="toll-amount">{tollField.label}</label>
        <input
          id="toll-amount"
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          value={props.tollAmount}
          onChange={(event) => props.setTollAmount(event.target.value)}
          placeholder={tollField.placeholder}
        />
        <label htmlFor="parking-amount">{parkingField.label}</label>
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
          {formContract.fare.help}
        </span>
        <button type="submit" disabled={props.busy || !props.fareAmount.trim()}>
          {props.busy ? formContract.fare.busyLabel : formContract.fare.submitLabel}
        </button>
      </form>
    </ContextualFormSurface>
  )
}
