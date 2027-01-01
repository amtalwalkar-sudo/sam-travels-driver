import type { DriverStateRepository } from '../ports/DriverStateRepository'
import type {
  CorrectionSubmission,
  RecordCorrectionResult,
} from './DriverOperationsContracts'
import type {
  OperationalCorrection,
  CorrectionValidationError,
} from '../../domain/corrections/Correction'
import {
  applyCorrections,
  validateCorrection,
} from '../../domain/corrections/Correction'
import { createEntityId } from '../../domain/shared/EntityId'
import { createOperationId } from '../shared/OperationId'
import { DriverOperationsReadModel } from './DriverOperationsReadModel'

/** Internal cohesive use-case group. The public engine remains the sole application facade. */
export class DriverCorrectionUseCase {
  constructor(private readonly repository: DriverStateRepository) {}

  async recordCorrection(
    submission: CorrectionSubmission,
    recordedAt: string,
  ): Promise<RecordCorrectionResult> {
    const correction: OperationalCorrection = {
      ...submission,
      id: createEntityId(),
      recordedAt,
    }
    const validation = validateCorrection(correction)
    if (validation) return { ok: false, reason: validation }

    try {
      const [source, existingCorrections] = await Promise.all([
        new DriverOperationsReadModel(this.repository).getTimelineSource(),
        this.repository.getAllCorrections(),
      ])
      const latestForField = existingCorrections
        .filter(
          (item) =>
            item.targetType === correction.targetType &&
            item.targetId === correction.targetId &&
            item.field === correction.field,
        )
        .sort(
          (left, right) =>
            Date.parse(right.recordedAt) - Date.parse(left.recordedAt),
        )[0]
      if (
        latestForField &&
        Date.parse(correction.recordedAt) <=
          Date.parse(latestForField.recordedAt)
      ) {
        return { ok: false, reason: 'invalid-correction-time' }
      }
      applyCorrections(source, [...existingCorrections, correction])
      await this.repository.saveCorrection(correction, createOperationId())
      return { ok: true, correction, outcome: 'recorded' }
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      const knownErrors: CorrectionValidationError[] = [
        'correction-reason-required',
        'correction-reason-too-long',
        'correction-recorded-before-target',
        'invalid-correction-time',
        'invalid-correction-value',
        'correction-field-not-supported',
        'correction-target-not-found',
        'correction-stale-value',
      ]
      if (knownErrors.includes(reason as CorrectionValidationError)) {
        return { ok: false, reason: reason as CorrectionValidationError }
      }
      return { ok: false, reason: 'correction-persistence-failed' }
    }
  }
}
