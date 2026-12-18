// The view onto the pages (T29.6): the zoom and whether it follows the room, the reading position kept through zooming,
// panels and other views, jumps to a place on a page, and the only conversions between page, text and screen points.
// Framework-free (ADR-004): it measures and scrolls through `ViewportPorts`, which the UI gives it and tests play.
import type { PageTop } from './editorViews'
import type { PageRect, PageTextRect, ScreenRect } from './rects'
import { fitWidthZoom, zoomIn, zoomOut } from './viewerState'
import { FREE, OPENED, WIDTH, zoomAfterResize, zoomForLoadedPdf, type ZoomFit } from './zoomFit'

/** A place on a page in page points (y upwards) or text points (y downwards), as the name of the parameter says. */
export interface PagePoint { x: number; y: number }

// --- Converting between the systems --------------------------------------------------------------------------------

/** A page point as a text point of a page `height` points high. */
export const pageToText = (point: PagePoint, height: number): PagePoint => ({ x: point.x, y: height - point.y })
/** A text point as a page point; the same flip as the other way. */
export const textToPage = pageToText
/** A page rectangle in text points. */
export const pageRectToText = (rect: PageRect, height: number): PageTextRect =>
  ({ left: rect.left, top: height - rect.top, right: rect.right, bottom: height - rect.bottom })
/** A text rectangle on screen at `zoom`, from the page's top left corner. */
export const textRectToScreen = (rect: PageTextRect, zoom: number): ScreenRect =>
  ({ left: rect.left * zoom, top: rect.top * zoom, right: rect.right * zoom, bottom: rect.bottom * zoom })
/** A page rectangle on screen at `zoom`, from the page's top left corner. */
export const pageRectToScreen = (rect: PageRect, height: number, zoom: number): ScreenRect => textRectToScreen(pageRectToText(rect, height), zoom)
/** A page point on screen at `zoom`, from the page's top left corner. */
export const pagePointToScreen = (point: PagePoint, height: number, zoom: number): { left: number; top: number } =>
  ({ left: point.x * zoom, top: (height - point.y) * zoom })
/** A text point on screen at `zoom`, from the page's top left corner. */
export const textPointToScreen = (point: PagePoint, zoom: number): { left: number; top: number } => ({ left: point.x * zoom, top: point.y * zoom })
/** A point on screen, from the page's top left corner, as a page point. */
export const screenToPagePoint = (left: number, top: number, height: number, zoom: number): PagePoint => ({ x: left / zoom, y: height - top / zoom })
/** A screen rectangle from the page's top left corner as a page rectangle (the inverse of `pageRectToScreen`). */
export const screenRectToPage = (rect: ScreenRect, height: number, zoom: number): PageRect =>
  ({ left: rect.left / zoom, top: height - rect.top / zoom, right: rect.right / zoom, bottom: height - rect.bottom / zoom })
/** A screen rectangle (window) moved to be measured from a page whose box on screen is `page`. */
export const onPage = (rect: ScreenRect, page: ScreenRect): ScreenRect =>
  ({ left: rect.left - page.left, top: rect.top - page.top, right: rect.right - page.left, bottom: rect.bottom - page.top })
/** A screen rectangle measured from a page moved back into the window, the page's box on screen being `page`. */
export const inWindow = (rect: ScreenRect, page: ScreenRect): ScreenRect =>
  ({ left: rect.left + page.left, top: rect.top + page.top, right: rect.right + page.left, bottom: rect.bottom + page.top })

// --- Arithmetic on measured boxes (screen pixels) -------------------------------------------------------------------

export function visibleArea(page: ScreenRect, view: ScreenRect) {
  return Math.max(0, Math.min(page.bottom, view.bottom) - Math.max(page.top, view.top)) *
    Math.max(0, Math.min(page.right, view.right) - Math.max(page.left, view.left))
}

/** The page with the largest visible area. The fallback stands when none is visible. */
export function largestVisiblePage(pages: readonly { index: number; box: ScreenRect }[], view: ScreenRect, fallback: number) {
  let best = fallback, area = 0
  for (const { index, box } of pages) {
    const visible = visibleArea(box, view)
    if (visible > area) { area = visible; best = index }
  }
  return best
}

/** The page another view takes over (T27.3): the one the reader sees most of, and where its top edge stands on screen;
 * without a visible page the fallback, shown from its start. */
export function handedPage(pages: readonly { index: number; box: ScreenRect }[], view: ScreenRect, fallback: number): { index: number; top: number | undefined } {
  const index = largestVisiblePage(pages, view, -1)
  return index < 0 ? { index: fallback, top: undefined } : { index, top: pages.find(page => page.index === index)!.box.top }
}

/** The middle of what is visible of a page, in page points (y upwards). */
export function visibleCenter(page: ScreenRect, view: ScreenRect, zoom: number, pageHeight: number): PagePoint {
  return screenToPagePoint(
    (Math.max(page.left, view.left) + Math.min(page.right, view.right)) / 2 - page.left,
    (Math.max(page.top, view.top) + Math.min(page.bottom, view.bottom)) / 2 - page.top, pageHeight, zoom)
}

/** The visible part of a page in text points. */
export function pageView(page: ScreenRect, view: ScreenRect, zoom: number): PageTextRect {
  return {
    left: (Math.max(page.left, view.left) - page.left) / zoom, top: (Math.max(page.top, view.top) - page.top) / zoom,
    right: (Math.min(page.right, view.right) - page.left) / zoom, bottom: (Math.min(page.bottom, view.bottom) - page.top) / zoom,
  }
}

export const polygonCenter = (polygon: readonly PagePoint[]): PagePoint => ({
  x: polygon.reduce((sum, p) => sum + p.x, 0) / polygon.length,
  y: polygon.reduce((sum, p) => sum + p.y, 0) / polygon.length,
})

/** How far to scroll so a text point on a page lands in the part of the view no panel covers. */
export function scrollToPoint(
  point: PagePoint, page: ScreenRect, view: ScreenRect, zoom: number,
  client: { width: number; height: number }, panel?: ScreenRect,
) {
  const centeredX = view.left + client.width / 2
  const covers = !!panel && centeredX >= panel.left && centeredX <= panel.right
  // A panel in the lower half is a sheet at the bottom (phones); otherwise it hangs from the top.
  const atBottom = covers && (panel.top + panel.bottom) / 2 > view.top + client.height / 2
  const clamp = (value: number) => Math.max(0, Math.min(client.height, value))
  const coveredTop = covers && !atBottom ? clamp(panel.bottom - view.top + 8) : 0
  const coveredBottom = atBottom ? clamp(view.top + client.height - panel.top + 8) : 0
  const at = textPointToScreen(point, zoom)
  return {
    left: page.left - view.left + at.left - client.width / 2,
    top: page.top - view.top + at.top - (coveredTop + (client.height - coveredTop - coveredBottom) / 2),
  }
}

// --- The view itself ------------------------------------------------------------------------------------------------

/** The element that scrolls the pages, as measured now. */
export interface ScrollerMeasure {
  /** Its box on screen. */
  box: ScreenRect
  /** Its inner size (without scrollbars) and its horizontal padding together. */
  width: number
  height: number
  padding: number
  /** How far it is scrolled. */
  left: number
  top: number
}

export interface ViewportPorts {
  /** The scroller that shows pages now (the document's or that of „Text ändern“), null while none shows. */
  scroller(): ScrollerMeasure | null
  /** A page's box on screen; null while it is not there or has no size yet. */
  page(index: number): ScreenRect | null
  /** Every page laid out in the scroller, with its box. */
  pages(): { index: number; box: ScreenRect }[]
  /** The page the views last agreed on, for when none is in sight. */
  viewedPage(): number
  /** The widths of the document's pages in points; none without a document. */
  pageWidths(): readonly number[]
  scrollTo(left: number, top: number): void
  /** Sets the scroll so the steady scroller counts it as on purpose (`scrollSteadily`). */
  scrollSteadily(top: number): void
  /** Where the page whose top edge now stands at `now` gets its top edge to `wanted` on screen, as a scroll (`placePageTop`). */
  placeTop(wanted: number, now: number): number
  /** Brings a page into view the browser's way. */
  reveal(index: number, block: 'start' | 'center'): void
  /** Runs `run` before the next frame; the result cancels it. */
  frame(run: () => void): () => void
}

/** Before the UI connects its scroller: nothing to measure, nothing to scroll. */
const DETACHED: ViewportPorts = {
  scroller: () => null, page: () => null, pages: () => [], viewedPage: () => 0, pageWidths: () => [],
  scrollTo: () => {}, scrollSteadily: () => {}, placeTop: () => 0, reveal: () => {}, frame: () => () => {},
}

/** How many frames a jump waits for a page to get its size (its geometry comes with the PDF worker). */
export const MEASURE_FRAMES = 30
/** A return from another view is set again for this many frames: bars and the page's own layout may still settle. */
const SETTLE_FRAMES = 3
/** Room above a page shown from its start. */
const PAGE_GAP = 12

/** Where reading goes on after the zoom changed: the same spot of the same page at the top of the view. */
type ReadingPlace = { kind: 'none' } | { kind: 'held'; index: number; ratio: number }
/** Opening the panel fitted the page into the room left (`from` → `to`); closing gives `from` back while the zoom is still `to`. */
type PanelFit = { kind: 'none' } | { kind: 'fitted'; from: number; to: number }
/** The document the zoom was last fitted for, so loading it again keeps its fit. */
type FittedDocument = { kind: 'none' } | { kind: 'fitted'; pdf: unknown; draftId: string | null }

/** A paragraph zoomed in „Text ändern“ takes care of the zoom itself when the room changes; true says it did (T26.14). */
export type ParagraphRefit = (pageFit: (before: number) => number) => boolean

export class Viewport {
  private current = 1
  private fit: ZoomFit = OPENED
  private place: ReadingPlace = { kind: 'none' }
  private panelFit: PanelFit = { kind: 'none' }
  private fitted: FittedDocument = { kind: 'none' }
  private listeners = new Set<() => void>()
  private version = 0
  private ports: ViewportPorts

  constructor(ports: ViewportPorts = DETACHED) {
    this.ports = ports
  }

  /** The UI's scroller and pages to measure from now on; the result lets go of them. */
  connect(ports: ViewportPorts): () => void {
    this.ports = ports
    return () => { if (this.ports === ports) this.ports = DETACHED }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  getVersion = (): number => this.version
  /** The zoom the pages are drawn at. */
  getZoom = (): number => this.current
  get zoom(): number { return this.current }
  get zoomFit(): ZoomFit { return this.fit }

  /** Sets the zoom and leaves the fit as it is (a paragraph's zoom in „Text ändern“, a phone fit). */
  setZoom = (zoom: number) => {
    if (zoom === this.current) return
    this.current = zoom
    this.version += 1
    this.listeners.forEach(listener => listener())
  }
  /** The bar's minus and plus: a zoom by hand, which no change of room undoes. */
  zoomOut() { this.fit = FREE; this.setZoom(zoomOut(this.current)) }
  zoomIn() { this.fit = FREE; this.setZoom(zoomIn(this.current)) }
  /** „An Breite anpassen“: fitted from now on, as wide as the room. */
  fitWidth() {
    const next = this.widthZoom()
    this.fit = WIDTH
    if (next) this.setZoom(next)
  }

  /** The zoom at which the widest page fills the scroller; `narrower`: room it is about to lose (an opening panel). */
  widthZoom(narrower = 0): number | null {
    const scroller = this.ports.scroller(), widths = this.ports.pageWidths()
    if (!scroller || !widths.length) return null
    return fitWidthZoom(scroller.width - scroller.padding - narrower, widths)
  }

  /** The page the reader sees most of and where its top edge stands on screen (T27.3); without one the page the views last agreed on. */
  pageInView(): { index: number; top: number | undefined } {
    const scroller = this.ports.scroller(), fallback = this.ports.viewedPage()
    if (!scroller) return { index: fallback, top: undefined }
    return handedPage(this.ports.pages(), scroller.box, fallback)
  }

  /** A zoom that keeps the reading place; the place is set again once the pages are drawn at it (`drawn`). */
  zoomKeepingPlace(next: number) {
    const scroller = this.ports.scroller(), index = this.pageInView().index, page = this.ports.page(index)
    if (scroller && page) this.place = { kind: 'held', index, ratio: (scroller.box.top - page.top) / (page.bottom - page.top) }
    this.setZoom(next)
  }
  /** The pages are laid out at the new zoom: the held place goes back to the top of the view. */
  drawn() {
    const place = this.place
    this.place = { kind: 'none' }
    if (place.kind === 'none') return
    const scroller = this.ports.scroller(), page = this.ports.page(place.index)
    if (!scroller || !page) return
    this.ports.scrollTo(scroller.left, scroller.top + page.top + place.ratio * (page.bottom - page.top) - scroller.box.top)
  }

  /**
   * The foil panel opens or closes beside the pages on a desktop. Opening fits the page into the room left (`room`: what the
   * panel takes from the scroller, null without a panel), unless it was zoomed in past the width on purpose; closing gives
   * that zoom back.
   */
  panel(open: boolean, room: () => number | null) {
    const fitted = this.panelFit
    this.panelFit = { kind: 'none' }
    if (!open) {
      if (fitted.kind === 'fitted' && fitted.to === this.current) this.zoomKeepingPlace(fitted.from)
      return
    }
    const fits = this.widthZoom(), narrower = room()
    if (narrower === null || fits === null || (fits < this.current && this.current > 1)) return
    const next = this.widthZoom(narrower)
    if (next === null || next >= this.current) return
    this.panelFit = { kind: 'fitted', from: this.current, to: next }
    this.zoomKeepingPlace(next)
  }

  /** A document is shown (or none, `pdf` null). A new one wider than the room starts fitted to its width; the same one
   * loaded again (text taken over, pages edited) keeps its fit. */
  loaded(pdf: unknown, draftId: string | null) {
    if (!pdf) { this.fitted = { kind: 'none' }; return }
    if (this.fitted.kind === 'fitted' && this.fitted.pdf === pdf) {
      // The same document saved on under another id (a conflict copy): it stays the same one for the next load.
      if (this.fitted.draftId !== draftId) this.fitted = { ...this.fitted, draftId }
      return
    }
    const next = this.widthZoom()
    if (next === null) return
    const loaded = draftId !== null && this.fitted.kind === 'fitted' && this.fitted.draftId === draftId ? 'same' : 'new'
    this.fitted = { kind: 'fitted', pdf, draftId }
    const opened = zoomForLoadedPdf(loaded, this.fit, this.current, next)
    this.fit = opened.fit
    this.setZoom(opened.zoom)
  }

  /** The window crossed the phone width: narrower only shrinks a zoom set by hand, wider undoes a phone fit. */
  phoneChanged(phone: boolean) {
    const next = this.widthZoom()
    if (next === null || this.fit.kind !== 'free') return
    this.setZoom(phone ? Math.min(this.current, next) : this.current < 1 ? Math.min(1, next) : this.current)
  }

  /** The room of the pages changed (window, panel, rail): a fitted page is fitted again, a zoom set by hand stays (T23.6). */
  roomChanged(paragraph: ParagraphRefit | null) {
    if (paragraph?.(before => zoomAfterResize(this.fit, before, this.widthZoom()))) return
    const next = zoomAfterResize(this.fit, this.current, this.widthZoom())
    if (next !== this.current) this.zoomKeepingPlace(next)
  }

  /** Runs `run` with the page's box once it has a size, trying now or from the next frame on; the result cancels the wait. */
  private whenMeasured(index: number, start: 'now' | 'frame', run: (page: ScreenRect, scroller: ScrollerMeasure) => void): () => void {
    let cancel = () => {}, tries = 0
    const attempt = () => {
      const scroller = this.ports.scroller(), page = this.ports.page(index)
      if (scroller && page && page.bottom > page.top) { run(page, scroller); return }
      if (tries++ < MEASURE_FRAMES) cancel = this.ports.frame(attempt)
    }
    if (start === 'now') attempt(); else cancel = this.ports.frame(attempt)
    return () => cancel()
  }

  /** Shows a text point of a page in the middle of what no panel covers, once the page has a size. */
  showPoint(index: number, point: PagePoint, options: { panel?: ScreenRect; start?: 'now' | 'frame' } = {}): () => void {
    this.stopReturn()
    return this.whenMeasured(index, options.start ?? 'frame', (page, scroller) => {
      const distance = scrollToPoint(point, page, scroller.box, this.current, { width: scroller.width, height: scroller.height }, options.panel)
      this.ports.scrollTo(scroller.left + distance.left, scroller.top + distance.top)
    })
  }

  /** Puts a page's top edge just below the top of the view, at once (the page rail). False when the page is not there. */
  jumpToPage(index: number): boolean {
    this.stopReturn()
    const scroller = this.ports.scroller(), page = this.ports.page(index)
    if (!scroller || !page) return false
    this.ports.scrollTo(scroller.left, scroller.top + page.top - scroller.box.top - PAGE_GAP)
    return true
  }

  /** Brings a page into view the browser's way, once it has a size. */
  revealPage(index: number, block: 'start' | 'center'): () => void {
    this.stopReturn()
    return this.whenMeasured(index, 'frame', () => this.ports.reveal(index, block))
  }

  /**
   * Back in the document from another view: the page stands where that view left it (`handed`, T26.9), or from its start.
   * Set again for a few frames while the layout settles; `returned` is told each time it was set.
   */
  returnTo(index: number, handed: PageTop, returned: () => void): () => void {
    this.stopReturn()
    let stopped = false, settled = 0, frame = () => {}
    const place = (page: ScreenRect, scroller: ScrollerMeasure) => {
      if (stopped) return
      this.ports.scrollSteadily(handed.kind === 'at' ? this.ports.placeTop(handed.top, page.top) : scroller.top + page.top - scroller.box.top - PAGE_GAP)
      returned()
      if (settled++ < SETTLE_FRAMES) frame = this.ports.frame(() => { if (!stopped) wait = this.whenMeasured(index, 'now', place) })
    }
    let wait = this.whenMeasured(index, 'now', place)
    const stop = () => { stopped = true; wait(); frame(); if (this.returning === interrupt) this.returning = null }
    // Cut short by another jump: the return is over, so it is not started again later.
    const interrupt = () => { if (!stopped) { stop(); returned() } }
    this.returning = interrupt
    return stop
  }

  /** The return still setting the page for a few frames; any other jump ends it (L3, T35.3). */
  private returning: (() => void) | null = null
  private stopReturn() { this.returning?.() }

}
