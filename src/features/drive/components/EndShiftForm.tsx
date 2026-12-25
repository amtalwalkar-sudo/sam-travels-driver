import type { FormEvent } from 'react'
interface Props {
  startOdometerKm: number
  value: string
  onChange: (value: string) => void
  busy: boolean
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}
export function EndShiftForm({
  startOdometerKm,
  value,
  onChange,
  busy,
  onSubmit,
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
      <button type="submit" disabled={busy || !value.trim()}>
        {busy ? 'Saving shift end…' : 'End shift'}
      </button>
    </form>
  )
}
