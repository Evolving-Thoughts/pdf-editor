import { afterEach, expect, test, vi } from 'vitest'
import { browserPasskey } from '../../../src/core/vault/passkey'
import { KeyProblem } from '../../../src/core/vault/vault'

// Gemini 15: a passkey dialog that ends otherwise than „closed“ (screen locked, authenticator gone) was told as „this browser
// does not allow storing“, and a passkey whose second step was cancelled stayed in the password manager without a vault.
const salt = new Uint8Array(32)
type Options = { publicKey: object; signal?: AbortSignal }
function browser({ create, get }: { create?: (options: Options) => Promise<unknown>; get?: (options: Options) => Promise<unknown> }) {
  const signalUnknownCredential = vi.fn(async () => undefined)
  vi.stubGlobal('PublicKeyCredential', { signalUnknownCredential })
  vi.stubGlobal('navigator', { credentials: { create: create ?? (async () => null), get: get ?? (async () => null) } })
  vi.stubGlobal('location', { hostname: 'localhost' })
  return { signalUnknownCredential }
}
afterEach(() => { vi.unstubAllGlobals() })

const reason = (promise: Promise<unknown>) => promise.then(() => 'opened', (problem: unknown) => problem instanceof KeyProblem ? problem.reason : `other: ${String(problem)}`)

test('a passkey dialog that ends with another error is a passkey problem, not a storage problem', async () => {
  for (const name of ['OperationError', 'InvalidStateError', 'UnknownError', 'TimeoutError']) {
    browser({ get: async () => { throw new DOMException('no', name) } })
    expect(await reason(browserPasskey('PDF').secret(new Uint8Array(16), salt)), name).toBe('passkey')
  }
  browser({ get: async () => { throw new DOMException('closed', 'NotAllowedError') } })
  expect(await reason(browserPasskey('PDF').secret(new Uint8Array(16), salt))).toBe('cancelled')
})

const made = (prf: object) => ({ rawId: new Uint8Array([1, 2, 3]).buffer, getClientExtensionResults: () => ({ prf }) })

test('a new passkey whose second step fails in any way is given up, so no passkey without a vault stays behind', async () => {
  const { signalUnknownCredential } = browser({
    create: async () => made({ enabled: true }),
    get: async () => { throw new DOMException('closed', 'NotAllowedError') },
  })
  expect(await reason(browserPasskey('PDF').create(salt))).toBe('cancelled')
  expect(signalUnknownCredential).toHaveBeenCalledWith({ rpId: 'localhost', credentialId: 'AQID' })
})

test('cancelling stops the passkey dialog that is asking', async () => {
  let seen: AbortSignal | undefined
  browser({ get: options => new Promise((_, reject) => {
    seen = options.signal
    options.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
  }) })
  const passkey = browserPasskey('PDF')
  const asking = reason(passkey.secret(new Uint8Array(16), salt))
  passkey.cancel?.()
  expect(seen?.aborted).toBe(true)
  expect(await asking).toBe('cancelled')
})

test('cancelled while the new passkey is made: the second step asks nothing and the passkey is given up (Gemini 10)', async () => {
  const get = vi.fn(async () => made({ results: { first: new Uint8Array(32) } }))
  const shown: { passkey?: ReturnType<typeof browserPasskey> } = {}
  const { signalUnknownCredential } = browser({ create: async () => { shown.passkey?.cancel?.(); return made({ enabled: true }) }, get })
  shown.passkey = browserPasskey('PDF')
  expect(await reason(shown.passkey.create(salt))).toBe('cancelled')
  expect(get).not.toHaveBeenCalled()
  expect(signalUnknownCredential).toHaveBeenCalled()
})
