import type { FormEvent } from 'react'
import formContract from '../../../../contracts/driver-form-contract.json'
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
  onClose?: () => void
  error?: string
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
        <div className="driver-form-fields">
          <h3>{formContract.fare.heading}</h3>
          {tripEndedTime && (
            <p className="form-context">Trip ended at {tripEndedTime}</p>
          )}
          <label htmlFor={fareField.id}>{fareField.label}</label>
          <input
            id={fareField.id}
            autoFocus
            type="number"
            inputMode="decimal"
            min={fareField.min}
            step={fareField.step}
            required={fareField.required}
            value={props.fareAmount}
            onChange={(event) => props.setFareAmount(event.target.value)}
            placeholder={fareField.placeholder}
          />
          <label htmlFor={tollField.id}>{tollField.label}</label>
          <input
            id={tollField.id}
            type="number"
            inputMode="decimal"
            min={tollField.min}
            step={tollField.step}
            value={props.tollAmount}
            onChange={(event) => props.setTollAmount(event.target.value)}
            placeholder={tollField.placeholder}
          />
          <label htmlFor={parkingField.id}>{parkingField.label}</label>
          <input
            id={parkingField.id}
            type="number"
            inputMode="decimal"
            min={parkingField.min}
            step={parkingField.step}
            value={props.parkingAmount}
            onChange={(event) => props.setParkingAmount(event.target.value)}
            placeholder={parkingField.placeholder}
          />
          <output className="fare-total" aria-live="polite">
            Total: ₹{total.toFixed(2)}
          </output>
          <span className="form-hint">{formContract.fare.help}</span>
        </div>
        <div className="driver-form-actions">
          {props.onClose && (
            <button
              type="button"
              className="secondary-button"
              disabled={props.busy}
              onClick={props.onClose}
            >
              {formContract.fare.closeLabel}
            </button>
          )}
          <button
            type="submit"
            disabled={props.busy || !props.fareAmount.trim()}
          >
            {props.busy
              ? formContract.fare.busyLabel
              : formContract.fare.submitLabel}
          </button>
        </div>
      </form>
      {props.error && (
        <p className="operation-message" role="alert">
          {props.error}
        </p>
      )}
    </ContextualFormSurface>
  )
}
