import { WIDTHS } from './breakpoints'

/** Comfort setting per device and browser: whether „Auf der Folie“ is open beside the document. */
export const FOIL_PANEL_KEY = 'pdf-editor.foilPanel'

/** Up to here the panel is a sheet that opens on request; it never starts open. */
export const PHONE_WIDTH = WIDTHS.phone
/** Narrower desktops start with the panel closed, so document and page rail keep their room. */
const OPEN_BY_DEFAULT_FROM = 1400

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>

export function initialFoilPanel(storage: KeyValueStorage | undefined, width: number): boolean {
  if (width <= PHONE_WIDTH) return false
  try {
    const value = storage?.getItem(FOIL_PANEL_KEY)
    if (value === 'open' || value === 'closed') return value === 'open'
  } catch { /* the default stays */ }
  return width >= OPEN_BY_DEFAULT_FROM
}

/** Returns false when the browser refuses; the choice then lasts until reload. */
export function saveFoilPanel(storage: KeyValueStorage | undefined, open: boolean): boolean {
  try {
    if (!storage) return false
    storage.setItem(FOIL_PANEL_KEY, open ? 'open' : 'closed')
    return true
  } catch {
    return false
  }
}

/** Open or closed, together with the layout the choice was made in. */
export type FoilPanelChoice = { open: boolean; phone: boolean }

/** A choice holds only in its own layout; in the other one the panel starts over. */
export function foilPanelOpen(choice: FoilPanelChoice, phone: boolean, storage: KeyValueStorage | undefined, width: number): boolean {
  return choice.phone === phone ? choice.open : initialFoilPanel(storage, width)
}
