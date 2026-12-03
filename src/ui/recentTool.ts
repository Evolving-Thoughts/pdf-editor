import { isMoreItem, type MoreItemId } from './tools'

/** Comfort setting per device and browser: the bar shows the last tool taken from „Mehr“. */
export const RECENT_TOOL_KEY = 'pdf-editor.recentMoreTool'

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>

export function browserStorage(): KeyValueStorage | undefined {
  try { return window.localStorage } catch { return undefined }
}

export function loadRecentTool(storage: KeyValueStorage | undefined): MoreItemId | null {
  try {
    const value = storage?.getItem(RECENT_TOOL_KEY)
    return isMoreItem(value) ? value : null
  } catch {
    return null
  }
}

/** Returns false when the browser refuses (private mode, full storage); the choice then lasts until reload. */
export function saveRecentTool(storage: KeyValueStorage | undefined, id: MoreItemId): boolean {
  try {
    if (!storage) return false
    storage.setItem(RECENT_TOOL_KEY, id)
    return true
  } catch {
    return false
  }
}
