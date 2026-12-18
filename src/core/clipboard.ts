// Strg+C, Strg+X and Strg+V (T36): what a paste brings and where it goes. Framework-free (ADR-004). Copied objects lie only
// in the page's memory, never stored; the system clipboard carries a mark naming them, so whatever was copied last wins.
import type { Bounds } from './images/geometry'
import { cloneOverlay, createId, isComment, isField, isTextbox, type Overlay, type StrokePoint, type Textbox } from './model'
import { around, boxOf, carried, changesPage, estimatedLineWidth } from './objectGeometry'
import { createTextbox, PASTE_OFFSET, type TextStyle } from './textboxes'
import { TEXT_LINE_HEIGHT } from './textLayout'
import type { Msg } from '../i18n'

/** Our own type on the clipboard; its data is the mark of the objects held in memory. */
export const OBJECTS_TYPE = 'application/x-pdf-editor-objects'
/** The same mark in the HTML, for browsers that drop a type of their own. */
const HTML_MARK = 'data-pdf-editor-objects'

/** What the clipboard offers, as a paste or copy event shows it. */
export interface ClipboardRead { getData(type: string): string }
export interface ClipboardWrite { setData(type: string, data: string): void }

/** Copied objects and the page they were copied from. */
export interface Copied {
  mark: string
  overlays: readonly Overlay[]
  pageId: string
}

/** A file from the clipboard, as far as the decision needs it. */
export interface PastedFile { type: string; name: string }
/** What a file becomes: a picture on the page, pages of the document, or nothing (its type cannot be pasted). */
export type FileUse = 'image' | 'pdf' | 'none'
export const fileUse = (file: PastedFile): FileUse =>
  file.type.startsWith('image/') ? 'image' : file.type === 'application/pdf' || /\.pdf$/i.test(file.name) ? 'pdf' : 'none'

/** What Strg+V brings, in this order: our objects (only when the clipboard names them), files (pictures, PDFs), text, or
 *  nothing usable. */
export type PasteContent<F> =
  | { kind: 'objects'; copied: Copied }
  | { kind: 'files'; files: readonly F[] }
  | { kind: 'text'; text: string }
  | { kind: 'none' }

/** Where something pasted goes: a page and the point its middle is set on (page points, y up). */
/** `fieldsRefused`: why this document takes no new form fields (signed, XFA, still checking); copied fields then stay out. */
export interface PasteTarget { pageId: string; page: Bounds; centre: StrokePoint; fieldsRefused?: Msg | null }

/** Pasted objects (`left`: Textmarkers left behind, they belong to their text), or none of them at all. */
export type PastedObjects = { kind: 'placed'; overlays: Overlay[]; left: number } | { kind: 'bound' } | { kind: 'refused'; reason: Msg }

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
  copy(overlays: readonly Overlay[], pageId: string, clipboard: ClipboardWrite, mark = createId()): void {
    this.held = { mark, overlays: overlays.map(item => cloneOverlay(item)), pageId }
    const text = plainTextOf(overlays)
    clipboard.setData(OBJECTS_TYPE, mark)
    clipboard.setData('text/html', `<span ${HTML_MARK}="${mark}">${escapeHtml(text)}</span>`)
    clipboard.setData('text/plain', text)
  }

  /** What a paste brings. Our objects only when the clipboard names exactly them: something copied elsewhere since is newer. */
  read<F extends PastedFile>(data: ClipboardRead, files: readonly F[]): PasteContent<F> {
    const held = this.held
    if (held && markOf(data) === held.mark) return { kind: 'objects', copied: held }
    return pasteContent(data, files)
  }

  /** The held objects pasted with their middle on the target point. */
  paste(target: PasteTarget, newId: () => string = createId): PastedObjects {
    if (!this.held) return { kind: 'bound' }
    if (target.fieldsRefused && this.held.overlays.some(isField)) return { kind: 'refused', reason: target.fieldsRefused }
    return pastedObjects(this.held, target, newId)
  }
}

/** Files (pictures, PDFs, and those that cannot be pasted, which each say so), else text. A picture that comes with words is
 *  only a picture of them (an office program copies both), unless the HTML shows a picture itself or a PDF comes along. */
export function pasteContent<F extends PastedFile>(data: ClipboardRead, files: readonly F[]): PasteContent<F> {
  const text = data.getData('text/plain')
  const words = text.trim() !== ''
  const uses = files.map(fileUse)
  const pictureOfWords = words && uses.every(use => use !== 'pdf') && !/<img[\s>]/i.test(data.getData('text/html'))
  if (uses.some(use => use !== 'none') && !pictureOfWords) return { kind: 'files', files }
  if (words) return { kind: 'text', text }
  return { kind: 'none' }
}

/**
 * Copies of the objects with the middle of their group on the target point, their layout kept, pushed onto the page (a group
 * larger than the page shrinks, as when carried onto another page). A Textmarker belongs to the text under it: moved to the
 * point it would mark nothing, so it is left behind.
 */
export function pastedObjects(copied: Copied, target: PasteTarget, newId: () => string = createId): PastedObjects {
  const copies = copied.overlays.map(item => freshCopy(item, newId))
  const going = copies.filter(changesPage)
  if (!going.length) return { kind: 'bound' }
  const box = around(going.map(item => boxOf(item)))
  const at = { x: target.centre.x - (box.right - box.left) / 2, y: target.centre.y + (box.top - box.bottom) / 2 }
  const placed = carried(going, going.map(item => item.id), { pageId: target.pageId, page: target.page, at }) ?? going
  return { kind: 'placed', overlays: placed, left: copies.length - going.length }
}

/** A page and a point on it (page points, y up). */
export interface PageAt { pageIndex: number; point: StrokePoint }
/** The spot last chosen by a press on the free paper of a page: kept while its page and its document stay the same. */
export interface ChosenSpot { pageId: string; point: StrokePoint; sameDocument: boolean }
export type PasteSpotKind = 'pointer' | 'chosen' | 'middle'

/** Where a paste goes (the person's rule): the page under the mouse pointer and its point there; else the spot chosen last
 *  on a page that is still there in the same document; else the middle of what is seen of the page in view. */
export function pasteSpot(pointer: PageAt | null, chosen: ChosenSpot | null, pageIds: readonly string[], middle: PageAt): PageAt & { kind: PasteSpotKind } {
  if (pointer && pageIds[pointer.pageIndex]) return { kind: 'pointer', ...pointer }
  const chosenIndex = chosen?.sameDocument ? pageIds.indexOf(chosen.pageId) : -1
  if (chosen && chosenIndex >= 0) return { kind: 'chosen', pageIndex: chosenIndex, point: chosen.point }
  return { kind: 'middle', ...middle }
}

/** Where pasted PDF pages go: after the page of the paste spot; with the page manager open after the page chosen there,
 *  without one at the end. The result is the gap `insert` takes (0: before the first page). */
export function pdfGap(spotPage: number, manager: { open: false } | { open: true; chosen: number | null }, pageCount: number): number {
  if (manager.open) return manager.chosen === null || manager.chosen < 0 ? pageCount : Math.min(manager.chosen + 1, pageCount)
  return Math.min(Math.max(spotPage + 1, 0), pageCount)
}

/** Pastes onto exactly the same point one after another step down and to the right, so nothing lies hidden behind the one
 *  before; another point starts over. */
export class PasteSteps {
  private last: { pageId: string; x: number; y: number; count: number } | null = null

  next(pageId: string, point: StrokePoint): StrokePoint {
    const last = this.last
    const again = !!last && last.pageId === pageId && last.x === point.x && last.y === point.y
    const count = again ? last.count + 1 : 0
    this.last = { pageId, x: point.x, y: point.y, count }
    return { x: point.x + PASTE_OFFSET * count, y: point.y - PASTE_OFFSET * count }
  }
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
  const width = lines.reduce((widest, line) => Math.max(widest, estimatedLineWidth(line, style)), 0)
  const height = style.fontSize * (1 + TEXT_LINE_HEIGHT * (lines.length - 1))
  const x = Math.max(0, Math.min(target.centre.x - width / 2, target.page.width - width))
  const top = Math.min(target.page.height, Math.max(target.centre.y + height / 2, Math.min(height, target.page.height)))
  const y = Math.max(0, top - style.fontSize)
  return { ...createTextbox(target.pageId, { x, y }, style, newId()), text: lines.join('\n') }
}
