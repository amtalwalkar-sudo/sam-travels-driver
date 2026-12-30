import type { Shift } from '../../../domain/shift/Shift'
import { ActionButton, Panel } from '../../../app/ui'
import { GoingToPickupScreen } from '../screens/GoingToPickupScreen'
import { AtPickupScreen } from '../screens/AtPickupScreen'
import { IdleScreen } from '../screens/IdleScreen'
import { PassengerTripScreen } from '../screens/PassengerTripScreen'

interface Props {
  shift: Shift
  timer: string
  tripBusy: boolean
  onStartPickupLeg: () => void
  onArriveAtPickup: () => void
  onStartTrip: () => void
  onEndTrip: () => void
  onRequestCancellation: () => void
  onOpenFareForm?: () => void
}

/** One visible task and one primary swipe action for the current driver state. */
export function DriverStatePanel(props: Props) {
  switch (props.shift.driverState) {
    case 'idle':
      return (
        <IdleScreen
          timer={props.timer}
          busy={props.tripBusy}
          onStartPickupLeg={props.onStartPickupLeg}
        />
      )
    case 'going-to-pickup':
      return (
        <GoingToPickupScreen
          timer={props.timer}
          busy={props.tripBusy}
          onArriveAtPickup={props.onArriveAtPickup}
        />
      )
    case 'at-pickup':
      return (
        <AtPickupScreen
          timer={props.timer}
          busy={props.tripBusy}
          onStartTrip={props.onStartTrip}
          onRequestCancellation={props.onRequestCancellation}
        />
      )
    case 'passenger-onboard':
      return (
        <PassengerTripScreen
          timer={props.timer}
          busy={props.tripBusy}
          onEndTrip={props.onEndTrip}
        />
      )
    case 'fare-pending':
      return props.onOpenFareForm ? (
        <Panel
          className="driver-state-panel fare-pending-panel"
          data-driver-state="fare-pending"
        >
          <p className="eyebrow">FARE ENTRY REQUIRED</p>
          <strong>Trip completed</strong>
          <span>Enter the fare to continue to the next pickup.</span>
          <ActionButton
            variant="primary"
            className="swipe-action"
            type="button"
            onClick={props.onOpenFareForm}
          >
            Enter fare
          </ActionButton>
        </Panel>
      ) : null
  }
}
