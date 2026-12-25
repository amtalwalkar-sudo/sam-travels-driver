import { describe, expect, it } from 'vitest'
import {
  clearCancellationDraft,
  readCancellationDraft,
  writeCancellationDraft,
} from './cancellationDraft'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value)
    },
    removeItem: (key: string) => {
      values.delete(key)
    },
  }
}

describe('cancellation draft persistence', () => {
  it('round-trips partial form edits, including a zero fee', () => {
    const storage = memoryStorage()
    expect(
      writeCancellationDraft(storage, 'pickup-a', {
        cancellationType: 'passenger',
        feeAmount: '0',
      }),
    ).toBe(true)
    expect(readCancellationDraft(storage, 'pickup-a')).toEqual({
      cancellationType: 'passenger',
      feeAmount: '0',
    })
  })

  it('does not restore malformed or unsupported draft data', () => {
    const storage = memoryStorage()
    storage.setItem(
      'pickup-a',
      JSON.stringify({
        cancellationType: 'unknown',
        feeAmount: 10,
      }),
    )
    expect(readCancellationDraft(storage, 'pickup-a')).toEqual({
      cancellationType: '',
      feeAmount: '',
    })
  })

  it('clears a draft only when the caller confirms completion', () => {
    const storage = memoryStorage()
    writeCancellationDraft(storage, 'pickup-a', {
      cancellationType: 'driver',
      feeAmount: '25',
    })
    clearCancellationDraft(storage, 'pickup-a')
    expect(readCancellationDraft(storage, 'pickup-a')).toEqual({
      cancellationType: '',
      feeAmount: '',
    })
  })
})
