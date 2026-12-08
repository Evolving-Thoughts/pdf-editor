import type { Availability } from '../core/editorMode'
import type { HelpTopic } from '../core/help'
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

/** The overview („Tastenkürzel“): tool keys come from the bar's own list, so there is no second list to keep in step. */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Werkzeuge – erneut drücken wechselt zurück zum Auswählen',
    rows: [...TASKS, ...MORE_ITEMS].map(item => ({ keys: [item.key], label: item.label, singleKey: true })),
  },
  {
    title: 'Auf der Seite',
    rows: [
      { keys: ['Enter'], label: 'Mit aktivem Werkzeug: Textfeld, Kommentar, Form, Schwärzungsbereich oder eine bereite Unterschrift in die Mitte der sichtbaren Seite setzen' },
      { keys: ['Pfeiltasten'], label: 'Ausgewähltes Objekt um 1 Punkt verschieben' },
      { keys: ['Umschalt', 'Pfeiltasten'], label: 'Ausgewähltes Objekt um 10 Punkte verschieben' },
      { keys: ['Entf'], label: 'Ausgewähltes Objekt löschen' },
      { keys: ['Esc'], label: 'Auswahl aufheben und zurück zum Auswählen' },
    ],
  },
  {
    title: 'Text ändern',
    rows: [
      { keys: ['Tab', 'Enter'], label: 'Absatz wählen und zum Tippen öffnen', sequence: true },
      { keys: ['Esc'], label: 'Absatz verlassen – die Änderung wird geprüft' },
      { keys: ['Esc', 'Esc'], label: 'Noch einmal Esc: Text ändern beenden (offene Änderungen werden vorher erfragt)', sequence: true },
      { keys: ['Strg', 'Z'], label: 'Eingaben im Absatz zurücknehmen, danach übernommene Änderungen' },
    ],
  },
  {
    title: 'Dokument',
    rows: [
      { keys: ['Strg', 'Z'], label: 'Rückgängig' },
      { keys: ['Strg', 'Y'], label: 'Wiederholen (auch Strg+Umschalt+Z)' },
      { keys: ['Strg', 'S'], label: 'Entwurf speichern' },
      { keys: ['Strg', 'F'], label: 'Im Dokument suchen' },
      { keys: ['Strg', 'C'], label: 'Ausgewähltes Textfeld kopieren' },
      { keys: ['Strg', 'V'], label: 'Kopiertes Textfeld einfügen' },
    ],
  },
  {
    title: 'Hilfe',
    rows: [
      { keys: ['F1'], label: 'Hilfe öffnen' },
      { keys: ['?'], label: 'Hilfe bei den Tastenkürzeln öffnen', singleKey: true },
    ],
  },
]
