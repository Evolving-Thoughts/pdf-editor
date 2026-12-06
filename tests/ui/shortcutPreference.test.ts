import { expect, test } from 'vitest'
import { loadSingleKeys, SINGLE_KEYS_KEY, saveSingleKeys } from '../../src/ui/shortcutPreference'

const memory = () => {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
}

test('single keys are off until someone turns them on (T26.5)', () => {
  expect(loadSingleKeys(memory())).toEqual({ on: false, kept: 'device' })
  expect(loadSingleKeys(undefined)).toEqual({ on: false, kept: 'device' })
})

test('whoever turned them on keeps them', () => {
  const storage = memory()
  storage.setItem(SINGLE_KEYS_KEY, 'on')
  expect(loadSingleKeys(storage)).toEqual({ on: true, kept: 'device' })
})

test('turning them off survives a reload on this device', () => {
  const storage = memory()
  expect(saveSingleKeys(storage, false)).toEqual({ on: false, kept: 'device' })
  expect(loadSingleKeys(storage)).toEqual({ on: false, kept: 'device' })
  expect(saveSingleKeys(storage, true)).toEqual({ on: true, kept: 'device' })
  expect(loadSingleKeys(storage)).toEqual({ on: true, kept: 'device' })
})

test('foreign values count as off', () => {
  const storage = memory()
  storage.setItem(SINGLE_KEYS_KEY, 'maybe')
  expect(loadSingleKeys(storage).on).toBe(false)
})

test('a refusing browser keeps the choice until reload and says so', () => {
  const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('full') } }
  expect(loadSingleKeys(broken)).toEqual({ on: false, kept: 'device' })
  expect(saveSingleKeys(broken, false)).toEqual({ on: false, kept: 'session' })
  expect(saveSingleKeys(undefined, false)).toEqual({ on: false, kept: 'session' })
})
