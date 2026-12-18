import type { WordKeep } from '../core/initials'

/** Comfort setting per device and browser (T39.12): whether words are redacted whole or keep their initials. No document data. */
export const WORD_KEEP_KEY = 'pdf-editor.redactWordKeep'

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>

export function loadWordKeep(storage: KeyValueStorage | undefined): WordKeep {
  try {
    return storage?.getItem(WORD_KEEP_KEY) === 'initials' ? 'initials' : 'whole'
  } catch {
    return 'whole'
  }
}

/** A refusing browser keeps the choice until the page reloads. */
export function saveWordKeep(storage: KeyValueStorage | undefined, keep: WordKeep): WordKeep {
  try {
    storage?.setItem(WORD_KEEP_KEY, keep)
  } catch { /* stays for this visit */ }
  return keep
}
