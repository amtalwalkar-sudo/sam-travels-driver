import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { CancellationType } from '../domain/trip/Cancellation'
import { FareEntryForm } from '../features/drive/components/FareEntryForm'
import { CancellationEntryForm } from '../features/drive/components/CancellationEntryForm'

interface NativeDriverFormBridge {
  getInitialState: () => string
  persistDraft: (value: string) => void
  submit: (value: string) => void
  close: () => void
}

declare global {
  interface Window {
    NativeDriverForm?: NativeDriverFormBridge
    __driverFormResult?: (result: { ok: boolean; reason?: string }) => void
  }
}

interface DraftValues {
  fareAmount: string
  tollAmount: string
  parkingAmount: string
  cancellationType: CancellationType | ''
  feeAmount: string
}

interface InitialState {
  formType: 'fare' | 'cancellation'
  fareAmount?: string
  tollAmount?: string
  parkingAmount?: string
  cancellationType?: CancellationType | ''
  feeAmount?: string
  tripEndedAt?: string
  arrivedAt?: string
}

function readInitialState(): InitialState {
  try {
    const value = window.NativeDriverForm?.getInitialState()
    if (value) return JSON.parse(value) as InitialState
  } catch {
    // The static fallback below keeps the form renderable for diagnostics.
  }
  return {
    formType:
      new URLSearchParams(window.location.search).get('overlayForm') ===
      'cancellation'
        ? 'cancellation'
        : 'fare',
  }
}

export function OverlayFormApp() {
  const [initial] = useState(readInitialState)
  const [fareAmount, setFareAmount] = useState(initial.fareAmount ?? '')
  const [tollAmount, setTollAmount] = useState(initial.tollAmount ?? '')
  const [parkingAmount, setParkingAmount] = useState(
    initial.parkingAmount ?? '',
  )
  const [cancellationType, setCancellationType] = useState<
    CancellationType | ''
  >(initial.cancellationType ?? '')
  const [feeAmount, setFeeAmount] = useState(initial.feeAmount ?? '')
  const draftRef = useRef<DraftValues>({
    fareAmount: initial.fareAmount ?? '',
    tollAmount: initial.tollAmount ?? '',
    parkingAmount: initial.parkingAmount ?? '',
    cancellationType: initial.cancellationType ?? '',
    feeAmount: initial.feeAmount ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    document.body.classList.add('native-overlay-form')
    window.__driverFormResult = (result) => {
      setBusy(false)
      if (!result.ok) {
        setError('Could not save. Your entries are still here; please retry.')
      }
    }
    return () => {
      document.body.classList.remove('native-overlay-form')
      delete window.__driverFormResult
    }
  }, [])

  function persist(next: DraftValues) {
    window.NativeDriverForm?.persistDraft(JSON.stringify(next))
  }

  function persistPatch(patch: Partial<DraftValues>) {
    draftRef.current = { ...draftRef.current, ...patch }
    persist(draftRef.current)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    const payload =
      initial.formType === 'fare'
        ? {
            fareAmount: draftRef.current.fareAmount,
            tollAmount: draftRef.current.tollAmount,
            parkingAmount: draftRef.current.parkingAmount,
          }
        : {
            cancellationType: draftRef.current.cancellationType,
            feeAmount: draftRef.current.feeAmount,
          }
    if (!window.NativeDriverForm) {
      setBusy(false)
      setError('The native form connection is unavailable.')
      return
    }
    window.NativeDriverForm.submit(JSON.stringify(payload))
  }

  if (initial.formType === 'cancellation') {
    return (
      <div className="overlay-form-root">
        <CancellationEntryForm
          cancellationType={cancellationType}
          setCancellationType={(value) => {
            setCancellationType(value)
            persistPatch({ cancellationType: value })
          }}
          feeAmount={feeAmount}
          setFeeAmount={(value) => {
            setFeeAmount(value)
            persistPatch({ feeAmount: value })
          }}
          busy={busy}
          onSubmit={submit}
          onCancel={() => window.NativeDriverForm?.close()}
          arrivedAt={initial.arrivedAt}
          error={error}
        />
      </div>
    )
  }

  return (
    <div className="overlay-form-root">
      <FareEntryForm
        fareAmount={fareAmount}
        setFareAmount={(value) => {
          setFareAmount(value)
          persistPatch({ fareAmount: value })
        }}
        tollAmount={tollAmount}
        setTollAmount={(value) => {
          setTollAmount(value)
          persistPatch({ tollAmount: value })
        }}
        parkingAmount={parkingAmount}
        setParkingAmount={(value) => {
          setParkingAmount(value)
          persistPatch({ parkingAmount: value })
        }}
        busy={busy}
        tripEndedAt={initial.tripEndedAt}
        onSubmit={submit}
        onClose={() => window.NativeDriverForm?.close()}
      />
      {error && (
        <p className="operation-message" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
