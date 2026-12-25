export type EntityId = string & { readonly __brand: 'EntityId' }

export function createEntityId(): EntityId {
  return crypto.randomUUID() as EntityId
}

export function entityIdFrom(value: string): EntityId {
  if (!value.trim()) {
    throw new Error('Entity ID cannot be empty.')
  }

  return value as EntityId
}
