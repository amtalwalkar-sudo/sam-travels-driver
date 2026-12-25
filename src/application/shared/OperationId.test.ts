import { describe, expect, it } from 'vitest'
import { operationIdFrom } from './OperationId'

describe('operationIdFrom', () => {
  it('preserves a stable non-empty operation identifier', () => {
    expect(operationIdFrom('operation-123')).toBe('operation-123')
  })

  it('rejects an empty operation identifier', () => {
    expect(() => operationIdFrom('   ')).toThrow(
      'Operation ID cannot be empty.',
    )
  })
})
