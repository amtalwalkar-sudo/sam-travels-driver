import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { CancellationType } from '../../domain/trip/Cancellation'
import type { Shift } from '../../domain/shift/Shift'
import { driverOperations } from '../../app/driverOperations'
import { nativeOverlay } from '../../infrastructure/platform/OverlayControl'
import {
  cancellationDraftKey,
  clearCancellationDraft,
  getCancellationDraftStorage,
  readCancellationDraft,
  writeCancellationDraft,
} from './cancellationDraft'

interface Options {
  activeShift: Shift | null
  setActiveShift: (shift: Shift | null) => void
  setMessage: (message: string) => void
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
  }, [
    cancellationType,
    cancellationFee,
    loadedDraftKey,
    key,
    setMessage,
  ])

  useEffect(() => {
    if (
      !activeShift ||
      activeShift.driverState !== 'going-to-pickup'
    ) {
      return
    }
    let mounted = true
    const consumeAction = async () => {
      try {
        const result = await nativeOverlay.consumePendingAction()
        if (mounted && result.action === 'cancel-pickup') {
          setShowCancellationForm(true)
        }
      } catch {
        // The native action bridge is optional outside a running Android app.
      }
    }
    void consumeAction()
    window.addEventListener('focus', consumeAction)
    document.addEventListener('visibilitychange', consumeAction)
    return () => {
      mounted = false
      window.removeEventListener('focus', consumeAction)
      document.removeEventListener('visibilitychange', consumeAction)
    }
  }, [activeShift])

  function openCancellationForm() {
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
      clearCancellationDraft(getCancellationDraftStorage(), key)
      setActiveShift(result.shift)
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
