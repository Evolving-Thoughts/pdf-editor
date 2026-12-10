// Strg+C, Strg+X and Strg+V (T36): what a paste brings and where it goes. Framework-free (ADR-004). Copied objects lie only
// in the page's memory, never stored; the system clipboard carries a mark naming them, so whatever was copied last wins.
import type { Bounds } from './images/geometry'
import { cloneOverlay, createId, isComment, isTextbox, type Overlay, type StrokePoint, type Textbox } from './model'
import { carried, changesPage, estimatedLineWidth, groupStep, moved } from './objectGeometry'
import { createTextbox, PASTE_OFFSET, type TextStyle } from './textboxes'
import { TEXT_LINE_HEIGHT } from './textLayout'

/** Our own type on the clipboard; its data is the mark of the objects held in memory. */
export const OBJECTS_TYPE = 'application/x-pdf-editor-objects'
/** The same mark in the HTML, for browsers that drop a type of their own. */
const HTML_MARK = 'data-pdf-editor-objects'

/** What the clipboard offers, as a paste or copy event shows it. */
export interface ClipboardRead { getData(type: string): string }
export interface ClipboardWrite { setData(type: string, data: string): void }

/** Copied objects: `pageId` the page they were copied from; `cut` they were removed from it; `pastes` how often they were
 *  pasted on each page, for the step a further paste goes. */
export interface Copied {
  mark: string
  overlays: readonly Overlay[]
  pageId: string
  cut: boolean
  pastes: ReadonlyMap<string, number>
}

/** What Strg+V brings, in this order: our objects (only when the clipboard names them), a picture, text, or nothing usable. */
export type PasteContent<F> =
  | { kind: 'objects'; copied: Copied }
  | { kind: 'image'; file: F }
  | { kind: 'text'; text: string }
  | { kind: 'none' }

/** Where something pasted goes: the page in view, and the middle of what is seen of it (page points, y up). */
export interface PasteTarget { pageId: string; page: Bounds; centre: StrokePoint }

/** Pasted objects, or none when all of them belong to their own page (a Textmarker over its text) and this is another. */
export type PastedObjects = { kind: 'placed'; overlays: Overlay[] } | { kind: 'bound' }

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** The text a copy leaves for other programs: the words of textboxes and notes, one per line. */
export function plainTextOf(overlays: readonly Overlay[]): string {
  return overlays.flatMap(item => isTextbox(item) ? [item.text] : isComment(item) ? [item.note] : []).filter(text => text.trim()).join('\n')
}

/** The mark the clipboard carries, from our own type or from the HTML; null when it carries none. */
export function markOf(data: ClipboardRead): string | null {
  const own = data.getData(OBJECTS_TYPE)
  if (own) return own
  const found = new RegExp(`${HTML_MARK}="([^"]+)"`).exec(data.getData('text/html'))
  return found ? found[1] : null
}

/** A copy of an object as it may stand elsewhere: a new id; a page label is plain text again, its crop clips stay behind. */
function freshCopy(item: Overlay, newId: () => string): Overlay {
  const copy = { ...cloneOverlay(item), id: newId() } as Overlay
  if (isTextbox(copy)) { delete copy.label; delete copy.labelGroup; delete copy.clips }
  return copy
}

/** Holds what Strg+C or Strg+X took, for this tab only. */
export class ObjectClipboard {
  private held: Copied | null = null

  /** Takes the objects (all on `pageId`) and writes the mark, with their words for other programs. */
  copy(overlays: readonly Overlay[], pageId: string, cut: boolean, clipboard: ClipboardWrite, mark = createId()): void {
    this.held = { mark, overlays: overlays.map(item => cloneOverlay(item)), pageId, cut, pastes: new Map() }
    const text = plainTextOf(overlays)
    clipboard.setData(OBJECTS_TYPE, mark)
    clipboard.setData('text/html', `<span ${HTML_MARK}="${mark}">${escapeHtml(text)}</span>`)
    clipboard.setData('text/plain', text)
  }

  /** What a paste brings. Our objects only when the clipboard names exactly them: something copied elsewhere since is newer. */
  read<F extends { type: string }>(data: ClipboardRead, files: readonly F[]): PasteContent<F> {
    const held = this.held
    if (held && markOf(data) === held.mark) return { kind: 'objects', copied: held }
    return pasteContent(data, files)
  }

  /** The held objects pasted onto the target; a further paste on the same page goes one step further. */
  paste(target: Omit<PasteTarget, 'centre'>, newId: () => string = createId): PastedObjects {
    const held = this.held
    if (!held) return { kind: 'bound' }
    const result = pastedObjects(held, target, newId)
    if (result.kind === 'placed') this.held = { ...held, pastes: new Map(held.pastes).set(target.pageId, (held.pastes.get(target.pageId) ?? 0) + 1) }
    return result
  }
}

/** A picture from outside, or text; an image that comes with words is only a picture of them (an office program copies both),
 *  unless the HTML shows a picture itself. */
export function pasteContent<F extends { type: string }>(data: ClipboardRead, files: readonly F[]): PasteContent<F> {
  const image = files.find(file => file.type.startsWith('image/'))
  const text = data.getData('text/plain')
  const words = text.trim() !== ''
  if (image && (!words || /<img[\s>]/i.test(data.getData('text/html')))) return { kind: 'image', file: image }
  if (words) return { kind: 'text', text }
  return { kind: 'none' }
}

/**
 * Copies of the objects on the target page. On their own page they go one step down and to the right per paste (after a cut
 * the first one lands where they were); on another page they keep their place, pushed onto the page, and step on from there.
 * A Textmarker belongs to its text and does not go to another page. The group stops as a whole at the page edge.
 */
export function pastedObjects(copied: Copied, target: Omit<PasteTarget, 'centre'>, newId: () => string = createId): PastedObjects {
  const own = target.pageId === copied.pageId
  const copies = copied.overlays.map(item => freshCopy(item, newId))
  const going = own ? copies : copies.filter(changesPage)
  if (!going.length) return { kind: 'bound' }
  const placed = own ? going : carried(going, going.map(item => item.id), { pageId: target.pageId, page: target.page }) ?? going
  const steps = (copied.pastes.get(target.pageId) ?? 0) + (own && !copied.cut ? 1 : 0)
  if (!steps) return { kind: 'placed', overlays: placed }
  const step = groupStep(placed, { dx: PASTE_OFFSET * steps, dy: -PASTE_OFFSET * steps }, target.page)
  return { kind: 'placed', overlays: placed.map(item => moved(item, step, target.page)) }
}

/** The free border a pasted text keeps from the page edge, in points. */
const TEXT_MARGIN = 24

/** Lines no wider than `width`: broken at spaces, a word longer than a line broken where it has to. */
function wrapped(text: string, width: number, style: Pick<Textbox, 'fontSize' | 'bold'>): string[] {
  const fits = (line: string) => estimatedLineWidth(line, style) <= width
  return text.split('\n').flatMap(paragraph => {
    const lines: string[] = []
    let line = ''
    for (const word of paragraph.split(' ')) {
      const next = line ? `${line} ${word}` : word
      if (fits(next)) { line = next; continue }
      if (line) lines.push(line)
      line = word
      while (!fits(line) && line.length > 1) {
        let cut = line.length - 1
        while (cut > 1 && !fits(line.slice(0, cut))) cut--
        lines.push(line.slice(0, cut))
        line = line.slice(cut)
      }
    }
    lines.push(line)
    return lines
  })
}

/** Pasted text as a new textbox in the middle of what is seen: line breaks kept, tabs as spaces, lines no wider than the page. */
export function pastedText(text: string, target: PasteTarget, style: TextStyle, newId: () => string = createId): Textbox {
  const clean = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/^\s*\n/, '').trimEnd()
  const room = Math.max(target.page.width - 2 * TEXT_MARGIN, style.fontSize)
  const lines = wrapped(clean, room, style)
  const width = Math.max(...lines.map(line => estimatedLineWidth(line, style)))
  const height = style.fontSize * (1 + TEXT_LINE_HEIGHT * (lines.length - 1))
  const x = Math.max(0, Math.min(target.centre.x - width / 2, target.page.width - width))
  const top = Math.min(target.page.height, Math.max(target.centre.y + height / 2, Math.min(height, target.page.height)))
  const y = Math.max(0, top - style.fontSize)
  return { ...createTextbox(target.pageId, { x, y }, style, newId()), text: lines.join('\n') }
}
