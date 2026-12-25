import { EndShiftForm } from './components/EndShiftForm'
import { FareEntryForm } from './components/FareEntryForm'
import { DriverStatePanel } from './components/DriverStatePanel'
import { CancellationEntryForm } from './components/CancellationEntryForm'
import { OverlayStatusPanel } from './components/OverlayStatusPanel'
import { ShiftSetupForm } from './components/ShiftSetupForm'
import { useDriveController } from './useDriveController'

export default function DriveScreen() {
  const drive = useDriveController()
  const { activeShift, previousShift } = drive
  const previousOdometer = previousShift?.endOdometerKm
  return (
    <section className="drive-screen">
      <section className="welcome-panel" aria-labelledby="welcome-title">
        <p className="eyebrow">DRIVER EDITION</p>
        <h2 id="welcome-title">
          {activeShift ? 'Your shift is active.' : 'Your shift starts here.'}
        </h2>
        {drive.loading && <p>Restoring saved shift…</p>}
        {!drive.loading && activeShift && (
          <>
            <div className="shift-summary">
              <strong>Active shift</strong>
              <span>
                Started {new Date(activeShift.startedAt).toLocaleString()}
              </span>
              <span>
                Starting odometer:{' '}
                {activeShift.startOdometerKm.toLocaleString()} km
              </span>
            </div>
            <DriverStatePanel
              shift={activeShift}
              timer={drive.stateTimer}
              tripBusy={drive.tripBusy}
              pendingFareEndedAt={drive.pendingFareTrip?.endedAt}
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
                onSubmit={drive.handleSubmitFare}
              />
            )}
            {activeShift.driverState === 'going-to-pickup' &&
              drive.showCancellationForm && (
                <CancellationEntryForm
                  cancellationType={drive.cancellationType}
                  setCancellationType={drive.setCancellationType}
                  feeAmount={drive.cancellationFee}
                  setFeeAmount={drive.setCancellationFee}
                  busy={drive.cancellationBusy}
                  onSubmit={drive.handleSubmitCancellation}
                  onCancel={drive.closeCancellationForm}
                />
              )}
            {activeShift.driverState === 'going-to-pickup' &&
              !drive.showCancellationForm && (
                <EndShiftForm
                  startOdometerKm={activeShift.startOdometerKm}
                  value={drive.endOdometer}
                  onChange={drive.setEndOdometer}
                  busy={drive.ending}
                  onSubmit={drive.handleEndShift}
                />
              )}
          </>
        )}
        {!drive.loading && !activeShift && (
          <ShiftSetupForm
            odometer={drive.odometer}
            setOdometer={drive.setOdometer}
            previousShiftExists={Boolean(previousShift)}
            hasPreviousOdometer={
              previousOdometer !== null && previousOdometer !== undefined
            }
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
          <p className="operation-message" role="status">
            {drive.message}
          </p>
        )}
        <div className="setup-note">
          <strong>Saved locally on this device</strong>
          <span>
            Starting and ending shifts, recording trip transitions and
            cancellations works without internet. Your active state is restored
            when you reopen the app.
          </span>
        </div>
      </section>
    </section>
  )
}
