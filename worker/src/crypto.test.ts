import { describe, expect, it } from 'vitest'
import {
  backupAad,
  decryptBytes,
  decryptWithKeyring,
  encryptBytes,
  encryptWithKeyring,
  parseKeyring,
} from './crypto'
const keyA = new Uint8Array(32).fill(7)
const keyB = new Uint8Array(32).fill(8)
const ring = { old: keyA, current: keyB }
describe('Worker authenticated encryption', () => {
  it('round-trips AES-256-GCM and binds owner, snapshot, and key version as AAD', async () => {
    const aad = backupAad('owner-a', 'snapshot-1', 'current')
    const envelope = await encryptWithKeyring(
      new TextEncoder().encode('payload'),
      ring,
      'current',
      aad,
    )
    expect(envelope.keyId).toBe('current')
    expect(
      new TextDecoder().decode(await decryptWithKeyring(envelope, ring, aad)),
    ).toBe('payload')
    await expect(
      decryptWithKeyring(
        envelope,
        ring,
        backupAad('owner-b', 'snapshot-1', 'current'),
      ),
    ).rejects.toThrow()
  })
  it('decrypts old retained snapshots after active key rotation', async () => {
    const aad = backupAad('owner', 'snapshot-old', 'old')
    const oldEnvelope = await encryptBytes(
      new TextEncoder().encode('old-data'),
      keyA,
      'old',
      aad,
    )
    expect(
      new TextDecoder().decode(
        await decryptWithKeyring(oldEnvelope, ring, aad),
      ),
    ).toBe('old-data')
    await expect(
      decryptWithKeyring(oldEnvelope, { current: keyB }, aad),
    ).rejects.toThrow('decryption_key_unavailable')
  })
  it('uses unique 96-bit nonces and rejects tampering', async () => {
    const aad = backupAad('owner', 'snapshot', 'current')
    const one = await encryptBytes(new Uint8Array([1, 2]), keyA, 'current', aad)
    const two = await encryptBytes(new Uint8Array([1, 2]), keyA, 'current', aad)
    expect(one.nonce).toHaveLength(16)
    expect(one.nonce).not.toBe(two.nonce)
    const altered = { ...one, ciphertext: one.ciphertext.slice(0, -2) + 'AA' }
    await expect(decryptBytes(altered, keyA, aad)).rejects.toThrow()
  })
  it('rejects malformed keyrings, non-256-bit keys, and missing active versions', async () => {
    const encoded = btoa(String.fromCharCode(...keyA))
    expect(parseKeyring(JSON.stringify({ v1: encoded })).v1).toHaveLength(32)
    expect(() => parseKeyring('[]')).toThrow()
    expect(() => parseKeyring(JSON.stringify({ v1: btoa('short') }))).toThrow()
    await expect(
      encryptWithKeyring(new Uint8Array(), ring, 'missing', 'aad'),
    ).rejects.toThrow('active_key_missing')
  })
})
