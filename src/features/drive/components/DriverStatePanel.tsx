import type { Shift } from '../../../domain/shift/Shift'
import { GoingToPickupScreen } from '../screens/GoingToPickupScreen'
import { AtPickupScreen } from '../screens/AtPickupScreen'
import { PassengerTripScreen } from '../screens/PassengerTripScreen'

interface Props {
  shift: Shift
  timer: string
  tripBusy: boolean
  onArriveAtPickup: () => void
  onStartTrip: () => void
  onEndTrip: () => void
  onRequestCancellation: () => void
}

/** Routes the authoritative domain state to its own dedicated task screen. */
export function DriverStatePanel(props: Props) {
  switch (props.shift.driverState) {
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
      return null
  }
}
