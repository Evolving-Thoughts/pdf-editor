// Encryption of everything the app keeps in this browser (T39.1, framework-free, ADR-004). AES-GCM from WebCrypto with a fresh
// random value per entry; the key is derived from a passkey (WebAuthn PRF) or a password and is never extractable, so it can
// neither be stored nor read out. Every entry is bound to its place (vault, store and key): a sealed value moved to another
// place does not open.

/** What lies in IndexedDB instead of the content. */
export interface Sealed { v: 1; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer }

const INFO = new TextEncoder().encode('pdf-editor vault v1')
/** OWASP 2023 for PBKDF2-HMAC-SHA512. Well under a second on a phone, once per unlock. */
export const PASSWORD_ROUNDS = 210_000

export const randomBytes = (length: number): Uint8Array<ArrayBuffer> => crypto.getRandomValues(new Uint8Array(length))

const AES: AesKeyGenParams = { name: 'AES-GCM', length: 256 }
const USES: KeyUsage[] = ['encrypt', 'decrypt']

/** The key from a passkey: the PRF output is already secret and uniform, HKDF turns it into an AES key. */
export async function keyFromSecret(secret: BufferSource, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-512', salt, info: INFO }, base, AES, false, USES)
}

/** The key from a password (fallback where a passkey cannot give one). */
export async function keyFromPassword(password: string, salt: Uint8Array<ArrayBuffer>, rounds = PASSWORD_ROUNDS): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-512', salt, iterations: rounds }, base, AES, false, USES)
}

const placeBytes = (place: string) => new TextEncoder().encode(place)

export async function seal(key: CryptoKey, place: string, plain: BufferSource): Promise<Sealed> {
  const iv = randomBytes(12)
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: placeBytes(place) }, key, plain)
  return { v: 1, iv, data }
}

/** Throws when the key is wrong, the entry was changed or it belongs to another place. */
export async function unseal(key: CryptoKey, place: string, sealed: Sealed): Promise<ArrayBuffer> {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv, additionalData: placeBytes(place) }, key, sealed.data)
}

export const sealText = (key: CryptoKey, place: string, text: string) => seal(key, place, new TextEncoder().encode(text))
export const unsealText = async (key: CryptoKey, place: string, sealed: Sealed) => new TextDecoder().decode(await unseal(key, place, sealed))
export const sealJson = (key: CryptoKey, place: string, value: unknown) => sealText(key, place, JSON.stringify(value))
export const unsealJson = async <T>(key: CryptoKey, place: string, sealed: Sealed): Promise<T> => JSON.parse(await unsealText(key, place, sealed)) as T

export const isSealed = (value: unknown): value is Sealed =>
  typeof value === 'object' && value !== null && (value as Sealed).v === 1 && (value as Sealed).iv instanceof Uint8Array && (value as Sealed).data instanceof ArrayBuffer
