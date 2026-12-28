import { useState } from 'react'
import type { FormEvent } from 'react'

interface Props {
  startOdometerKm: number
  value: string
  onChange: (value: string) => void
  busy: boolean
  unfinishedPickup?: boolean
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onCancel: () => void
}

export function EndShiftForm({
  startOdometerKm,
  value,
  onChange,
  busy,
  unfinishedPickup = false,
  onSubmit,
  onCancel,
}: Props) {
  const [pickupCancellationConfirmed, setPickupCancellationConfirmed] =
    useState(false)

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
      {unfinishedPickup && (
        <label
          className="end-shift-pickup-confirmation"
          htmlFor="confirm-pickup-cancellation"
        >
          <input
            id="confirm-pickup-cancellation"
            type="checkbox"
            required
            checked={pickupCancellationConfirmed}
            onChange={(event) =>
              setPickupCancellationConfirmed(event.target.checked)
            }
            disabled={busy}
          />
          I confirm the unfinished pickup will be recorded as a zero-fee driver
          cancellation.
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
            busy ||
            !value.trim() ||
            (unfinishedPickup && !pickupCancellationConfirmed)
          }
        >
          {busy ? 'Saving shift end…' : 'Confirm end shift'}
        </button>
      </div>
    </form>
  )
}
