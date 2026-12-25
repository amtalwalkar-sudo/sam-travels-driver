import { useState } from 'react'
import type { FormEvent } from 'react'
import type { CancellationType } from '../../domain/trip/Cancellation'
import type { Shift } from '../../domain/shift/Shift'
import { driverOperations } from '../../app/driverOperations'
interface Options {
  setActiveShift: (shift: Shift | null) => void
  setMessage: (message: string) => void
}
export function useCancellationActions(options: Options) {
  const [showCancellationForm, setShowCancellationForm] = useState(false)
  const [cancellationType, setCancellationType] = useState<
    CancellationType | ''
  >('')
  const [cancellationFee, setCancellationFee] = useState('')
  const [cancellationBusy, setCancellationBusy] = useState(false)
  function openCancellationForm() {
    setCancellationType('')
    setCancellationFee('')
    setShowCancellationForm(true)
  }
  function closeCancellationForm() {
    if (!cancellationBusy) setShowCancellationForm(false)
  }
  async function submitCancellation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!cancellationType || !cancellationFee.trim()) return
    options.setMessage('')
    setCancellationBusy(true)
    const eventAt = new Date().toISOString()
    const recordedAt = new Date().toISOString()
    try {
      const result = await driverOperations.submitCancellation(
        { cancellationType, feeAmount: Number(cancellationFee) },
        eventAt,
        recordedAt,
      )
      if (!result.ok) {
        options.setMessage(
          result.reason === 'not-going-to-pickup'
            ? 'Cancellation is only available before a passenger trip starts.'
            : result.reason === 'shift-not-active'
              ? 'There is no active shift.'
              : 'Please check the cancellation type, fee and event time.',
        )
        return
      }
      options.setActiveShift(result.shift)
      setShowCancellationForm(false)
      setCancellationType('')
      setCancellationFee('')
      options.setMessage(
        'Cancellation saved on this device. Ready for the next pickup.',
      )
    } catch {
      options.setMessage(
        'Cancellation could not be saved. Your current pickup state is unchanged.',
      )
    } finally {
      setCancellationBusy(false)
    }
  }
  return {
    showCancellationForm,
    cancellationType,
    setCancellationType,
    cancellationFee,
    setCancellationFee,
    cancellationBusy,
    openCancellationForm,
    closeCancellationForm,
    submitCancellation,
  }
}
