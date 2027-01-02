import type { FormEvent } from 'react'
import type { CancellationType } from '../../../domain/trip/Cancellation'
import formContract from '../../../../contracts/driver-form-contract.json'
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
  error?: string
}

export function CancellationEntryForm(props: Props) {
  const driverType = formContract.cancellation.types[0]!
  const passengerType = formContract.cancellation.types[1]!
  const feeField = formContract.cancellation.fee

  return (
    <ContextualFormSurface
      title={formContract.cancellation.title}
      className="cancellation-form-surface"
    >
      <form
        className="end-shift-form driver-context-form"
        onSubmit={props.onSubmit}
      >
        <div className="driver-form-fields">
          <h3>{formContract.cancellation.heading}</h3>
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
            <legend>{formContract.cancellation.whoCancelledLabel}</legend>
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
              {driverType.label}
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
              {passengerType.label}
            </button>
          </fieldset>
          <label htmlFor={feeField.id}>{feeField.label}</label>
          <input
            id={feeField.id}
            autoFocus
            type="number"
            inputMode="decimal"
            min={feeField.min}
            step={feeField.step}
            required={feeField.required}
            value={props.feeAmount}
            onChange={(event) => props.setFeeAmount(event.target.value)}
            placeholder={feeField.placeholder}
          />
          <button
            type="button"
            className="zero-fee-button"
            disabled={props.busy}
            onClick={() => props.setFeeAmount('0')}
          >
            {formContract.cancellation.zeroFeeLabel}
          </button>
          <span className="form-hint">{formContract.cancellation.help}</span>
        </div>
        <div className="driver-form-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={props.busy}
            onClick={props.onCancel}
          >
            {formContract.cancellation.keepPickupLabel}
          </button>
          <button
            type="submit"
            disabled={
              props.busy || !props.cancellationType || !props.feeAmount.trim()
            }
          >
            {props.busy
              ? formContract.cancellation.busyLabel
              : formContract.cancellation.submitLabel}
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
