export type OperationId = string & { readonly __brand: 'OperationId' }

export function createOperationId(): OperationId {
  return crypto.randomUUID() as OperationId
}

export function operationIdFrom(value: string): OperationId {
  if (!value.trim()) {
    throw new Error('Operation ID cannot be empty.')
  }

  return value as OperationId
}
