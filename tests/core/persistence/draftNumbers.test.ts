import 'fake-indexeddb/auto'
import * as fc from 'fast-check'
import { afterEach, expect, test } from 'vitest'
import { missingNumbers, nextNumber, shownNumbers, type Numbered } from '../../../src/core/persistence/draftNumbers'
import { deleteDraft, listDrafts, readPreview, saveDraft, savePreview } from '../../../src/core/persistence/drafts'
import { ASSETS } from '../../../src/core/vault/vaultDb'
import type { VaultHandle } from '../../../src/core/vault/vaultDb'
import { draftNames } from '../../../src/ui/draftLabels'
import { closeTestVaults, openTestVault, plaintextFound } from '../vault/testVault'

afterEach(closeTestVaults)

const draft = (id: string, name: string, createdAt: number) =>
  ({ id, name, createdAt, pdfBytes: new TextEncoder().encode(`%PDF-${id}`).buffer as ArrayBuffer, overlays: [] })

async function namesOf(vault: VaultHandle) {
  const drafts = await listDrafts(vault), names = draftNames(drafts)
  return Object.fromEntries(drafts.map(entry => [entry.id, names.get(entry.id)]))
}

/** Removes the stored numbers, as a draft saved before they existed has none. */
async function forgetNumbers(vault: VaultHandle) {
  const transaction = vault.db.transaction(ASSETS, 'readwrite'), store = transaction.objectStore(ASSETS)
  const keys = store.getAllKeys()
  keys.onsuccess = () => { for (const key of keys.result as string[][]) if (key[1] === '#number') store.delete(key) }
  await new Promise(resolve => { transaction.oncomplete = resolve })
}

async function storedNumberKeys(vault: VaultHandle) {
  const transaction = vault.db.transaction(ASSETS, 'readonly'), keys = transaction.objectStore(ASSETS).getAllKeys()
  await new Promise(resolve => { transaction.oncomplete = resolve })
  return (keys.result as string[][]).filter(key => key[1] === '#number').map(key => key[0]).sort()
}

test('a new draft gets the number above the highest of its name; deleting the oldest changes no other name', async () => {
  const vault = await openTestVault()
  await saveDraft(vault, draft('a', 'Vertrag.pdf', 1))
  await saveDraft(vault, draft('b', 'Vertrag.pdf', 2))
  await saveDraft(vault, draft('x', 'Antrag.pdf', 3))
  await saveDraft(vault, draft('c', 'Vertrag.pdf', 4))
  expect(await namesOf(vault)).toEqual({ a: 'Vertrag.pdf', b: 'Vertrag.pdf (2)', c: 'Vertrag.pdf (3)', x: 'Antrag.pdf' })

  await deleteDraft(vault, 'a')
  expect(await namesOf(vault)).toEqual({ b: 'Vertrag.pdf (2)', c: 'Vertrag.pdf (3)', x: 'Antrag.pdf' })
  // Saved again, a draft keeps its number; a new one comes after the highest, not into the gap.
  await saveDraft(vault, draft('b', 'Vertrag.pdf', 2))
  await saveDraft(vault, draft('d', 'Vertrag.pdf', 5))
  expect(await namesOf(vault)).toEqual({ b: 'Vertrag.pdf (2)', c: 'Vertrag.pdf (3)', d: 'Vertrag.pdf (4)', x: 'Antrag.pdf' })
})

test('drafts saved before numbers were stored get the number they were shown with, stored at the first read', async () => {
  const vault = await openTestVault()
  // Made out of age order: the old display numbered by age, not by when it was saved.
  await saveDraft(vault, draft('c', 'Vertrag.pdf', 300))
  await saveDraft(vault, draft('a', 'Vertrag.pdf', 100))
  await saveDraft(vault, draft('b', 'Vertrag.pdf', 200))
  await saveDraft(vault, draft('x', 'Antrag.pdf', 50))
  await forgetNumbers(vault)
  expect(await storedNumberKeys(vault)).toEqual([])

  expect(await namesOf(vault)).toEqual({ a: 'Vertrag.pdf', b: 'Vertrag.pdf (2)', c: 'Vertrag.pdf (3)', x: 'Antrag.pdf' })
  expect(await storedNumberKeys(vault)).toEqual(['a', 'b', 'c', 'x'])
  // Nothing of a draft is lost by it.
  expect((await listDrafts(vault)).map(entry => entry.id).sort()).toEqual(['a', 'b', 'c', 'x'])

  await deleteDraft(vault, 'a')
  expect(await namesOf(vault)).toEqual({ b: 'Vertrag.pdf (2)', c: 'Vertrag.pdf (3)', x: 'Antrag.pdf' })
})

test('an old draft saved before the list was read keeps the number it was shown with', async () => {
  const vault = await openTestVault()
  await saveDraft(vault, draft('a', 'Vertrag.pdf', 100))
  await saveDraft(vault, draft('b', 'Vertrag.pdf', 200))
  await forgetNumbers(vault)
  await saveDraft(vault, draft('b', 'Vertrag.pdf', 200))
  expect(await namesOf(vault)).toEqual({ a: 'Vertrag.pdf', b: 'Vertrag.pdf (2)' })
})

test('the picture of the first page lies only sealed, and goes when its draft is deleted', async () => {
  const vault = await openTestVault()
  await saveDraft(vault, draft('a', 'Steuerbescheid.pdf', 1))
  const image = 'data:image/jpeg;base64,VORSCHAUBILDDERERSTENSEITE'
  expect(await savePreview(vault, 'a', { key: 'erste-seite', image })).toBe(true)
  expect(await plaintextFound([image, 'VORSCHAUBILD', 'erste-seite', 'Steuerbescheid'])).toEqual([])
  expect((await listDrafts(vault))[0].preview).toBe(image)
  // A later save of the draft keeps it.
  await saveDraft(vault, draft('a', 'Steuerbescheid.pdf', 1))
  expect(await readPreview(vault, 'a')).toEqual({ key: 'erste-seite', image })

  await deleteDraft(vault, 'a')
  expect(await readPreview(vault, 'a')).toBeNull()
  // A picture drawn for a draft deleted meanwhile is not stored.
  expect(await savePreview(vault, 'a', { key: 'erste-seite', image })).toBe(false)
  expect(await readPreview(vault, 'a')).toBeNull()
  const transaction = vault.db.transaction(ASSETS, 'readonly'), all = transaction.objectStore(ASSETS).getAllKeys()
  await new Promise(resolve => { transaction.oncomplete = resolve })
  expect(all.result).toEqual([])
})

/** Spoils the sealed value under `[id, name]`, as a damaged disk or an interrupted write would. */
async function spoil(vault: VaultHandle, id: string, name: string) {
  const transaction = vault.db.transaction(ASSETS, 'readwrite'), store = transaction.objectStore(ASSETS)
  const read = store.get([id, name])
  read.onsuccess = () => {
    const asset = read.result
    const data = new Uint8Array(asset.sealed.data.slice(0))
    data[0] ^= 0xff
    store.put({ ...asset, sealed: { ...asset.sealed, data: data.buffer } })
  }
  await new Promise(resolve => { transaction.oncomplete = resolve })
}

test('a number that no longer opens counts as missing: the entry stays in the list, gets one again, and no other name changes', async () => {
  const vault = await openTestVault()
  await saveDraft(vault, draft('a', 'Vertrag.pdf', 1))
  await saveDraft(vault, draft('b', 'Vertrag.pdf', 2))
  await saveDraft(vault, draft('c', 'Vertrag.pdf', 3))
  await spoil(vault, 'b', '#number')
  expect(await namesOf(vault)).toEqual({ a: 'Vertrag.pdf', b: 'Vertrag.pdf (2)', c: 'Vertrag.pdf (3)' })
  // Stored again, sealed: the next read finds it without giving a new one.
  await spoil(vault, 'a', '#number')
  await spoil(vault, 'c', '#number')
  await listDrafts(vault)
  expect((await listDrafts(vault)).map(entry => [entry.id, entry.number]).sort()).toEqual([['a', 1], ['b', 2], ['c', 3]])
})

test('a picture of the first page that no longer opens counts as missing and is drawn anew', async () => {
  const vault = await openTestVault()
  await saveDraft(vault, draft('a', 'Vertrag.pdf', 1))
  await savePreview(vault, 'a', { key: 'erste-seite', image: 'data:image/jpeg;base64,ALT' })
  await spoil(vault, 'a', '#preview')
  expect(await readPreview(vault, 'a')).toBeNull()
  expect(await savePreview(vault, 'a', { key: 'erste-seite', image: 'data:image/jpeg;base64,NEU' })).toBe(true)
  expect((await listDrafts(vault))[0].preview).toBe('data:image/jpeg;base64,NEU')
})

test('the next number is one above the highest', () => {
  expect(nextNumber([])).toBe(1)
  expect(nextNumber([1, undefined, 3])).toBe(4)
})

const NAMES = ['A.pdf', 'B.pdf']
/** Steps on a list of drafts: make one of a name (numbered as the app does), or delete one. */
const steps = fc.array(fc.oneof(
  fc.record({ make: fc.constantFrom(...NAMES) }),
  fc.record({ remove: fc.nat() }),
), { maxLength: 40 })

test('numbers of drafts sharing a name stay unique, and deleting others never changes them (property)', () => {
  fc.assert(fc.property(steps, plan => {
    let drafts: (Numbered & { number: number })[] = [], made = 0
    for (const step of plan) {
      const before = new Map(drafts.map(entry => [entry.id, shownNumbers(drafts).get(entry.id)]))
      if ('make' in step) {
        made += 1
        drafts.push({ id: `d${made}`, name: step.make, createdAt: made, number: nextNumber(drafts.filter(entry => entry.name === step.make).map(entry => entry.number)) })
      } else if (drafts.length) {
        drafts = drafts.filter((_, index) => index !== step.remove % drafts.length)
      }
      const shown = shownNumbers(drafts)
      for (const entry of drafts) {
        if (before.has(entry.id)) expect(shown.get(entry.id)).toBe(before.get(entry.id))
        expect(shown.get(entry.id)).toBe(entry.number)
      }
      for (const name of NAMES) {
        const numbers = drafts.filter(entry => entry.name === name).map(entry => shown.get(entry.id))
        expect(new Set(numbers).size).toBe(numbers.length)
      }
    }
  }))
})

test('old drafts get unique numbers, the ones they were shown with when none had one (property)', () => {
  const list = fc.array(fc.record({ name: fc.constantFrom(...NAMES), createdAt: fc.nat(20), number: fc.option(fc.integer({ min: 1, max: 6 }), { nil: undefined }) }), { maxLength: 12 })
  fc.assert(fc.property(list, entries => {
    // Stored numbers are unique within a name; the rest is old.
    const seen = new Set<string>()
    const drafts: Numbered[] = entries.map((entry, index) => {
      const taken = entry.number !== undefined && seen.has(`${entry.name}/${entry.number}`)
      if (entry.number !== undefined && !taken) seen.add(`${entry.name}/${entry.number}`)
      return { id: `d${index}`, name: entry.name, createdAt: entry.createdAt, number: taken ? undefined : entry.number }
    })
    const filled = missingNumbers(drafts)
    const all = drafts.map(entry => ({ ...entry, number: entry.number ?? filled.get(entry.id) }))
    for (const name of NAMES) {
      const numbers = all.filter(entry => entry.name === name).map(entry => entry.number)
      expect(numbers.every(number => number !== undefined)).toBe(true)
      expect(new Set(numbers).size).toBe(numbers.length)
    }
    if (drafts.every(entry => entry.number === undefined)) {
      for (const name of NAMES) {
        const byAge = drafts.filter(entry => entry.name === name).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
        byAge.forEach((entry, place) => expect(filled.get(entry.id)).toBe(place + 1))
      }
    }
  }))
})
