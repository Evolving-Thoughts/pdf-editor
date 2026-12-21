import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { typedSignatureInCaveat } from '../../src/core/signatureFont'
import { SignatureProblem } from '../../src/core/signature'

const INK = '#1f3c8a'
let fetched: string[] = []

beforeEach(() => {
  fetched = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const file = /caveat-(latin|latin-ext|cyrillic|cyrillic-ext)-400-normal\.woff/.exec(url)
    if (!file) throw new Error(`Unexpected font asset: ${url}`)
    fetched.push(file[1])
    return new Response(readFileSync(resolve(`node_modules/@fontsource/caveat/files/${file[0]}`)))
  }))
})
afterEach(() => vi.unstubAllGlobals())

const outline = async (name: string) => {
  const signature = await typedSignatureInCaveat(name, INK)
  if (signature.ink.kind !== 'outline') throw new Error('outline expected')
  return signature
}

test('a name with letters from Latin Extended is written in Caveat, loading that part only when needed', async () => {
  await outline('Jonas Ähnle')
  await outline('Ørsted')
  expect(fetched).toEqual(['latin'])
  const signature = await outline('Łukasz Ąbel')
  expect(signature.aspect).toBeGreaterThan(3)
  expect(fetched).toEqual(['latin', 'latin-ext'])
})

test('a Cyrillic name is written in Caveat', async () => {
  const signature = await outline('Анна Ковалёва')
  expect(signature.aspect).toBeGreaterThan(3)
  expect(fetched).toContain('cyrillic')
})

test('a character no part of Caveat has is still refused in a sentence', async () => {
  const refused = await typedSignatureInCaveat('Łukasz 日', INK).catch(problem => problem)
  expect(refused).toBeInstanceOf(SignatureProblem)
  expect((refused as Error).message).toBe('Diese Zeichen gibt es in der Schreibschrift nicht: 日. Bitte zeichnen statt tippen.')
})

test('a letter typed as base and combining mark is written like the composed letter, from one part', async () => {
  const composed = await outline('Ähnle')
  fetched = []
  const decomposed = await outline('A\u0308hnle')
  expect(decomposed.ink).toEqual(composed.ink)
  expect(decomposed.aspect).toBe(composed.aspect)
  expect(fetched).toEqual([])
})
