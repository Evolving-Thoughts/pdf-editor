import { expect, test } from 'vitest'
import * as fc from 'fast-check'
import { keyFromPassword, keyFromSecret, randomBytes, seal, sealJson, unseal, unsealJson } from '../../../src/core/vault/sealing'

const salt = randomBytes(16)

test('sealing and opening gives back exactly the same bytes and values (property)', async () => {
  const key = await keyFromSecret(randomBytes(32), salt)
  await fc.assert(fc.asyncProperty(fc.uint8Array({ maxLength: 4096 }), fc.string(), async (bytes, place) => {
    const sealed = await seal(key, place, bytes)
    expect(new Uint8Array(await unseal(key, place, sealed))).toEqual(bytes)
  }), { numRuns: 60 })
  await fc.assert(fc.asyncProperty(fc.jsonValue(), async value => {
    const back = await unsealJson(key, 'p', await sealJson(key, 'p', value))
    expect(back).toEqual(JSON.parse(JSON.stringify(value)))
  }), { numRuns: 60 })
})

test('the sealed value does not contain the plaintext, and two seals of the same text differ', async () => {
  const key = await keyFromSecret(randomBytes(32), salt)
  const text = 'Erika Mustermann, Heidestraße 17'
  const a = await sealJson(key, 'p', text), b = await sealJson(key, 'p', text)
  expect(new TextDecoder().decode(a.data)).not.toContain('Mustermann')
  expect(a.iv).not.toEqual(b.iv)
  expect(new Uint8Array(a.data)).not.toEqual(new Uint8Array(b.data))
})

test('a wrong key, a wrong password or another place opens nothing', async () => {
  const right = await keyFromPassword('richtig', salt, 1000)
  const wrong = await keyFromPassword('falsch', salt, 1000)
  const sealed = await sealJson(right, 'vault/drafts/a', 'geheim')
  await expect(unseal(wrong, 'vault/drafts/a', sealed)).rejects.toThrow()
  await expect(unseal(await keyFromSecret(randomBytes(32), salt), 'vault/drafts/a', sealed)).rejects.toThrow()
  await expect(unseal(right, 'vault/drafts/b', sealed)).rejects.toThrow()
  expect(await unsealJson(right, 'vault/drafts/a', sealed)).toBe('geheim')
})

test('the key can be neither exported nor read', async () => {
  const fromPassword = await keyFromPassword('x', salt, 1000), fromPasskey = await keyFromSecret(randomBytes(32), salt)
  for (const key of [fromPassword, fromPasskey]) {
    expect(key.extractable).toBe(false)
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow()
  }
})
