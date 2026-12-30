import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ActionButton } from '../../app/ui'
import type {
  CorrectionField,
  CorrectionTargetType,
} from '../../domain/corrections/Correction'

export interface CorrectionFieldOption {
  field: CorrectionField
  label: string
  currentValue: number
}

interface CorrectionEntryFormProps {
  targetType: CorrectionTargetType
  targetId: string
  fields: readonly CorrectionFieldOption[]
  saving: boolean
  error: string
  onSave: (input: {
    field: CorrectionField
    previousValue: number
    correctedValue: number
    reason: string
  }) => void
  onCancel: () => void
}

export default function CorrectionEntryForm({
  targetType,
  targetId,
  fields,
  saving,
  error,
  onSave,
  onCancel,
}: CorrectionEntryFormProps) {
  const [field, setField] = useState<CorrectionField>(
    fields[0]?.field ?? 'fareAmount',
  )
  const [correctedValue, setCorrectedValue] = useState(
    String(fields[0]?.currentValue ?? ''),
  )
  const [reason, setReason] = useState('')

  const selected = fields.find((option) => option.field === field) ?? fields[0]

  useEffect(() => {
    setCorrectedValue(String(selected?.currentValue ?? ''))
  }, [selected?.currentValue, field])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected) return
    const parsedValue = Number(correctedValue)
    if (!Number.isFinite(parsedValue) || !reason.trim()) return
    onSave({
      field: selected.field,
      previousValue: selected.currentValue,
      correctedValue: parsedValue,
      reason: reason.trim(),
    })
  }

  if (!selected) return null

  return (
    <form className="correction-form" onSubmit={submit}>
      <div className="correction-form-heading">
        <div>
          <p className="eyebrow">AUDITABLE CHANGE</p>
          <h3>Correct {targetType}</h3>
          <p className="correction-target-id">Record {targetId}</p>
        </div>
        <ActionButton
          variant="quiet"
          type="button"
          onClick={onCancel}
          disabled={saving}
        >
          Close
        </ActionButton>
      </div>

      <label>
        Field to correct
        <select
          value={field}
          onChange={(event) => setField(event.target.value as CorrectionField)}
          disabled={saving || fields.length === 1}
        >
          {fields.map((option) => (
            <option key={option.field} value={option.field}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <div className="correction-previous">
        Previous effective value
        <strong>{selected.currentValue}</strong>
      </div>

      <label>
        Correct value
        <input
          type="number"
          inputMode="decimal"
          min={targetType === 'fuel' && field !== 'odometerKm' ? '0.01' : '0'}
          step={field === 'odometerKm' ? '0.1' : '0.01'}
          value={correctedValue}
          onChange={(event) => setCorrectedValue(event.target.value)}
          required
          disabled={saving}
        />
      </label>

      <label>
        Reason for correction
        <textarea
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          rows={2}
          required
          maxLength={500}
          placeholder="Explain why this record needs correction"
          disabled={saving}
        />
      </label>

      {error && (
        <p className="correction-error" role="alert">
          {error}
        </p>
      )}

      <div className="correction-form-actions">
        <ActionButton
          variant="secondary"
          type="button"
          onClick={onCancel}
          disabled={saving}
        >
          Cancel
        </ActionButton>
        <ActionButton
          variant="primary"
          type="submit"
          className="correction-save"
          disabled={
            saving ||
            !reason.trim() ||
            !correctedValue.trim() ||
            Number(correctedValue) === selected.currentValue
          }
        >
          {saving ? 'Saving…' : 'Save correction'}
        </ActionButton>
      </div>
      <p className="correction-audit-note">
        The original record stays unchanged. This correction is saved with its
        reason and timestamp.
      </p>
    </form>
  )
}
