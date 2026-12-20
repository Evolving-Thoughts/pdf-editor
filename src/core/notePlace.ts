// Where the notes of a page stand (T26.7): in the column beside it, or in a strip under it where the column has no room.
// Screen pixels. Pure, no React.
import { MARGIN_MAX, centeredGutter, pageMargin, type PageMargin } from './pageMargin'

/** Narrower than this, a note column cuts every note to a few words (97 px at 1280 with the panel). */
export const NOTE_COLUMN_MIN = 120
/** One note in the column and the gap between stacked notes. */
export const NOTE_LINE = 24
export const NOTE_GAP = 4
/** A row of the strip: fine pointer, touch (a tap opens the pin). */
export const STRIP_ROW = 32
export const STRIP_ROW_TOUCH = 44
/** From the page down to the strip: 8 px under the foil's edge, which stands 6 px out from the page. */
export const STRIP_GAP = 14
/** The strip's border, top and bottom. */
const STRIP_FRAME = 2
/** Padding of the pages left and right (app.css `.pages`). */
const PAGES_PADDING = 16

/** The notes of a page: beside it, under it (`height` is the whole room under the page), or none with text. */
export type NotePlace =
  | { kind: 'column'; left: number; width: number }
  | { kind: 'strip'; height: number }
  | { kind: 'none' }

/** First line of a note, as the pin's name, the column and the strip show it. */
export const noteLine = (note: string) => note.trim().split('\n')[0]?.trim() ?? ''

export const stripHeight = (notes: number, touch: boolean) =>
  notes > 0 ? STRIP_GAP + notes * (touch ? STRIP_ROW_TOUCH : STRIP_ROW) + STRIP_FRAME : 0

/** `notes`: how many notes with text the page has. A column that cannot hold them all beside the page gives way to the strip,
 * so a long stack never runs past the page into the next one. */
export function notePlace(page: { width: number; height: number }, gutter: number, notes: number, touch: boolean): NotePlace {
  if (notes <= 0) return { kind: 'none' }
  const margin = pageMargin(page.width, gutter, MARGIN_MAX, NOTE_COLUMN_MIN)
  const stack = notes * NOTE_LINE + (notes - 1) * NOTE_GAP
  if (margin.kind === 'column' && stack <= page.height) return margin
  return { kind: 'strip', height: stripHeight(notes, touch) }
}

/** How far right the pages move while the panel is open, so the page stays where it stood with the panel closed: half of what
 * the panel took (`taken`), at most what keeps the page inside the pages (`view`: their inner width now).
 * Where the centred page has a note column with the panel fully open (`open`: what it takes then), the column is worth the
 * move and the page stays centred. While the panel slides, `taken` grows towards `open` and the page stays put frame by frame. */
export function pageShift(view: number, page: number, taken: number, open = taken): number {
  if (taken <= 0) return 0
  const opened = view - Math.max(0, open - taken)
  if (pageMargin(page, centeredGutter(opened, page), MARGIN_MAX, NOTE_COLUMN_MIN).kind === 'column') return 0
  return Math.max(0, Math.min(taken / 2, (view - 2 * PAGES_PADDING - page) / 2))
}

/** The room the pages have now: their zoom, their inner width, and how far the open panel moved them (`pageShift`). */
export interface PagesRoom { zoom: number; width: number; shift: number }

/** A page (in page points) in that room: where its notes go and the column beside it for its labels. */
export function pageFrame(page: { width: number; height: number }, room: PagesRoom, notes: number, touch: boolean): { notes: NotePlace; labels: PageMargin } {
  const size = { width: page.width * room.zoom, height: page.height * room.zoom }
  const gutter = centeredGutter(room.width, size.width) - room.shift
  return { notes: notePlace(size, gutter, notes, touch), labels: pageMargin(size.width, gutter) }
}
