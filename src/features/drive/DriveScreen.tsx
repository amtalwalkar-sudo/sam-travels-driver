import { useEffect, useState } from 'react'
import { EndShiftForm } from './components/EndShiftForm'
import { FareEntryForm } from './components/FareEntryForm'
import { DriverStatePanel } from './components/DriverStatePanel'
import { CancellationEntryForm } from './components/CancellationEntryForm'
import { OverlayStatusPanel } from './components/OverlayStatusPanel'
import { ShiftSetupForm } from './components/ShiftSetupForm'
import { useDriveController } from './useDriveController'

function formatShiftStart(value: string): string {
  return new Date(value).toLocaleString([], {
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export default function DriveScreen() {
  const drive = useDriveController()
  const { activeShift, previousShift } = drive
  const previousOdometer = previousShift?.endOdometerKm
  const [showEndShiftForm, setShowEndShiftForm] = useState(false)

  useEffect(() => {
    setShowEndShiftForm(false)
  }, [activeShift?.id, activeShift?.driverState])

  useEffect(() => {
    const transientSuccessMessages = [
      'Cancellation saved on this device. Ready for the next pickup.',
      'Shift saved on this device.',
      'Shift ended and saved on this device.',
    ]
    if (!transientSuccessMessages.includes(drive.message)) return
    const timeout = window.setTimeout(() => drive.setMessage(''), 3500)
    return () => window.clearTimeout(timeout)
  }, [drive.message, drive.setMessage])

  return (
    <section className="drive-screen" aria-label="Driver workspace">
      <section className="welcome-panel" aria-labelledby="drive-title">
        <div className="drive-heading">
          <p className="eyebrow">DRIVER EDITION</p>
          <h2 id="drive-title">
            {activeShift ? 'Shift in progress' : 'Ready when you are'}
          </h2>
        </div>

        {drive.loading && (
          <p className="workspace-loading" role="status">
            Restoring your saved shift…
          </p>
        )}

        {!drive.loading && activeShift && (
          <>
            <section
              className="shift-summary"
              aria-label="Active shift details"
            >
              <div>
                <span className="summary-label">STARTED</span>
                <strong>{formatShiftStart(activeShift.startedAt)}</strong>
              </div>
              <div>
                <span className="summary-label">START ODOMETER</span>
                <strong>
                  {activeShift.startOdometerKm.toLocaleString()} km
                </strong>
              </div>
            </section>

            <DriverStatePanel
              shift={activeShift}
              timer={drive.stateTimer}
              tripBusy={drive.tripBusy}
              onArriveAtPickup={() => void drive.handleArriveAtPickup()}
              onStartTrip={() => void drive.handleStartTrip()}
              onEndTrip={() => void drive.handleEndTrip()}
              onRequestCancellation={drive.openCancellationForm}
            />

            {activeShift.driverState === 'fare-pending' && (
              <FareEntryForm
                fareAmount={drive.fareAmount}
                setFareAmount={drive.setFareAmount}
                tollAmount={drive.tollAmount}
                setTollAmount={drive.setTollAmount}
                parkingAmount={drive.parkingAmount}
                setParkingAmount={drive.setParkingAmount}
                busy={drive.fareBusy}
                tripEndedAt={drive.pendingFareTrip?.endedAt}
                onSubmit={drive.handleSubmitFare}
              />
            )}

            {activeShift.driverState === 'at-pickup' &&
              drive.showCancellationForm && (
                <CancellationEntryForm
                  cancellationType={drive.cancellationType}
                  setCancellationType={drive.setCancellationType}
                  feeAmount={drive.cancellationFee}
                  setFeeAmount={drive.setCancellationFee}
                  busy={drive.cancellationBusy}
                  onSubmit={drive.handleSubmitCancellation}
                  onCancel={drive.closeCancellationForm}
                  arrivedAt={activeShift.stateEnteredAt}
                />
              )}

            {activeShift.driverState === 'going-to-pickup' && (
              <section className="end-shift-entry">
                {!showEndShiftForm ? (
                  <button
                    className="end-shift-trigger"
                    type="button"
                    onClick={() => setShowEndShiftForm(true)}
                  >
                    End shift
                  </button>
                ) : (
                  <EndShiftForm
                    startOdometerKm={activeShift.startOdometerKm}
                    value={drive.endOdometer}
                    onChange={drive.setEndOdometer}
                    busy={drive.ending}
                    onSubmit={drive.handleEndShift}
                    onCancel={() => setShowEndShiftForm(false)}
                  />
                )}
              </section>
            )}
          </>
        )}

        {!drive.loading && !activeShift && (
          <ShiftSetupForm
            odometer={drive.odometer}
            setOdometer={drive.handleStartOdometerChange}
            previousShiftExists={Boolean(previousShift)}
            hasPreviousOdometer={
              previousOdometer !== null && previousOdometer !== undefined
            }
            previousOdometerKm={previousOdometer}
            needsPreviousConfirmation={drive.needsPreviousConfirmation}
            odometerConfirmed={drive.odometerConfirmed}
            setOdometerConfirmed={drive.setOdometerConfirmed}
            saving={drive.saving}
            onSubmit={drive.handleStartShift}
          />
        )}

        {drive.overlaySupported && activeShift && (
          <OverlayStatusPanel
            running={drive.overlayRunning}
            permission={drive.overlayPermission}
            busy={drive.overlayBusy}
            onEnable={() => void drive.handleOverlayControl()}
          />
        )}

        {drive.message && (
          <p className="operation-message" role="status" aria-live="polite">
            {drive.message}
          </p>
        )}

        <div className="local-status">
          <strong>Saved on this device</strong>
          <span>Core driver actions remain available offline.</span>
        </div>
      </section>
    </section>
  )
}
