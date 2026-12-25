export type PersistenceFailureCode =
  | 'unavailable'
  | 'quota-exceeded'
  | 'transaction-failed'
  | 'schema-incompatible'
  | 'corrupt-data'
  | 'unknown'

/** A safe, user-displayable failure. Never convert a failed write into success. */
export interface PersistenceFailure {
  readonly code: PersistenceFailureCode
  readonly message: string
  readonly retryable: boolean
}
