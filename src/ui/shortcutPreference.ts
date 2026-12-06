/** Comfort setting per device and browser: whether single letters switch tools (WCAG 2.1.4). Off until turned on (T26.5). */
export const SINGLE_KEYS_KEY = 'pdf-editor.singleKeyShortcuts'

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>

/** `kept: 'session'` means the browser refused to store it: the choice lasts until reload. */
export interface SingleKeySetting {
  on: boolean
  kept: 'device' | 'session'
}

export function loadSingleKeys(storage: KeyValueStorage | undefined): SingleKeySetting {
  try {
    return { on: storage?.getItem(SINGLE_KEYS_KEY) === 'on', kept: 'device' }
  } catch {
    return { on: false, kept: 'device' }
  }
}

export function saveSingleKeys(storage: KeyValueStorage | undefined, on: boolean): SingleKeySetting {
  try {
    if (!storage) return { on, kept: 'session' }
    storage.setItem(SINGLE_KEYS_KEY, on ? 'on' : 'off')
    return { on, kept: 'device' }
  } catch {
    return { on, kept: 'session' }
  }
}
