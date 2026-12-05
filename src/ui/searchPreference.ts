/** Comfort setting per device and browser: whether the search finds only whole words. */
export const WHOLE_WORDS_KEY = 'pdf-editor.searchWholeWords'

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>

export function loadWholeWords(storage: KeyValueStorage | undefined): boolean {
  try {
    return storage?.getItem(WHOLE_WORDS_KEY) === 'on'
  } catch {
    return false
  }
}

/** A refusing browser keeps the choice until the search closes. */
export function saveWholeWords(storage: KeyValueStorage | undefined, on: boolean): void {
  try {
    storage?.setItem(WHOLE_WORDS_KEY, on ? 'on' : 'off')
  } catch { /* stays for this search */ }
}
