import { wordHelp, type HelpWording } from '../core/help'
import type { ShapeKind } from '../core/model'
import type { IconName } from './Icon'
import { t } from '../i18n'
import type { BarCommand, MoreItemId, TaskId, Tool } from '../core/editorMode'
export type { BarCommand, MoreItemId, TaskId, Tool } from '../core/editorMode'
export { COMMAND_TOOL, commandForTool, isMoreItem } from '../core/editorMode'
export const SHAPE_TOOLS: { tool: ShapeKind; label: string; path: string }[] = [
  { tool: 'rect', get label() { return t.shapeTools.rect }, path: 'M 4 5 H 20 V 19 H 4 Z' },
  { tool: 'ellipse', get label() { return t.shapeTools.ellipse }, path: 'M 21 12 A 9 7 0 1 1 3 12 A 9 7 0 1 1 21 12' },
  { tool: 'line', get label() { return t.shapeTools.line }, path: 'M 4 20 L 20 4' },
  { tool: 'arrow', get label() { return t.shapeTools.arrow }, path: 'M 4 20 L 20 4 M 8 4 H 20 V 16' },
  { tool: 'marker', get label() { return t.shapeTools.marker }, path: 'M 5 14 L 14 4 L 21 11 L 12 21 H 7 Z M 4 22 H 12' },
]
export const isShapeTool = (tool: Tool): tool is Exclude<ShapeKind, 'signature'> =>
  SHAPE_TOOLS.some((option) => option.tool === tool)

interface BarItem<Id extends string> {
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
  { id: 'text', get label() { return t.tools.text.label }, key: 'T', icon: 'type', get hint() { return t.tools.text.hint }, get place() { return t.tools.text.place } },
  { id: 'sign', get label() { return t.tools.sign.label }, get short() { return t.tools.sign.short }, key: 'U', icon: 'sign', get hint() { return t.tools.sign.hint }, get place() { return t.tools.sign.place } },
  { id: 'comment', get label() { return t.tools.comment.label }, get short() { return t.tools.comment.short }, key: 'K', icon: 'comment', get hint() { return t.tools.comment.hint }, get place() { return t.tools.comment.place } },
  { id: 'sourceText', get label() { return t.tools.sourceText.label }, key: 'E', icon: 'retext', get hint() { return t.tools.sourceText.hint } },
]

export const MORE_ITEMS: BarItem<MoreItemId>[] = [
  { id: 'rect', get label() { return t.tools.rect.label }, key: 'R', icon: 'rect', get hint() { return t.tools.rect.hint }, get place() { return t.tools.rect.place } },
  { id: 'ellipse', get label() { return t.tools.ellipse.label }, key: 'O', icon: 'ellipse', get hint() { return t.tools.ellipse.hint }, get place() { return t.tools.ellipse.place } },
  { id: 'line', get label() { return t.tools.line.label }, key: 'L', icon: 'line', get hint() { return t.tools.line.hint }, get place() { return t.tools.line.place } },
  { id: 'arrow', get label() { return t.tools.arrow.label }, key: 'P', icon: 'arrow', get hint() { return t.tools.arrow.hint }, get place() { return t.tools.arrow.place } },
  { id: 'image', get label() { return t.tools.image.label }, key: 'B', icon: 'image', get hint() { return t.tools.image.hint } },
  { id: 'symbol', get label() { return t.tools.symbol.label }, key: 'H', icon: 'symbol', get hint() { return t.tools.symbol.hint }, get place() { return t.tools.symbol.place } },
  { id: 'stamp', get label() { return t.tools.stamp.label }, key: 'G', icon: 'stamp', get hint() { return t.tools.stamp.hint }, get place() { return t.tools.stamp.place } },
  { id: 'field', get label() { return t.tools.field.label }, key: 'N', icon: 'field', get hint() { return t.tools.field.hint } },
  { id: 'marker', get label() { return t.tools.marker.label }, key: 'M', icon: 'marker', get hint() { return t.tools.marker.hint }, get place() { return t.tools.marker.place } },
  { id: 'pen', get label() { return t.tools.pen.label }, key: 'Z', icon: 'pen', get hint() { return t.tools.pen.hint } },
  { id: 'eraser', get label() { return t.tools.eraser.label }, key: 'W', icon: 'eraser', get hint() { return t.tools.eraser.hint } },
  { id: 'redact', get label() { return t.tools.redact.label }, key: 'S', icon: 'redact', get hint() { return t.tools.redact.hint }, get place() { return t.tools.redact.place } },
  { id: 'table', get label() { return t.tools.table.label }, key: 'X', icon: 'table', get hint() { return t.tools.table.hint } },
  { id: 'ocr', get label() { return t.tools.ocr.label }, key: 'D', icon: 'ocr', get hint() { return t.tools.ocr.hint } },
]

/** Entries in „Mehr“ that open something instead of switching a tool (T26.17): never a bar command, never „Zuletzt“.
 *  Their key works whether single keys are on or not. */
export type MoreActionId = 'help'
export const MORE_ACTIONS: BarItem<MoreActionId>[] = [
  { id: 'help', get label() { return t.tools.help.label }, key: 'F1', icon: 'help', get hint() { return t.tools.help.hint } },
]
export type MoreEntryId = MoreItemId | MoreActionId
export const isMoreAction = (id: MoreEntryId): id is MoreActionId => MORE_ACTIONS.some(item => item.id === id)

/** „Mehr“ in groups with a heading each (T26.12), in the order of `MORE_ITEMS`; the help comes last, set apart without a
 *  heading (a heading „Hilfe“ over the one entry „Hilfe“ would say it twice). A later group (e.g. „Ansicht“ with zoom on
 *  phones) brings its own entries the same way. */
type MoreGroupId = 'shapes' | 'insert' | 'draw' | 'content' | 'help'
export const MORE_GROUPS: { id: MoreGroupId; label: string; heading: boolean; items: MoreEntryId[] }[] = [
  { id: 'shapes', get label() { return t.moreGroups.shapes }, heading: true, items: ['rect', 'ellipse', 'line', 'arrow'] },
  { id: 'insert', get label() { return t.moreGroups.insert }, heading: true, items: ['image', 'symbol', 'stamp', 'field'] },
  { id: 'draw', get label() { return t.moreGroups.draw }, heading: true, items: ['marker', 'pen', 'eraser'] },
  { id: 'content', get label() { return t.moreGroups.content }, heading: true, items: ['redact', 'table', 'ocr'] },
  { id: 'help', get label() { return t.moreGroups.help }, heading: false, items: ['help'] },
]
export const MORE_ENTRIES: BarItem<MoreEntryId>[] = [...MORE_ITEMS, ...MORE_ACTIONS]
export const moreGroups = (): { id: MoreGroupId; label: string; heading: boolean; entries: BarItem<MoreEntryId>[] }[] =>
  MORE_GROUPS.map(group => ({ ...group, entries: group.items.map(id => MORE_ENTRIES.find(item => item.id === id)!) }))

/** The one source of task names (T27.4): phones show a tab's short word, wider screens the full name. Every text that names a
 *  task (help, dialogs, hints) takes it from here, so it never points to a name the device does not show. */
export const visibleName = (item: BarItem<string>, phone: boolean): string => (phone && item.short) || item.label
/** A short word that is the full name already (English „Sign“) is no short word. */
const shortWord = (item: BarItem<string>): string | undefined => (item.short && item.short !== item.label ? item.short : undefined)

/** The tooltip in the device's words: „Tipp“ on phones, no drag and drop there. */
export const visibleHint = (item: BarItem<string>, wording: HelpWording): string => wordHelp(item.hint, wording, `Tooltip ${item.id}`)
/** What Enter sets, for `aria-description`: only where a keyboard is at hand; a touch phone has no Enter. */
export const placeHint = (item: BarItem<string>, wording: HelpWording): string | undefined => wording.keys ? item.place : undefined

export type NamedTask = BarCommand | MoreActionId
const NAMED: BarItem<NamedTask>[] = [...TASKS, ...MORE_ITEMS, ...MORE_ACTIONS]
export const isNamedTask = (id: string): id is NamedTask => NAMED.some(item => item.id === id)
export const taskName = (id: NamedTask, phone: boolean): string => visibleName(NAMED.find(item => item.id === id)!, phone)

/** The name of a phone tab with a short word: the full name, then the word that is seen, so voice control finds it (WCAG 2.5.3). */
export const phoneTabName = (item: BarItem<BarCommand>): string | undefined => {
  const short = shortWord(item)
  return short ? `${item.label} (${short})` : undefined
}

export const barItem = (id: BarCommand): BarItem<BarCommand> =>
  [...TASKS, ...MORE_ITEMS].find(item => item.id === id)!

/** The pen starts with the signature's dark blue ink at a medium width, still changeable in the drawing bar. */
export const SIGNATURE_INK = { color: '#1f3c8a', width: 2 }
