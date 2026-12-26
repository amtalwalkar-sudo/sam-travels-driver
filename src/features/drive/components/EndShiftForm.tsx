import type { FormEvent } from 'react'

interface Props {
  startOdometerKm: number
  value: string
  onChange: (value: string) => void
  busy: boolean
  pickupInProgress: boolean
  closePickupConfirmed: boolean
  onClosePickupConfirmedChange: (confirmed: boolean) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onCancel: () => void
}

export function EndShiftForm({
  startOdometerKm,
  value,
  onChange,
  busy,
  pickupInProgress,
  closePickupConfirmed,
  onClosePickupConfirmedChange,
  onSubmit,
  onCancel,
}: Props) {
  return (
    <form className="end-shift-form" onSubmit={onSubmit}>
      <label htmlFor="end-odometer">Closing odometer (km)</label>
      <input
        id="end-odometer"
        type="number"
        inputMode="decimal"
        min={startOdometerKm}
        step="0.1"
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Enter current odometer"
      />
      <span className="form-hint">
        Your starting reading is {startOdometerKm.toLocaleString()} km. The
        closing reading cannot be lower.
      </span>
      {pickupInProgress && (
        <label className="end-shift-pickup-confirmation">
          <input
            type="checkbox"
            checked={closePickupConfirmed}
            onChange={(event) =>
              onClosePickupConfirmedChange(event.target.checked)
            }
          />
          <span>
            I confirm: cancel and record the unfinished pickup (driver
            cancellation, ₹0 fee) before ending this shift.
          </span>
        </label>
      )}
      <div className="end-shift-actions">
        <button
          type="button"
          className="secondary-button"
          onClick={onCancel}
          disabled={busy}
        >
          Keep shift active
        </button>
        <button
          type="submit"
          disabled={
            busy || !value.trim() || (pickupInProgress && !closePickupConfirmed)
          }
        >
          {busy ? 'Saving shift end…' : 'Confirm end shift'}
        </button>
      </div>
    </form>
  )
}
