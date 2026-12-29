import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { CancellationType } from '../../domain/trip/Cancellation'
import type { Shift } from '../../domain/shift/Shift'
import { driverOperations } from '../../app/driverOperations'
import { captureLocationSnapshot } from '../../infrastructure/platform/LocationSnapshot'
import { formatBusinessTimestamp } from '../../domain/shared/BusinessTime'
import { requestAddressEnrichment } from '../../app/addressEnrichment'
import {
  cancellationDraftKey,
  clearCancellationDraft,
  getCancellationDraftStorage,
  readCancellationDraft,
  writeCancellationDraft,
} from './cancellationDraft'
import { restoreOverlayAfterCommittedAction } from './restoreOverlayAfterCommittedAction'

interface Options {
  activeShift: Shift | null
  setActiveShift: (shift: Shift | null) => void
  setMessage: (message: string) => void
  restoreSwipeBarAfterFormSubmit: () => Promise<void>
}

export function useCancellationActions(options: Options) {
  const { activeShift, setActiveShift, setMessage } = options
  const key = cancellationDraftKey(activeShift)
  const [showCancellationForm, setShowCancellationForm] = useState(false)
  const [cancellationType, setCancellationType] = useState<
    CancellationType | ''
  >('')
  const [cancellationFee, setCancellationFee] = useState('')
  const [cancellationBusy, setCancellationBusy] = useState(false)
  const [loadedDraftKey, setLoadedDraftKey] = useState<
    string | null | undefined
  >(undefined)

  useEffect(() => {
    const draft = readCancellationDraft(getCancellationDraftStorage(), key)
    setCancellationType(draft.cancellationType)
    setCancellationFee(draft.feeAmount)
    setShowCancellationForm(Boolean(draft.cancellationType || draft.feeAmount))
    setLoadedDraftKey(key)
  }, [key])

  useEffect(() => {
    if (loadedDraftKey !== key || !key) return
    const saved = writeCancellationDraft(getCancellationDraftStorage(), key, {
      cancellationType,
      feeAmount: cancellationFee,
    })
    if (!saved) {
      setMessage(
        'Cancellation draft could not be saved on this device. Keep the form open until it is submitted.',
      )
    }
  }, [cancellationType, cancellationFee, loadedDraftKey, key, setMessage])

  function openCancellationForm() {
    if (
      activeShift?.driverState === 'going-to-pickup' ||
      activeShift?.driverState === 'at-pickup'
    ) {
      setShowCancellationForm(true)
    }
  }

  function closeCancellationForm() {
    if (!cancellationBusy) setShowCancellationForm(false)
  }

  async function submitCancellation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!cancellationType || !cancellationFee.trim()) return
    setMessage('')
    setCancellationBusy(true)
    try {
      const location = await captureLocationSnapshot()
      const eventAt = formatBusinessTimestamp()
      const recordedAt = formatBusinessTimestamp()
      const result = await driverOperations.submitCancellation(
        { cancellationType, feeAmount: Number(cancellationFee) },
        eventAt,
        recordedAt,
        location,
      )
      if (!result.ok) {
        setMessage(
          result.reason === 'not-at-pickup'
            ? 'Cancellation is only available before the passenger ride starts.'
            : result.reason === 'shift-not-active'
              ? 'There is no active shift.'
              : 'Please check the cancellation type, fee and event time.',
        )
        return
      }
      if (location) requestAddressEnrichment()
      clearCancellationDraft(getCancellationDraftStorage(), key)
      setActiveShift(result.shift)
      setShowCancellationForm(false)
      setCancellationType('')
      setCancellationFee('')
      await restoreOverlayAfterCommittedAction(
        options.restoreSwipeBarAfterFormSubmit,
      )
      setMessage(
        'Cancellation saved on this device. Ready for the next pickup.',
      )
    } catch {
      setMessage(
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
