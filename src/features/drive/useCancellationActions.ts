import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { CancellationType } from '../../domain/trip/Cancellation'
import type { Shift } from '../../domain/shift/Shift'
import { driverOperations } from '../../app/driverOperations'
import { nativeOverlay } from '../../infrastructure/platform/OverlayControl'

interface Options {
  activeShift: Shift | null
  setActiveShift: (shift: Shift | null) => void
  setMessage: (message: string) => void
}

interface CancellationDraft {
  cancellationType: CancellationType | ''
  feeAmount: string
}

function draftKey(shift: Shift | null): string | null {
  if (!shift || shift.status !== 'active' || shift.driverState !== 'going-to-pickup') return null
  return `sam-travels:cancellation-draft:${shift.id}:${shift.stateEnteredAt}`
}

function readDraft(key: string | null): CancellationDraft {
  if (!key || typeof localStorage === 'undefined') return { cancellationType: '', feeAmount: '' }
  try {
    const value = localStorage.getItem(key)
    if (!value) return { cancellationType: '', feeAmount: '' }
    const parsed = JSON.parse(value) as Partial<CancellationDraft>
    return {
      cancellationType: parsed.cancellationType === 'driver' || parsed.cancellationType === 'passenger' ? parsed.cancellationType : '',
      feeAmount: typeof parsed.feeAmount === 'string' ? parsed.feeAmount : '',
    }
  } catch {
    return { cancellationType: '', feeAmount: '' }
  }
}

export function useCancellationActions(options: Options) {
  const key = draftKey(options.activeShift)
  const [showCancellationForm, setShowCancellationForm] = useState(false)
  const [cancellationType, setCancellationType] = useState<CancellationType | ''>('')
  const [cancellationFee, setCancellationFee] = useState('')
  const [cancellationBusy, setCancellationBusy] = useState(false)
  const [loadedDraftKey, setLoadedDraftKey] = useState<string | null | undefined>(undefined)

  useEffect(() => {
    const draft = readDraft(key)
    setCancellationType(draft.cancellationType)
    setCancellationFee(draft.feeAmount)
    setShowCancellationForm(Boolean(draft.cancellationType || draft.feeAmount))
    setLoadedDraftKey(key)
  }, [key])

  useEffect(() => {
    if (loadedDraftKey !== key || !key || typeof localStorage === 'undefined') return
    try {
      if (!cancellationType && !cancellationFee) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify({ cancellationType, feeAmount: cancellationFee }))
    } catch {
      options.setMessage('Cancellation draft could not be saved by this browser. Keep the form open until it is submitted.')
    }
  }, [cancellationType, cancellationFee, loadedDraftKey, key])

  useEffect(() => {
    if (!options.activeShift || options.activeShift.driverState !== 'going-to-pickup') return
    let mounted = true
    const consumeAction = async () => {
      try {
        const result = await nativeOverlay.consumePendingAction()
        if (mounted && result.action === 'cancel-pickup') setShowCancellationForm(true)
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
  }, [options.activeShift?.id, options.activeShift?.driverState])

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
      if (key && typeof localStorage !== 'undefined') {
        try { localStorage.removeItem(key) } catch { /* The saved cancellation remains authoritative. */ }
      }
      options.setActiveShift(result.shift)
      setShowCancellationForm(false)
      setCancellationType('')
      setCancellationFee('')
      options.setMessage('Cancellation saved on this device. Ready for the next pickup.')
    } catch {
      options.setMessage('Cancellation could not be saved. Your current pickup state is unchanged.')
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
