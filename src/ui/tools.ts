import { wordHelp, type HelpWording } from '../core/help'
import type { ShapeKind } from '../core/model'
import type { IconName } from './Icon'

/** 'signature': a signature from the pad waits to be set by a click on a page or by Enter. */
export type Tool = 'redact' | 'select' | 'text' | 'comment' | 'symbol' | 'stamp' | 'pen' | 'eraser' | ShapeKind
export const SHAPE_TOOLS: { tool: ShapeKind; label: string; path: string }[] = [
  { tool: 'rect', label: 'Rechteck', path: 'M 4 5 H 20 V 19 H 4 Z' },
  { tool: 'ellipse', label: 'Ellipse', path: 'M 21 12 A 9 7 0 1 1 3 12 A 9 7 0 1 1 21 12' },
  { tool: 'line', label: 'Linie', path: 'M 4 20 L 20 4' },
  { tool: 'arrow', label: 'Pfeil', path: 'M 4 20 L 20 4 M 8 4 H 20 V 16' },
  { tool: 'marker', label: 'Textmarker', path: 'M 5 14 L 14 4 L 21 11 L 12 21 H 7 Z M 4 22 H 12' },
]
export const isShapeTool = (tool: Tool): tool is Exclude<ShapeKind, 'signature'> =>
  SHAPE_TOOLS.some((option) => option.tool === tool)

/** The three tasks and „Text ändern“ always stand in the bar. */
export type TaskId = 'text' | 'sign' | 'comment' | 'sourceText'
/** Everything else waits in „Mehr“; the last one used gets its own button. */
export type MoreItemId = 'rect' | 'ellipse' | 'line' | 'arrow' | 'image' | 'symbol' | 'stamp' | 'marker' | 'pen' | 'eraser' | 'redact' | 'table' | 'ocr'
export type BarCommand = TaskId | MoreItemId

export interface BarItem<Id extends string> {
  id: Id
  label: string
  /** Shorter word for the phone tab bar, where five names share 320–390 px; the accessible name keeps `label`. */
  short?: string
  /** Single key, shown as `<kbd>` and in `aria-keyshortcuts`; German words to remember it by (T26.5): H Häkchen, G Gummistempel,
   *  Z zeichnen, W wegradieren, D durchsuchbar machen. */
  key: string
  icon: IconName
  /** The tooltip, with the gestures as `{wide|phone}` (T27.4b); read it through `visibleHint`. */
  hint: string
  /** For tools that set an object: what Enter does while the tool is active. */
  place?: string
}

export const TASKS: BarItem<TaskId>[] = [
  { id: 'text', label: 'Ausfüllen', key: 'T', icon: 'type', hint: 'Text auf die Seite schreiben, zum Beispiel in ein Formularfeld', place: 'Ist das Werkzeug an, setzt Enter ein Textfeld in die Mitte der sichtbaren Seite.' },
  { id: 'sign', label: 'Unterschreiben', short: 'Signieren', key: 'U', icon: 'sign', hint: 'Unterschrift zeichnen oder tippen, merken und auf die Seite setzen', place: 'Ist eine Unterschrift bereit, setzt Enter sie in die Mitte der sichtbaren Seite.' },
  { id: 'comment', label: 'Kommentieren', short: 'Notiz', key: 'K', icon: 'comment', hint: '{Klick|Tipp} auf die Seite setzt eine Notiz', place: 'Ist das Werkzeug an, setzt Enter eine Notiz in die Mitte der sichtbaren Seite.' },
  { id: 'sourceText', label: 'Text ändern', key: 'E', icon: 'retext', hint: 'Vorhandenen Text in derselben Schrift ändern' },
]

export const MORE_ITEMS: BarItem<MoreItemId>[] = [
  { id: 'rect', label: 'Rechteck', key: 'R', icon: 'rect', hint: 'Rechteck aufziehen', place: 'Ist das Werkzeug an, setzt Enter ein Rechteck in die Mitte der sichtbaren Seite.' },
  { id: 'ellipse', label: 'Ellipse', key: 'O', icon: 'ellipse', hint: 'Ellipse aufziehen', place: 'Ist das Werkzeug an, setzt Enter eine Ellipse in die Mitte der sichtbaren Seite.' },
  { id: 'line', label: 'Linie', key: 'L', icon: 'line', hint: 'Linie ziehen', place: 'Ist das Werkzeug an, setzt Enter eine Linie in die Mitte der sichtbaren Seite.' },
  { id: 'arrow', label: 'Pfeil', key: 'P', icon: 'arrow', hint: 'Pfeil ziehen', place: 'Ist das Werkzeug an, setzt Enter einen Pfeil in die Mitte der sichtbaren Seite.' },
  { id: 'image', label: 'Bild einfügen', key: 'B', icon: 'image', hint: 'PNG- oder JPG-Bild einfügen{ · auch per Drag & Drop|}' },
  { id: 'symbol', label: 'Symbol', key: 'H', icon: 'symbol', hint: 'Häkchen oder anderes Symbol per {Klick|Tipp} setzen', place: 'Ist das Werkzeug an, setzt Enter das Symbol in die Mitte der sichtbaren Seite.' },
  { id: 'stamp', label: 'Stempel', key: 'G', icon: 'stamp', hint: 'Stempel auswählen und per {Klick|Tipp} setzen', place: 'Ist das Werkzeug an, setzt Enter den Stempel in die Mitte der sichtbaren Seite.' },
  { id: 'marker', label: 'Markieren', key: 'M', icon: 'marker', hint: 'Textmarker über Text ziehen', place: 'Ist das Werkzeug an, setzt Enter eine Markierung in die Mitte der sichtbaren Seite.' },
  { id: 'pen', label: 'Stift', key: 'Z', icon: 'pen', hint: 'Frei zeichnen, mit dem Finger oder der Maus' },
  { id: 'eraser', label: 'Radierer', key: 'W', icon: 'eraser', hint: 'Freihandstriche wegradieren' },
  { id: 'redact', label: 'Schwärzen', key: 'S', icon: 'redact', hint: 'Bereiche zum Schwärzen vormerken', place: 'Ist das Werkzeug an, setzt Enter einen Schwärzungsbereich in die Mitte der sichtbaren Seite.' },
  { id: 'table', label: 'Tabelle exportieren', key: 'X', icon: 'table', hint: 'Tabelle von einer Seite als XLSX oder ODS speichern' },
  { id: 'ocr', label: 'Text erkennen', key: 'D', icon: 'ocr', hint: 'Text in gescannten Seiten erkennen (OCR)' },
]

/** Entries in „Mehr“ that open something instead of switching a tool (T26.17): never a bar command, never „Zuletzt“.
 *  Their key works whether single keys are on or not. */
export type MoreActionId = 'help'
export const MORE_ACTIONS: BarItem<MoreActionId>[] = [
  { id: 'help', label: 'Hilfe', key: 'F1', icon: 'help', hint: 'Kurze Anleitungen zu jeder Aufgabe, vom Ausfüllen bis zum Exportieren, mit Suche' },
]
export type MoreEntryId = MoreItemId | MoreActionId
export const isMoreAction = (id: MoreEntryId): id is MoreActionId => MORE_ACTIONS.some(item => item.id === id)

/** „Mehr“ in groups with a heading each (T26.12), in the order of `MORE_ITEMS`; the help comes last, set apart without a
 *  heading (a heading „Hilfe“ over the one entry „Hilfe“ would say it twice). A later group (e.g. „Ansicht“ with zoom on
 *  phones) brings its own entries the same way. */
export type MoreGroupId = 'shapes' | 'insert' | 'draw' | 'content' | 'help'
export const MORE_GROUPS: { id: MoreGroupId; label: string; heading: boolean; items: MoreEntryId[] }[] = [
  { id: 'shapes', label: 'Formen', heading: true, items: ['rect', 'ellipse', 'line', 'arrow'] },
  { id: 'insert', label: 'Einfügen', heading: true, items: ['image', 'symbol', 'stamp'] },
  { id: 'draw', label: 'Zeichnen', heading: true, items: ['marker', 'pen', 'eraser'] },
  { id: 'content', label: 'Seiteninhalt', heading: true, items: ['redact', 'table', 'ocr'] },
  { id: 'help', label: 'Hilfe', heading: false, items: ['help'] },
]
export const MORE_ENTRIES: BarItem<MoreEntryId>[] = [...MORE_ITEMS, ...MORE_ACTIONS]
export const moreGroups = (): { id: MoreGroupId; label: string; heading: boolean; entries: BarItem<MoreEntryId>[] }[] =>
  MORE_GROUPS.map(group => ({ ...group, entries: group.items.map(id => MORE_ENTRIES.find(item => item.id === id)!) }))

/** The one source of task names (T27.4): phones show a tab's short word, wider screens the full name. Every text that names a
 *  task (help, dialogs, hints) takes it from here, so it never points to a name the device does not show. */
export const visibleName = (item: BarItem<string>, phone: boolean): string => (phone && item.short) || item.label

/** The tooltip in the device's words: „Tipp“ on phones, no drag and drop there. */
export const visibleHint = (item: BarItem<string>, wording: HelpWording): string => wordHelp(item.hint, wording, `Tooltip ${item.id}`)

export type NamedTask = BarCommand | MoreActionId
const NAMED: BarItem<NamedTask>[] = [...TASKS, ...MORE_ITEMS, ...MORE_ACTIONS]
export const isNamedTask = (id: string): id is NamedTask => NAMED.some(item => item.id === id)
export const taskName = (id: NamedTask, phone: boolean): string => visibleName(NAMED.find(item => item.id === id)!, phone)

/** The name of a phone tab with a short word: the full name, then the word that is seen, so voice control finds it (WCAG 2.5.3). */
export const phoneTabName = (item: BarItem<BarCommand>): string | undefined =>
  item.short ? `${item.label} (${item.short})` : undefined

export const isMoreItem = (value: unknown): value is MoreItemId =>
  MORE_ITEMS.some(item => item.id === value)

export const barItem = (id: BarCommand): BarItem<BarCommand> =>
  [...TASKS, ...MORE_ITEMS].find(item => item.id === id)!

/** Commands that switch a placement tool; the rest open a view, dialog or file chooser. */
export const COMMAND_TOOL: Partial<Record<BarCommand, Tool>> = {
  text: 'text', sign: 'signature', pen: 'pen', comment: 'comment', rect: 'rect', ellipse: 'ellipse', line: 'line', arrow: 'arrow',
  symbol: 'symbol', stamp: 'stamp', marker: 'marker', eraser: 'eraser', redact: 'redact',
}

export function commandForTool(tool: Tool): BarCommand | null {
  const entry = Object.entries(COMMAND_TOOL).find(([, value]) => value === tool)
  return entry ? entry[0] as BarCommand : null
}

/** The pen starts with the signature's dark blue ink at a medium width, still changeable in the drawing bar. */
export const SIGNATURE_INK = { color: '#1f3c8a', width: 2 }
