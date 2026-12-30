// The passkey of the vault (T39.1): WebAuthn with the PRF extension, which lets the passkey give a secret for a salt. No server:
// the challenge is random and never checked, because the passkey only unlocks this browser's own vault; what protects the data
// is that the secret comes out only after the fingerprint, face or device PIN. A synced passkey (Google, Apple, Microsoft
// account, password manager) survives a lost device.
import { KeyProblem, type PasskeyPort } from './vault'
import { randomBytes } from './sealing'

type PrfOutputs = { enabled?: boolean; results?: { first?: BufferSource } }

/** Whether this browser says it can give a key from a passkey. `undefined`: it does not say (then try). */
export async function prfSupport(): Promise<boolean | undefined> {
  if (typeof PublicKeyCredential === 'undefined' || !navigator.credentials) return false
  const capabilities = (PublicKeyCredential as unknown as { getClientCapabilities?: () => Promise<Record<string, boolean>> }).getClientCapabilities
  if (!capabilities) return undefined
  try {
    const known = await capabilities.call(PublicKeyCredential)
    return known['extension:prf']
  } catch {
    return undefined
  }
}

const toBuffer = (source: BufferSource): ArrayBuffer =>
  source instanceof ArrayBuffer ? source : new Uint8Array(source.buffer, source.byteOffset, source.byteLength).slice().buffer

function fail(error: unknown): never {
  if (error instanceof KeyProblem) throw error
  const name = error instanceof DOMException ? error.name : ''
  // NotAllowedError: closed, timed out or no matching passkey; the dialog said which.
  if (name === 'NotAllowedError' || name === 'AbortError') throw new KeyProblem('cancelled')
  if (name === 'NotSupportedError' || name === 'SecurityError') throw new KeyProblem('unsupported')
  // Anything else ended the passkey dialog, not the storage (screen locked, authenticator gone): Gemini 15.
  throw new KeyProblem('passkey')
}

/** A passkey that gives no key is of no use: the password manager may drop it (Signal API, where the browser has it). The
 *  passkey was made without an explicit RP ID, so its RP ID is this page's host. */
function forget(credentialId: Uint8Array<ArrayBuffer>) {
  const signal = (PublicKeyCredential as unknown as { signalUnknownCredential?: (options: { rpId: string; credentialId: string }) => Promise<void> }).signalUnknownCredential
  if (!signal) return
  const id = btoa(String.fromCharCode(...credentialId)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  void signal.call(PublicKeyCredential, { rpId: location.hostname, credentialId: id }).catch(() => undefined)
}

export function browserPasskey(appName: string): PasskeyPort {
  let asking: AbortController | null = null
  /** A passkey made for a setup whose second dialog (the one that gives the key) did not come through: the next try asks only
   *  that again, with a fresh tap, instead of making another passkey. */
  let made: Uint8Array<ArrayBuffer> | null = null
  const giveUp = () => { if (made) forget(made); made = null }
  /** A fresh signal per dialog; `cancel` stops the one asking. */
  const ask = () => { asking = new AbortController(); return asking.signal }
  const secret = async (credentialId: Uint8Array<ArrayBuffer>, prfSalt: Uint8Array<ArrayBuffer>) => {
    if (typeof PublicKeyCredential === 'undefined') throw new KeyProblem('unsupported')
    let credential: PublicKeyCredential | null
    try {
      credential = await navigator.credentials.get({ signal: ask(), publicKey: {
        challenge: randomBytes(32),
        allowCredentials: [{ type: 'public-key', id: credentialId }],
        userVerification: 'required',
        extensions: { prf: { eval: { first: prfSalt } } } as AuthenticationExtensionsClientInputs,
      } }) as PublicKeyCredential | null
    } catch (error) {
      fail(error)
    }
    const first = (credential?.getClientExtensionResults() as { prf?: PrfOutputs }).prf?.results?.first
    if (!first) throw new KeyProblem('noPrf')
    return toBuffer(first)
  }
  return {
    secret,
    cancel() { asking?.abort(); asking = null; giveUp() },
    async create(prfSalt) {
      if (typeof PublicKeyCredential === 'undefined' || !navigator.credentials) throw new KeyProblem('unsupported')
      if (made) {
        const credentialId = made
        try {
          const given = await secret(credentialId, prfSalt)
          made = null
          return { credentialId, secret: given }
        } catch (problem) {
          giveUp()
          throw problem
        }
      }
      let credential: PublicKeyCredential | null
      const signal = ask()
      try {
        credential = await navigator.credentials.create({ signal, publicKey: {
          challenge: randomBytes(32),
          rp: { name: appName },
          user: { id: randomBytes(16), name: appName, displayName: appName },
          pubKeyCredParams: [{ type: 'public-key', alg: -8 }, { type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
          authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
          extensions: { prf: { eval: { first: prfSalt } } } as AuthenticationExtensionsClientInputs,
        } }) as PublicKeyCredential | null
      } catch (error) {
        fail(error)
      }
      if (!credential) throw new KeyProblem('cancelled')
      const credentialId = new Uint8Array(credential.rawId)
      const prf = (credential.getClientExtensionResults() as { prf?: PrfOutputs }).prf
      if (prf?.results?.first) return { credentialId, secret: toBuffer(prf.results.first) }
      // Many authenticators give the secret only when signing in: ask once more right away. Failing in any way (no key, cancelled,
      // locked) leaves a passkey without a vault: the password manager may drop it (Gemini 15).
      try {
        // Cancelled (locked) while it was made: no second dialog comes up after it (Gemini 10).
        if (signal.aborted) throw new KeyProblem('cancelled')
        if (!prf?.enabled) throw new KeyProblem('noPrf')
        return { credentialId, secret: await secret(credentialId, prfSalt) }
      } catch (problem) {
        // Some browsers refuse the second dialog without a tap of its own: the passkey waits for one more try.
        if (problem instanceof KeyProblem && problem.reason === 'cancelled' && !signal.aborted) {
          made = credentialId
          throw new KeyProblem('confirm')
        }
        forget(credentialId)
        throw problem
      }
    },
  }
}
