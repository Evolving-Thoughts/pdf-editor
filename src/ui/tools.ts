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

export interface BarItem<Id extends BarCommand> {
  id: Id
  label: string
  /** Shorter word for the phone tab bar, where five names share 320–390 px; the accessible name keeps `label`. */
  short?: string
  /** Single key, shown as `<kbd>` and in `aria-keyshortcuts`; German words to remember it by (T26.5): H Häkchen, G Gummistempel,
   *  Z zeichnen, W wegradieren, D durchsuchbar machen. */
  key: string
  icon: IconName
  hint: string
  /** For tools that set an object: what Enter does while the tool is active. */
  place?: string
}

export const TASKS: BarItem<TaskId>[] = [
  { id: 'text', label: 'Ausfüllen', key: 'T', icon: 'type', hint: 'Text auf die Seite schreiben, zum Beispiel in ein Formularfeld', place: 'Ist das Werkzeug an, setzt Enter ein Textfeld in die Mitte der sichtbaren Seite.' },
  { id: 'sign', label: 'Unterschreiben', short: 'Signieren', key: 'U', icon: 'sign', hint: 'Unterschrift zeichnen oder tippen, merken und auf die Seite setzen', place: 'Ist eine Unterschrift bereit, setzt Enter sie in die Mitte der sichtbaren Seite.' },
  { id: 'comment', label: 'Kommentieren', short: 'Notiz', key: 'K', icon: 'comment', hint: 'Klick auf die Seite setzt eine Notiz', place: 'Ist das Werkzeug an, setzt Enter eine Notiz in die Mitte der sichtbaren Seite.' },
  { id: 'sourceText', label: 'Text ändern', key: 'E', icon: 'retext', hint: 'Vorhandenen Text in derselben Schrift ändern' },
]

export const MORE_ITEMS: BarItem<MoreItemId>[] = [
  { id: 'rect', label: 'Rechteck', key: 'R', icon: 'rect', hint: 'Rechteck aufziehen', place: 'Ist das Werkzeug an, setzt Enter ein Rechteck in die Mitte der sichtbaren Seite.' },
  { id: 'ellipse', label: 'Ellipse', key: 'O', icon: 'ellipse', hint: 'Ellipse aufziehen', place: 'Ist das Werkzeug an, setzt Enter eine Ellipse in die Mitte der sichtbaren Seite.' },
  { id: 'line', label: 'Linie', key: 'L', icon: 'line', hint: 'Linie ziehen', place: 'Ist das Werkzeug an, setzt Enter eine Linie in die Mitte der sichtbaren Seite.' },
  { id: 'arrow', label: 'Pfeil', key: 'P', icon: 'arrow', hint: 'Pfeil ziehen', place: 'Ist das Werkzeug an, setzt Enter einen Pfeil in die Mitte der sichtbaren Seite.' },
  { id: 'image', label: 'Bild einfügen', key: 'B', icon: 'image', hint: 'PNG- oder JPG-Bild einfügen · auch per Drag & Drop' },
  { id: 'symbol', label: 'Symbol', key: 'H', icon: 'symbol', hint: 'Häkchen oder anderes Symbol per Klick setzen', place: 'Ist das Werkzeug an, setzt Enter das Symbol in die Mitte der sichtbaren Seite.' },
  { id: 'stamp', label: 'Stempel', key: 'G', icon: 'stamp', hint: 'Stempel auswählen und per Klick setzen', place: 'Ist das Werkzeug an, setzt Enter den Stempel in die Mitte der sichtbaren Seite.' },
  { id: 'marker', label: 'Markieren', key: 'M', icon: 'marker', hint: 'Textmarker über Text ziehen', place: 'Ist das Werkzeug an, setzt Enter eine Markierung in die Mitte der sichtbaren Seite.' },
  { id: 'pen', label: 'Stift', key: 'Z', icon: 'pen', hint: 'Frei zeichnen, mit dem Finger oder der Maus' },
  { id: 'eraser', label: 'Radierer', key: 'W', icon: 'eraser', hint: 'Freihandstriche wegradieren' },
  { id: 'redact', label: 'Schwärzen', key: 'S', icon: 'redact', hint: 'Bereiche zum Schwärzen vormerken', place: 'Ist das Werkzeug an, setzt Enter einen Schwärzungsbereich in die Mitte der sichtbaren Seite.' },
  { id: 'table', label: 'Tabelle exportieren', key: 'X', icon: 'table', hint: 'Tabelle von einer Seite als XLSX oder ODS speichern' },
  { id: 'ocr', label: 'Text erkennen', key: 'D', icon: 'ocr', hint: 'Text in gescannten Seiten erkennen (OCR)' },
]

/** „Mehr“ in groups with a heading each (T26.12), in the order of `MORE_ITEMS`. A later group (e.g. „Ansicht“ with zoom on
 *  phones) brings its own entries through `moreGroups`, so the menu needs no change for it. */
export type MoreGroupId = 'shapes' | 'insert' | 'draw' | 'content'
export const MORE_GROUPS: { id: MoreGroupId; label: string; items: MoreItemId[] }[] = [
  { id: 'shapes', label: 'Formen', items: ['rect', 'ellipse', 'line', 'arrow'] },
  { id: 'insert', label: 'Einfügen', items: ['image', 'symbol', 'stamp'] },
  { id: 'draw', label: 'Zeichnen', items: ['marker', 'pen', 'eraser'] },
  { id: 'content', label: 'Seiteninhalt', items: ['redact', 'table', 'ocr'] },
]
export const moreGroups = (): { id: MoreGroupId; label: string; entries: BarItem<MoreItemId>[] }[] =>
  MORE_GROUPS.map(group => ({ id: group.id, label: group.label, entries: group.items.map(id => MORE_ITEMS.find(item => item.id === id)!) }))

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
