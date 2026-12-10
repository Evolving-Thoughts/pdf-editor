import { describe, expect, test } from 'vitest'
import { pagePointToScreen, pageRectToScreen, pageRectToText, screenRectToPage, screenToPagePoint, textToPage, pageToText, Viewport, type ViewportPorts } from '../../src/core/viewport'
import type { ScreenRect } from '../../src/core/rects'

/**
 * A played scroller: pages of `sizes` (points) stacked from the top with a gap, drawn at the viewport's zoom.
 * `unmeasured` pages have no size until that many frames have passed.
 */
function world(sizes: { width: number; height: number }[], options: { unmeasured?: Map<number, number>; height?: number } = {}) {
  const view = { top: 50, width: 600, height: options.height ?? 700, padding: 24 }
  const GAP = 16
  let scrollTop = 0, scrollLeft = 0, frames: (() => void)[] = [], framesRun = 0, viewed = 0
  const unmeasured = options.unmeasured ?? new Map<number, number>()
  const steady: number[] = []
  const viewport = new Viewport()
  const pageBox = (index: number): ScreenRect => {
    const zoom = viewport.zoom
    let top = view.top + GAP - scrollTop
    for (let i = 0; i < index; i++) top += sizes[i].height * zoom + GAP
    const left = view.padding / 2 - scrollLeft
    const sized = (unmeasured.get(index) ?? 0) <= framesRun
    return { left, top, right: left + sizes[index].width * zoom, bottom: top + (sized ? sizes[index].height * zoom : 0) }
  }
  const ports: ViewportPorts = {
    scroller: () => ({ box: { left: 0, top: view.top, right: view.width, bottom: view.top + view.height }, width: view.width, height: view.height, padding: view.padding, left: scrollLeft, top: scrollTop }),
    page: index => index >= 0 && index < sizes.length ? pageBox(index) : null,
    pages: () => sizes.map((_, index) => ({ index, box: pageBox(index) })),
    viewedPage: () => viewed,
    pageWidths: () => sizes.map(size => size.width),
    scrollTo: (left, top) => { scrollLeft = Math.max(0, left); scrollTop = Math.max(0, top) },
    scrollSteadily: top => { scrollTop = Math.max(0, top); steady.push(scrollTop) },
    placeTop: (wanted, now) => scrollTop + now - wanted,
    reveal: index => { scrollTop += pageBox(index).top - view.top },
    frame: run => { frames.push(run); return () => { frames = frames.filter(each => each !== run) } },
  }
  viewport.connect(ports)
  return {
    viewport, view, steady,
    get scrollTop() { return scrollTop },
    scrollTo: (top: number) => { scrollTop = top },
    setViewed: (index: number) => { viewed = index },
    pageBox,
    /** Runs one frame. */
    frame: () => { framesRun += 1; const run = frames; frames = []; run.forEach(each => each()) },
    pending: () => frames.length,
    /** The page and the share of it standing at the top of the view. */
    readingAt: () => {
      for (let index = 0; index < sizes.length; index++) {
        const box = pageBox(index)
        if (box.bottom > view.top) return { index, ratio: (view.top - box.top) / (box.bottom - box.top) }
      }
      return null
    },
  }
}

const A4 = { width: 595, height: 842 }

describe('Leseposition', () => {
  test('zooming keeps the same spot of the same page at the top of the view', () => {
    const w = world([A4, A4, A4])
    w.scrollTo(1300)
    const before = w.readingAt()!
    w.viewport.zoomKeepingPlace(2)
    expect(w.viewport.zoom).toBe(2)
    w.viewport.drawn()
    const after = w.readingAt()!
    expect(after.index).toBe(before.index)
    expect(after.ratio).toBeCloseTo(before.ratio, 6)
  })

  test('a zoom by hand is not undone by a change of room; a fitted one follows the room', () => {
    const w = world([A4, A4])
    w.viewport.fitWidth()
    const fitted = w.viewport.zoom
    expect(fitted).toBe(Math.floor((600 - 24) / 595 * 100) / 100)
    w.viewport.panel(true, () => 240)
    w.viewport.drawn()
    expect(w.viewport.zoom).toBeLessThan(fitted)
    w.viewport.zoomIn()
    const byHand = w.viewport.zoom
    w.viewport.roomChanged(null)
    expect(w.viewport.zoom).toBe(byHand)
  })

  test('opening the panel fits the page into the room left, closing gives the zoom and the place back', () => {
    const w = world([A4, A4, A4])
    w.scrollTo(1000)
    const before = w.readingAt()!
    w.viewport.panel(true, () => 240)
    expect(w.viewport.zoom).toBe(Math.floor((600 - 24 - 240) / 595 * 100) / 100)
    w.viewport.drawn()
    expect(w.readingAt()!.index).toBe(before.index)
    expect(w.readingAt()!.ratio).toBeCloseTo(before.ratio, 6)
    w.viewport.panel(false, () => null)
    expect(w.viewport.zoom).toBe(1)
    w.viewport.drawn()
    expect(w.readingAt()!.index).toBe(before.index)
    expect(w.readingAt()!.ratio).toBeCloseTo(before.ratio, 6)
  })

  test('a page zoomed in past the width on purpose stays when the panel opens', () => {
    const w = world([A4])
    w.viewport.zoomIn(); w.viewport.zoomIn()
    w.viewport.panel(true, () => 240)
    expect(w.viewport.zoom).toBe(1.5)
  })

  test('„Text ändern“ opened and finished: the document lands on the same page, its top edge where it stood', () => {
    const w = world([A4, A4, A4])
    w.scrollTo(900)
    const handed = w.viewport.pageInView()
    expect(handed.index).toBe(1)
    // The other view scrolled its own scroller; back in the document the scroll was lost.
    w.scrollTo(0)
    let returned = 0
    w.viewport.returnTo(handed.index, { kind: 'at', top: handed.top! }, () => { returned += 1 })
    expect(w.pageBox(1).top).toBeCloseTo(handed.top!, 6)
    for (let i = 0; i < 5; i++) w.frame()
    expect(w.pageBox(1).top).toBeCloseTo(handed.top!, 6)
    expect(returned).toBe(4)
  })

  test('a return that is cancelled after the page stood there is not set again', () => {
    const w = world([A4, A4, A4])
    w.scrollTo(900)
    const handed = w.viewport.pageInView()
    w.scrollTo(0)
    let returned = 0
    const cancel = w.viewport.returnTo(handed.index, { kind: 'at', top: handed.top! }, () => { returned += 1 })
    cancel()
    w.scrollTo(40)
    for (let i = 0; i < 5; i++) w.frame()
    expect(returned).toBe(1)
    expect(w.scrollTop).toBe(40)
    expect(w.pending()).toBe(0)
  })

  test('L3 (T35.3): another jump during the return ends it; the return does not pull the view back', () => {
    for (const jump of [
      (w: ReturnType<typeof world>) => { w.viewport.showPoint(2, { x: 300, y: 400 }, { start: 'now' }) },
      (w: ReturnType<typeof world>) => { w.viewport.jumpToPage(2) },
      (w: ReturnType<typeof world>) => { w.viewport.revealPage(2, 'start'); w.frame() },
    ]) {
      const w = world([A4, A4, A4])
      let returned = 0
      w.viewport.returnTo(0, { kind: 'page-start' }, () => { returned += 1 })
      jump(w)
      const after = w.scrollTop
      for (let i = 0; i < 5; i++) w.frame()
      expect(w.scrollTop).toBe(after)
      // Placed once, then ended by the jump: the return counts as done (review T35).
      expect(returned).toBe(2)
    }
  })

  test('a return cut short by another jump counts as done, so it never starts again later (review T35)', () => {
    const w = world([A4, A4, A4])
    let returned = 0
    w.viewport.returnTo(2, { kind: 'page-start' }, () => { returned += 1 })
    const before = returned
    w.viewport.jumpToPage(0)
    expect(returned).toBe(before + 1)
  })

  test('a page handed from its start comes back just below the top of the view', () => {
    const w = world([A4, A4, A4])
    w.viewport.returnTo(2, { kind: 'page-start' }, () => {})
    expect(w.pageBox(2).top - w.view.top).toBeCloseTo(12, 6)
  })
})

describe('Sprung', () => {
  test('a jump to a point on a page that has no size yet waits until it has one', () => {
    const w = world([A4, A4, A4], { unmeasured: new Map([[2, 3]]) })
    w.viewport.showPoint(2, { x: 300, y: 400 })
    w.frame(); w.frame()
    expect(w.scrollTop).toBe(0)
    w.frame(); w.frame()
    const page = w.pageBox(2)
    // The point stands in the middle of the view.
    expect(page.top + 400 - w.view.top).toBeCloseTo(w.view.height / 2, 6)
    expect(w.pending()).toBe(0)
  })

  test('a page that never gets a size gives up after a while', () => {
    const w = world([A4, A4], { unmeasured: new Map([[1, 1000]]) })
    w.viewport.showPoint(1, { x: 0, y: 0 })
    for (let i = 0; i < 40; i++) w.frame()
    expect(w.pending()).toBe(0)
    expect(w.scrollTop).toBe(0)
  })

  test('a jump that is cancelled before the page has a size does nothing', () => {
    const w = world([A4, A4], { unmeasured: new Map([[1, 2]]) })
    const cancel = w.viewport.showPoint(1, { x: 0, y: 400 })
    w.frame()
    cancel()
    for (let i = 0; i < 5; i++) w.frame()
    expect(w.scrollTop).toBe(0)
  })

  test('the page rail puts a page just below the top of the view', () => {
    const w = world([A4, A4, A4])
    expect(w.viewport.jumpToPage(2)).toBe(true)
    expect(w.pageBox(2).top - w.view.top).toBeCloseTo(12, 6)
    expect(w.viewport.jumpToPage(7)).toBe(false)
  })
})

describe('Umrechnung', () => {
  const values = [0, 0.5, 12, 99.25, 421, 842]
  const zooms = [0.25, 0.86, 1, 1.5, 3]

  test('page point → screen → page point gives the same point', () => {
    for (const zoom of zooms) for (const x of values) for (const y of values) {
      const at = pagePointToScreen({ x, y }, 842, zoom)
      const back = screenToPagePoint(at.left, at.top, 842, zoom)
      expect(back.x).toBeCloseTo(x, 9)
      expect(back.y).toBeCloseTo(y, 9)
    }
  })

  test('page rectangle → screen → page rectangle gives the same rectangle', () => {
    for (const zoom of zooms) for (const left of values) for (const bottom of values) {
      const rect = { left, bottom, right: left + 40, top: bottom + 20 }
      const back = screenRectToPage(pageRectToScreen(rect, 842, zoom), 842, zoom)
      for (const edge of ['left', 'top', 'right', 'bottom'] as const) expect(back[edge]).toBeCloseTo(rect[edge], 9)
    }
  })

  test('page and text points are the same place with y flipped', () => {
    for (const y of values) expect(textToPage(pageToText({ x: 3, y }, 842), 842)).toEqual({ x: 3, y })
    expect(pageRectToText({ left: 10, bottom: 100, right: 50, top: 120 }, 842)).toEqual({ left: 10, top: 722, right: 50, bottom: 742 })
  })
})
