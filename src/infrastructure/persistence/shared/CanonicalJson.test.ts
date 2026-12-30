import { describe, expect, it } from 'vitest'
import { canonicalJson } from './CanonicalJson'

describe('canonical JSON', () => {
  it('sorts object keys recursively while preserving array order and JSON values', () => {
    const value = {
      z: 78,
      nested: { y: null, a: 'ride' },
      list: [2, { b: true, a: 1 }],
    }
    expect(canonicalJson(value)).toBe(
      '{"list":[2,{"a":1,"b":true}],"nested":{"a":"ride","y":null},"z":78}',
    )
  })
})
