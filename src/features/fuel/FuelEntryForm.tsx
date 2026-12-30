import type { FormEvent } from 'react'
import { ActionButton, DialogSurface, FieldLabel } from '../../app/ui'
import './fuel.css'
import { BUSINESS_TIME_ZONE } from '../../domain/shared/BusinessTime'

export interface FuelEntryFormProps {
  open: boolean
  amountPaid: string
  pricePerKg: string
  odometerKm: string
  partialTankFill: boolean
  latestOdometerKm: number | null
  activeShiftStartedAt: string | null
  activeShiftStartOdometerKm: number | null
  eventAtLocal: string
  busy: boolean
  locked: boolean
  recoveryBlocked?: boolean
  message: string
  quantity: number | null
  onOpenFuelForm: () => void
  onCloseFuelForm: () => void
  onSubmitFuel: (event: FormEvent<HTMLFormElement>) => void
  onAmountPaidChange: (value: string) => void
  onPricePerKgChange: (value: string) => void
  onOdometerKmChange: (value: string) => void
  onPartialTankFillChange: (value: boolean) => void
  onEventAtLocalChange: (value: string) => void
}

/** Presentational fuel form; all persistence, GPS and overlay effects stay in its orchestrator. */
export function FuelEntryForm({
  open,
  amountPaid,
  pricePerKg,
  odometerKm,
  partialTankFill,
  latestOdometerKm,
  activeShiftStartedAt,
  activeShiftStartOdometerKm,
  eventAtLocal,
  busy,
  locked,
  recoveryBlocked = false,
  message,
  quantity,
  onOpenFuelForm,
  onCloseFuelForm,
  onSubmitFuel,
  onAmountPaidChange,
  onPricePerKgChange,
  onOdometerKmChange,
  onPartialTankFillChange,
  onEventAtLocalChange,
}: FuelEntryFormProps) {
  return (
    <div className="fuel-screen">
      <ActionButton
        variant="secondary"
        className="fuel-shortcut-button"
        type="button"
        onClick={onOpenFuelForm}
        aria-haspopup="dialog"
      >
        Fuel
      </ActionButton>

      {open && (
        <div className="fuel-form-backdrop">
          <DialogSurface
            className="fuel-form-surface"
            labelledBy="fuel-entry-title"
          >
            <div className="fuel-form-heading">
              <div>
                <p className="eyebrow">LOCAL FUEL RECORD</p>
                <h2 id="fuel-entry-title">Add CNG refill</h2>
              </div>
              <ActionButton
                variant="quiet"
                className="fuel-close-button"
                type="button"
                onClick={onCloseFuelForm}
                disabled={busy || locked}
                aria-label="Close fuel entry"
              >
                ×
              </ActionButton>
            </div>

            {latestOdometerKm !== null && (
              <p className="fuel-reference">
                Previous fuel odometer:{' '}
                {latestOdometerKm.toLocaleString('en-IN')} km
              </p>
            )}
            {activeShiftStartedAt && (
              <p className="fuel-reference">
                Current shift started{' '}
                {new Date(activeShiftStartedAt).toLocaleTimeString([], {
                  timeZone: BUSINESS_TIME_ZONE,
                  hour: 'numeric',
                  minute: '2-digit',
                })}
                {activeShiftStartOdometerKm !== null &&
                  ` · Start odometer ${activeShiftStartOdometerKm.toLocaleString('en-IN')} km`}
              </p>
            )}

            <form className="fuel-entry-form" onSubmit={onSubmitFuel}>
              <FieldLabel htmlFor="fuel-odometer">
                Current odometer (km)
              </FieldLabel>
              <input
                id="fuel-odometer"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                required
                value={odometerKm}
                onChange={(event) => onOdometerKmChange(event.target.value)}
                placeholder="Enter actual dashboard reading"
                disabled={busy || locked}
              />

              <FieldLabel htmlFor="fuel-price">Price per kg (₹)</FieldLabel>
              <input
                id="fuel-price"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                required
                value={pricePerKg}
                onChange={(event) => onPricePerKgChange(event.target.value)}
                placeholder="e.g. 78.50"
                disabled={busy || locked}
              />

              <FieldLabel htmlFor="fuel-amount">Refill amount (₹)</FieldLabel>
              <input
                id="fuel-amount"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                required
                value={amountPaid}
                onChange={(event) => onAmountPaidChange(event.target.value)}
                placeholder="Enter amount paid"
                disabled={busy || locked}
              />

              <FieldLabel htmlFor="fuel-quantity">
                Calculated quantity (kg)
              </FieldLabel>
              <input
                id="fuel-quantity"
                type="text"
                inputMode="none"
                readOnly
                value={quantity === null ? '' : quantity.toFixed(3)}
                placeholder="Calculated automatically"
              />

              <FieldLabel htmlFor="fuel-event-at">Refuelled at</FieldLabel>
              <input
                id="fuel-event-at"
                type="datetime-local"
                required
                value={eventAtLocal}
                onChange={(event) => onEventAtLocalChange(event.target.value)}
                disabled={busy || locked}
              />

              <FieldLabel
                className="fuel-partial-toggle"
                htmlFor="fuel-partial-fill"
              >
                <input
                  id="fuel-partial-fill"
                  type="checkbox"
                  checked={partialTankFill}
                  disabled={busy || locked}
                  onChange={(event) =>
                    onPartialTankFillChange(event.target.checked)
                  }
                />
                <span>
                  <strong>Partial tank fill</strong>
                  <small>
                    Do not treat this refill as a full-tank mileage boundary.
                  </small>
                </span>
              </FieldLabel>

              {locked && !recoveryBlocked && (
                <p className="fuel-form-message" role="status">
                  Save outcome is uncertain. Keep these values unchanged and
                  retry the same save.
                </p>
              )}
              {recoveryBlocked && (
                <p className="fuel-form-message" role="alert">
                  The previous fuel save cannot be recovered safely. New fuel
                  writes are blocked to prevent a duplicate. Keep app data
                  intact and contact support.
                </p>
              )}
              {message && (
                <p className="fuel-form-message" role="status">
                  {message}
                </p>
              )}

              <div className="fuel-form-actions">
                <ActionButton
                  variant="primary"
                  className="fuel-save-button"
                  type="submit"
                  disabled={
                    busy ||
                    recoveryBlocked ||
                    (!locked &&
                      (!amountPaid.trim() ||
                        !pricePerKg.trim() ||
                        !odometerKm.trim()))
                  }
                >
                  {busy
                    ? 'Saving fuel…'
                    : recoveryBlocked
                      ? 'Fuel recovery blocked'
                      : locked
                        ? 'Retry same fuel save'
                        : 'Save fuel entry'}
                </ActionButton>
                <ActionButton
                  variant="secondary"
                  className="fuel-cancel-button"
                  type="button"
                  onClick={onCloseFuelForm}
                  disabled={busy || locked}
                >
                  Cancel
                </ActionButton>
              </div>
            </form>
          </DialogSurface>
        </div>
      )}
    </div>
  )
}
