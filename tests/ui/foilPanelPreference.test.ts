import { expect, test } from 'vitest'
import { FOIL_PANEL_KEY, initialFoilPanel, saveFoilPanel } from '../../src/ui/foilPanelPreference'

const memory = () => {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
}

test('wide screens start with the panel open, narrower desktops closed, phones always closed', () => {
  expect(initialFoilPanel(memory(), 1440)).toBe(true)
  expect(initialFoilPanel(memory(), 1280)).toBe(false)
  expect(initialFoilPanel(memory(), 390)).toBe(false)
})

test('the last choice on this device wins on desktops, never on phones', () => {
  const storage = memory()
  expect(saveFoilPanel(storage, true)).toBe(true)
  expect(initialFoilPanel(storage, 1280)).toBe(true)
  expect(initialFoilPanel(storage, 390)).toBe(false)
  saveFoilPanel(storage, false)
  expect(initialFoilPanel(storage, 1440)).toBe(false)
  storage.setItem(FOIL_PANEL_KEY, 'kaputt')
  expect(initialFoilPanel(storage, 1440)).toBe(true)
})

test('a refusing browser keeps the defaults', () => {
  const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('full') } }
  expect(initialFoilPanel(broken, 1440)).toBe(true)
  expect(saveFoilPanel(broken, false)).toBe(false)
  expect(saveFoilPanel(undefined, false)).toBe(false)
})
