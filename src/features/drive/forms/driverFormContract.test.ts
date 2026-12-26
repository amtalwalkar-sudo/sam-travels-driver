import { describe, expect, it } from 'vitest'
import formContract from '../../../../contracts/driver-form-contract.json'

describe('shared driver form contract', () => {
  it('keeps fare controls in the same muscle-memory order', () => {
    expect(formContract.fare.fields.map((field) => field.id)).toEqual([
      'fare-amount',
      'toll-amount',
      'parking-amount',
    ])
    expect(formContract.fare.fields[0]?.required).toBe(true)
    expect(
      formContract.fare.fields.slice(1).every((field) => !field.required),
    ).toBe(true)
    expect(formContract.fare.fields.every((field) => field.min === 0)).toBe(
      true,
    )
    expect(
      formContract.fare.fields.every((field) => field.step === 0.01),
    ).toBe(true)
    expect(formContract.fare.submitLabel).toBe('Save Fare')
  })

  it(
    'keeps cancellation choices, fee, zero-fee shortcut and actions ordered',
    () => {
      expect(
        formContract.cancellation.types.map((type) => type.value),
      ).toEqual(['driver', 'passenger'])
      expect(formContract.cancellation.fee.id).toBe('cancellation-fee')
      expect(formContract.cancellation.fee.required).toBe(true)
      expect(formContract.cancellation.fee.min).toBe(0)
      expect(formContract.cancellation.zeroFeeLabel).toBe('No fee — ₹0')
      expect(formContract.cancellation.submitLabel).toBe('Save cancellation')
      expect(formContract.cancellation.keepPickupLabel).toBe(
        'Keep current pickup',
      )
    },
  )

  it('requires the amount-first interaction pattern in both renderers', () => {
    expect(formContract.interaction).toEqual({
      amountInputFirst: true,
      primaryAction: 'last',
      cancellationChoiceBeforeFee: true,
    })
  })
})
