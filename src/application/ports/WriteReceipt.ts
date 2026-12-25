import type { OperationId } from '../shared/OperationId'

/** Returned only after the local database confirms a durable transaction commit. */
export interface WriteReceipt {
  readonly operationId: OperationId
  readonly committedAt: string
  readonly outcome: 'committed' | 'already-committed'
}
