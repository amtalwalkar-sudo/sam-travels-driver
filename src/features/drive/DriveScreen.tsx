import { useEffect, useState } from 'react'
import { EndShiftForm } from './components/EndShiftForm'
import { FareEntryForm } from './components/FareEntryForm'
import { DriverStatePanel } from './components/DriverStatePanel'
import { CancellationEntryForm } from './components/CancellationEntryForm'
import { ShiftSetupForm } from './components/ShiftSetupForm'
import { useDriveController } from './useDriveController'
import './drive.css'

function formatShiftStart(value: string): string {
  return new Date(value).toLocaleString([], {
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export default function DriveScreen({ active = true }: { active?: boolean }) {
  // Keep the controller mounted so the shift, overlay and shared-SQLite
  // reconciliation remain operational while this surface is hidden.
  const drive = useDriveController({ screenActive: active })
  const { activeShift, previousShift } = drive
  const previousOdometer = previousShift?.endOdometerKm
  const [showEndShiftForm, setShowEndShiftForm] = useState(false)
  const [showFareForm, setShowFareForm] = useState(true)

  useEffect(() => {
    setShowEndShiftForm(false)
    setShowFareForm(true)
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
            <p className="shift-context" aria-label="Active shift reference">
              Started {formatShiftStart(activeShift.startedAt)}
              <span aria-hidden="true"> · </span>
              Start odometer {activeShift.startOdometerKm.toLocaleString()} km
            </p>

            <DriverStatePanel
              shift={activeShift}
              timer={drive.stateTimer}
              tripBusy={drive.tripBusy}
              onStartPickupLeg={() => void drive.handleStartPickupLeg()}
              onArriveAtPickup={() => void drive.handleArriveAtPickup()}
              onStartTrip={() => void drive.handleStartTrip()}
              onEndTrip={() => void drive.handleEndTrip()}
              onRequestCancellation={drive.openCancellationForm}
              onOpenFareForm={() => setShowFareForm(true)}
            />

            {activeShift.driverState === 'fare-pending' && showFareForm && (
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
                onClose={() => setShowFareForm(false)}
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
                  arrivedAt={
                    activeShift.driverState === 'at-pickup'
                      ? activeShift.stateEnteredAt
                      : undefined
                  }
                />
              )}

            {(activeShift.driverState === 'idle' ||
              activeShift.driverState === 'going-to-pickup' ||
              activeShift.driverState === 'at-pickup') && (
              <div className="driver-utility-disclosure shift-options">
                <p className="eyebrow">SHIFT CONTROLS</p>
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
                    unfinishedPickup={
                      activeShift.driverState === 'going-to-pickup' ||
                      activeShift.driverState === 'at-pickup'
                    }
                    value={drive.endOdometer}
                    onChange={drive.setEndOdometer}
                    busy={drive.ending}
                    onSubmit={drive.handleEndShift}
                    onCancel={() => setShowEndShiftForm(false)}
                  />
                )}
              </div>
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

        {drive.message && (
          <p className="operation-message" role="status" aria-live="polite">
            {drive.message}
          </p>
        )}
      </section>
    </section>
  )
}
