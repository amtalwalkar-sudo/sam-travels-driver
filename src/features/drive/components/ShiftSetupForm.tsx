import type { FormEvent } from 'react'
interface Props {
  odometer: string
  setOdometer: (value: string) => void
  previousShiftExists: boolean
  hasPreviousOdometer: boolean
  needsPreviousConfirmation: boolean
  odometerConfirmed: boolean
  setOdometerConfirmed: (value: boolean) => void
  saving: boolean
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}
export function ShiftSetupForm(props: Props) {
  return (
    <form className="shift-form" onSubmit={props.onSubmit}>
      <label htmlFor="start-odometer">Starting odometer (km)</label>
      <input
        id="start-odometer"
        type="number"
        inputMode="decimal"
        min="0"
        step="0.1"
        required
        value={props.odometer}
        onChange={(event) => props.setOdometer(event.target.value)}
        placeholder="Enter current odometer"
      />
      {props.previousShiftExists && props.hasPreviousOdometer && (
        <span className="form-hint">
          Prefilled from your previous shift's closing reading. Confirm it or
          edit it.
        </span>
      )}
      {props.needsPreviousConfirmation && (
        <label className="confirm-reading">
          <input
            type="checkbox"
            checked={props.odometerConfirmed}
            onChange={(event) =>
              props.setOdometerConfirmed(event.target.checked)
            }
          />
          I have checked and confirm this starting odometer reading.
        </label>
      )}
      <button
        type="submit"
        disabled={
          props.saving ||
          !props.odometer.trim() ||
          props.needsPreviousConfirmation
        }
      >
        {props.saving ? 'Saving shift…' : 'Start shift'}
      </button>
    </form>
  )
}
