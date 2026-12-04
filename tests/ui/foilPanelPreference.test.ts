import { expect, test } from 'vitest'
import { FOIL_PANEL_KEY, foilPanelOpen, initialFoilPanel, saveFoilPanel } from '../../src/ui/foilPanelPreference'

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

test('a choice belongs to the layout it was made in, so a late layout event cannot undo it', () => {
  const storage = memory()
  const openedOnPhone = { open: true, phone: true }
  // The browser reports the switch to phone width only after the sheet was opened there.
  expect(foilPanelOpen(openedOnPhone, true, storage, 390)).toBe(true)
  // Leaving the phone layout starts over with the desktop default.
  expect(foilPanelOpen(openedOnPhone, false, storage, 1280)).toBe(false)
  expect(foilPanelOpen({ open: true, phone: false }, true, storage, 390)).toBe(false)
})
