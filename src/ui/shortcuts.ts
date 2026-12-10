import type { Availability } from '../core/editorMode'
import type { HelpTopic } from '../core/help'
import { MORE_ITEMS, TASKS, type BarCommand } from './tools'
import { t } from '../i18n'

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
  /** The mode's one answer for the bar's tools: a locked tool's key still reaches its command, which says why. */
  tools: Availability['kind']
  /** Focus sits in an input, textarea, select or contenteditable. */
  typing: boolean
  /** A modal dialog or a menu takes the keys. */
  blocked: boolean
  /** A modal dialog is open: it covers everything else, the help included. */
  modal: boolean
  /** A text or symbol box is selected without its field focused: a letter may be meant for it, not for a tool. */
  textBoxSelected: boolean
  /** Single letters switch tools; can be turned off per device (WCAG 2.1.4). Strg shortcuts stay on. */
  singleKeys: boolean
  /** The active tool sets an object and the focus is on the page, the workspace or the tool's own button. */
  placing: boolean
}

/** `help`: F1 opens the help (T26.17), „?“ opens it at the keys. */
export type ShortcutAction = { type: 'save' } | { type: 'help'; topic: HelpTopic | null } | { type: 'place' } | { type: 'command'; command: BarCommand }

const COMMAND_BY_KEY = new Map<string, BarCommand>(
  [...TASKS, ...MORE_ITEMS].map(item => [item.key.toLowerCase(), item.id]),
)

/** Which bar action a key press means, if any. Escape, undo, copy and search stay with their own handlers. */
export function resolveShortcut(input: KeyInput, context: ShortcutContext): ShortcutAction | null {
  // F1 means help everywhere, even in a field or an open menu; only a modal dialog keeps it.
  if (input.key === 'F1' && !input.ctrlKey && !input.metaKey && !input.altKey && !input.shiftKey) return context.modal ? null : { type: 'help', topic: null }
  if (context.blocked) return null
  const key = input.key.toLowerCase()
  const command = input.ctrlKey || input.metaKey
  if (command && !input.altKey && !input.shiftKey && key === 's') return context.documentOpen ? { type: 'save' } : null
  if (command || input.altKey || context.typing) return null
  if (key === 'enter') return !input.shiftKey && context.placing && context.tools === 'available' ? { type: 'place' } : null
  if (!context.singleKeys) return null
  // „?“ needs Shift on most layouts.
  if (key === '?') return { type: 'help', topic: 'tastenkuerzel' }
  if (input.shiftKey || context.textBoxSelected || context.tools === 'absent') return null
  const found = COMMAND_BY_KEY.get(key)
  return found ? { type: 'command', command: found } : null
}

export interface ShortcutRow {
  /** Keys pressed together, e.g. ['Strg', 'Z']. */
  keys: string[]
  label: string
  /** A single letter or sign: off when single keys are turned off. */
  singleKey?: boolean
  /** The keys are pressed one after the other, not together. */
  sequence?: boolean
}
export interface ShortcutGroup { title: string; rows: ShortcutRow[] }

/** The overview („Tastenkürzel“): tool keys come from the bar's own list, so there is no second list to keep in step.
 *  Getters, so the words follow the language. */
const group = (title: () => string, rows: () => ShortcutRow[]): ShortcutGroup => ({ get title() { return title() }, get rows() { return rows() } })
const ctrl = () => t.app.keys.ctrl
const words = () => t.app.shortcuts

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  group(() => words().toolsTitle, () => [...TASKS, ...MORE_ITEMS].map(item => ({ keys: [item.key], label: item.label, singleKey: true }))),
  group(() => words().pageTitle, () => [
    { keys: ['Enter'], label: words().place },
    { keys: [t.app.keys.arrows], label: words().nudge },
    { keys: [t.app.keys.shift, t.app.keys.arrows], label: words().nudgeFar },
    { keys: [t.app.keys.alt, t.app.keys.pageDown], label: words().nextPage },
    { keys: [t.app.keys.alt, t.app.keys.pageUp], label: words().previousPage },
    { keys: [t.app.keys.delete], label: words().remove },
    { keys: ['Esc'], label: words().deselect },
  ]),
  group(() => words().sourceTitle, () => [
    { keys: ['Tab', 'Enter'], label: words().openParagraph, sequence: true },
    { keys: ['Esc'], label: words().leaveParagraph },
    { keys: ['Esc', 'Esc'], label: words().finishSource, sequence: true },
    { keys: [ctrl(), 'Z'], label: words().undoTyping },
  ]),
  group(() => words().documentTitle, () => [
    { keys: [ctrl(), 'Z'], label: words().undo },
    { keys: [ctrl(), 'Y'], label: words().redo },
    { keys: [ctrl(), 'S'], label: words().save },
    { keys: [ctrl(), 'F'], label: words().search },
    { keys: [ctrl(), 'C'], label: words().copy },
    { keys: [ctrl(), 'X'], label: words().cut },
    { keys: [ctrl(), 'V'], label: words().paste },
  ]),
  group(() => words().helpTitle, () => [
    { keys: ['F1'], label: words().openHelp },
    { keys: ['?'], label: words().helpAtKeys, singleKey: true },
  ]),
]
