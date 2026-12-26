import type { Shift } from '../../../domain/shift/Shift'
import { GoingToPickupScreen } from '../screens/GoingToPickupScreen'
import { IdleScreen } from '../screens/IdleScreen'
import { PassengerTripScreen } from '../screens/PassengerTripScreen'

interface Props {
  shift: Shift
  timer: string
  tripBusy: boolean
  onStartPickupLeg: () => void
  onStartTrip: () => void
  onEndTrip: () => void
  onRequestCancellation: () => void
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
    case 'at-pickup':
      return (
        <GoingToPickupScreen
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
