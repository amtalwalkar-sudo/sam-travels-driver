export interface Envelope {
  format: 'sam-travels-encrypted'
  version: 1
  algorithm: 'A256GCM'
  keyId: string
  nonce: string
  ciphertext: string
}
const enc = new TextEncoder()
function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}
export function b64url(bytes: Uint8Array): string {
  let raw = ''
  for (const b of bytes) raw += String.fromCharCode(b)
  return btoa(raw)
    .replace(/=/g, '')
    .replace(/\\+/g, '-')
    .replace(/\//g, '_')
}
export function unb64url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('invalid_base64url')
  const raw = atob(
    value.replace(/-/g, '+').replace(/_/g, '/') +
      '='.repeat((4 - (value.length % 4)) % 4),
  )
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}
export function unb64(value: string): Uint8Array {
  if (
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      value,
    )
  )
    throw new Error('invalid_base64')
  const raw = atob(value)
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}
export function randomToken(size = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(size)))
}
export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(value))
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}
export function parseKeyring(serialized: string): Record<string, Uint8Array> {
  const value: unknown = JSON.parse(serialized)
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('invalid_keyring')
  const keys: Record<string, Uint8Array> = {}
  for (const [id, encoded] of Object.entries(value)) {
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(id) || typeof encoded !== 'string')
      throw new Error('invalid_keyring_entry')
    const key = unb64(encoded)
    if (key.byteLength !== 32) throw new Error('invalid_key_length')
    keys[id] = key
  }
  if (!Object.keys(keys).length) throw new Error('empty_keyring')
  return keys
}
export async function encryptBytes(
  plaintext: Uint8Array,
  key: Uint8Array,
  keyId: string,
  aad: string,
): Promise<Envelope> {
  if (key.byteLength !== 32 || !/^[A-Za-z0-9._-]{1,64}$/.test(keyId))
    throw new Error('invalid_encryption_key')
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const imported = await crypto.subtle.importKey(
    'raw',
    asArrayBuffer(key),
    'AES-GCM',
    false,
    ['encrypt'],
  )
  const cipher = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: asArrayBuffer(nonce),
      additionalData: asArrayBuffer(enc.encode(aad)),
      tagLength: 128,
    },
    imported,
    asArrayBuffer(plaintext),
  )
  return {
    format: 'sam-travels-encrypted',
    version: 1,
    algorithm: 'A256GCM',
    keyId,
    nonce: b64url(nonce),
    ciphertext: b64url(new Uint8Array(cipher)),
  }
}
export async function decryptBytes(
  envelope: Envelope,
  key: Uint8Array,
  aad: string,
): Promise<Uint8Array> {
  if (
    envelope.format !== 'sam-travels-encrypted' ||
    envelope.version !== 1 ||
    envelope.algorithm !== 'A256GCM' ||
    !/^[A-Za-z0-9._-]{1,64}$/.test(envelope.keyId)
  )
    throw new Error('unsupported_envelope')
  if (key.byteLength !== 32) throw new Error('invalid_encryption_key')
  const nonce = unb64url(envelope.nonce)
  const ciphertext = unb64url(envelope.ciphertext)
  if (nonce.byteLength !== 12 || ciphertext.byteLength < 16)
    throw new Error('malformed_envelope')
  const imported = await crypto.subtle.importKey(
    'raw',
    asArrayBuffer(key),
    'AES-GCM',
    false,
    ['decrypt'],
  )
  const clear = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: asArrayBuffer(nonce),
      additionalData: asArrayBuffer(enc.encode(aad)),
      tagLength: 128,
    },
    imported,
    asArrayBuffer(ciphertext),
  )
  return new Uint8Array(clear)
}
export async function encryptWithKeyring(
  plaintext: Uint8Array,
  keyring: Record<string, Uint8Array>,
  activeKeyId: string,
  aad: string,
): Promise<Envelope> {
  const key = keyring[activeKeyId]
  if (!key) throw new Error('active_key_missing')
  return encryptBytes(plaintext, key, activeKeyId, aad)
}
export async function decryptWithKeyring(
  envelope: Envelope,
  keyring: Record<string, Uint8Array>,
  aad: string,
): Promise<Uint8Array> {
  const key = keyring[envelope.keyId]
  if (!key) throw new Error('decryption_key_unavailable')
  return decryptBytes(envelope, key, aad)
}
export const tokenAad = (accountId: string) =>
  `sam-travels-driver|dropbox-refresh-token|v1|${accountId}`
export const backupAad = (ownerId: string, snapshotId: string, keyId: string) =>
  `sam-travels-driver|backup|v1|${ownerId}|${snapshotId}|${keyId}`
