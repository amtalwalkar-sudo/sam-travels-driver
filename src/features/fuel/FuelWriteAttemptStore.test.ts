import { describe, expect, it, vi } from 'vitest'
import { entityIdFrom } from '../../domain/shared/EntityId'
import { operationIdFrom } from '../../application/shared/OperationId'
import {
  clearPendingFuelWrite,
  loadPendingFuelWrite,
  savePendingFuelWrite,
  type PendingFuelWrite,
} from './FuelWriteAttemptStore'

function memoryStorage() {
  let value: string | null = null
  return {
    getItem: vi.fn(() => value),
    setItem: vi.fn((_key: string, next: string) => {
      value = next
    }),
    removeItem: vi.fn(() => {
      value = null
    }),
  }
}

function attempt(): PendingFuelWrite {
  return {
    submission: {
      amountPaid: 390,
      pricePerKg: 78,
      odometerKm: 12010,
      partialTankFill: false,
      location: {
        latitude: 19.076,
        longitude: 72.8777,
        accuracyMeters: 8,
        capturedAt: '2026-12-28T10:00:00.000+05:30',
      },
    },
    eventAt: '2026-12-28T10:00:00.000+05:30',
    recordedAt: '2026-12-28T10:00:02.000+05:30',
    identity: {
      entryId: entityIdFrom('fuel-entry-retry'),
      operationId: operationIdFrom('fuel-operation-retry'),
    },
  }
}

describe('FuelWriteAttemptStore', () => {
  it('restores the exact write payload and operation identity after reload', () => {
    const storage = memoryStorage()
    const pending = attempt()

    savePendingFuelWrite(pending, storage)

    expect(loadPendingFuelWrite(storage)).toEqual({
      status: 'pending',
      attempt: pending,
    })
  })

  it('clears the pending write only after it has been confirmed', () => {
    const storage = memoryStorage()
    savePendingFuelWrite(attempt(), storage)

    clearPendingFuelWrite(storage)

    expect(loadPendingFuelWrite(storage)).toEqual({ status: 'none' })
    expect(storage.removeItem).toHaveBeenCalledOnce()
  })

  it('ignores malformed pending data rather than trusting an invalid command', () => {
    const storage = memoryStorage()
    storage.setItem('sam-travels-driver:pending-fuel-write:v1', '{not-json')

    expect(loadPendingFuelWrite(storage)).toEqual({ status: 'invalid' })
  })
})
