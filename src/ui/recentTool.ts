import { isMoreItem, type MoreItemId } from './tools'

/** Comfort setting per device and browser: the bar shows the last tool taken from „Mehr“. */
export const RECENT_TOOL_KEY = 'pdf-editor.recentMoreTool'

/** Tools with a bar of their own (Schwärzen) need no second button; the slot keeps the previous tool. */
export type RecentToolId = Exclude<MoreItemId, 'redact'>
export const takesRecentSlot = (id: MoreItemId): id is RecentToolId => id !== 'redact'

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>

export function browserStorage(): KeyValueStorage | undefined {
  try { return window.localStorage } catch { return undefined }
}

export function loadRecentTool(storage: KeyValueStorage | undefined): RecentToolId | null {
  try {
    const value = storage?.getItem(RECENT_TOOL_KEY)
    return isMoreItem(value) && takesRecentSlot(value) ? value : null
  } catch {
    return null
  }
}

/** Returns false when the browser refuses (private mode, full storage); the choice then lasts until reload. */
export function saveRecentTool(storage: KeyValueStorage | undefined, id: RecentToolId): boolean {
  try {
    if (!storage) return false
    storage.setItem(RECENT_TOOL_KEY, id)
    return true
  } catch {
    return false
  }
}
