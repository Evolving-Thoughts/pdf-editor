import { MORE_ITEMS, TASKS, type BarCommand } from './tools'

export interface KeyInput {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

export interface ShortcutContext {
  /** A document is open: Strg+S saves its draft. */
  documentOpen: boolean
  /** The bar's tools apply (not while pages are managed or refreshed). */
  toolsAvailable: boolean
  /** Focus sits in an input, textarea, select or contenteditable. */
  typing: boolean
  /** A modal dialog or a menu takes the keys. */
  blocked: boolean
  /** A text or symbol box is selected without its field focused: a letter may be meant for it, not for a tool. */
  textBoxSelected: boolean
}

export type ShortcutAction = { type: 'save' } | { type: 'command'; command: BarCommand }

const COMMAND_BY_KEY = new Map<string, BarCommand>(
  [...TASKS, ...MORE_ITEMS].map(item => [item.key.toLowerCase(), item.id]),
)

/** Which bar action a key press means, if any. Escape, undo, copy and search stay with their own handlers. */
export function resolveShortcut(input: KeyInput, context: ShortcutContext): ShortcutAction | null {
  if (context.blocked) return null
  const key = input.key.toLowerCase()
  const command = input.ctrlKey || input.metaKey
  if (command && !input.altKey && !input.shiftKey && key === 's') return context.documentOpen ? { type: 'save' } : null
  if (command || input.altKey || input.shiftKey || context.typing || context.textBoxSelected || !context.toolsAvailable) return null
  const found = COMMAND_BY_KEY.get(key)
  return found ? { type: 'command', command: found } : null
}
