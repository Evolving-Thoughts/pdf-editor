import { commandForTool, taskName, type Tool } from './tools'

/** How long the hint after a tool key stays (T26.5). */
export const TOOL_HINT_MS = 4000
/** How long letters wait after a press on the page; each held letter starts it again. */
export const KEY_HOLD_MS = 2000

/** The hint under the bar after a single key (T26.5): a tool switched by its key, or letters held after a page press. */
export type ToolKeyHint =
  | { kind: 'none' }
  | { kind: 'switched'; from: Tool; to: Tool; text: string }
  | { kind: 'held' }

export const NO_HINT: ToolKeyHint = { kind: 'none' }
export const HELD_TEXT = 'Kein Feld offen – Buchstaben wechseln gerade kein Werkzeug. Esc gibt sie frei.'

/** The tool's name as the bar shows it on this device (T27.4). */
const toolLabel = (tool: Tool, phone: boolean) => {
  const command = commandForTool(tool)
  return command ? taskName(command, phone) : null
}

export function switchedHint(from: Tool, to: Tool, phone = false): ToolKeyHint {
  if (from === to) return NO_HINT
  const label = toolLabel(to, phone)
  return { kind: 'switched', from, to, text: label ? `${label} gewählt` : 'Zurück zum Auswählen' }
}

/** The tool „Rückgängig“ brings back; nothing once another tool took over. */
export function undoSwitch(hint: ToolKeyHint, current: Tool): Tool | null {
  return hint.kind === 'switched' && hint.to === current ? hint.from : null
}

export function undoName(from: Tool, phone = false): string {
  const label = toolLabel(from, phone)
  return label ? `Rückgängig: zurück zu ${label}` : 'Rückgängig: zurück zum Auswählen'
}

/** Whether letters wait: right after a press on the page a field or note may be about to take the focus. */
export type KeyHold = { kind: 'free' } | { kind: 'held'; until: number }

export const KEYS_FREE: KeyHold = { kind: 'free' }

export const holdAfterPagePress = (now: number): KeyHold => ({ kind: 'held', until: now + KEY_HOLD_MS })

/** A tool letter while held is text that found no field: it switches nothing and keeps the hold. */
export function keyWhileHeld(hold: KeyHold, now: number): { suppress: boolean; hold: KeyHold } {
  if (hold.kind === 'held' && now < hold.until) return { suppress: true, hold: holdAfterPagePress(now) }
  return { suppress: false, hold: KEYS_FREE }
}
