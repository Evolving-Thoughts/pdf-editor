// The DOM side of carrying objects onto another page (T31.2): which page the pointer is over, an outline that follows it
// there, and scrolling at the window edge. The move itself is one command from core/pageCarry.ts.
import { createContext, useContext, useMemo } from 'react'
import type { StrokePoint } from '../core/model'
import type { PageRect } from '../core/rects'
import { isTextbox } from '../core/model'
import type { EditorStore } from '../core/editorStore'
import { pageRectToScreen, pageToText, screenToPagePoint, type Viewport } from '../core/viewport'
import { pageSize } from '../core/pages'
import { objectElement } from './focusPlace'
import type { ActionResult, PageObjects } from '../core/objectActions'
import type { ActionVia } from '../core/focusGoal'

/** `measured`: the textboxes as they stood when the drag began, not where its preview has them now. */
interface CarryDrop { pageIndex: number; at: StrokePoint; measured: ReadonlyMap<string, PageRect> }

/** What the app does with a carry: one step, then the objects are selected on the target page and have the focus. */
export interface PageCarry {
  store: EditorStore
  /** What the page objects can do (core/objectActions.ts). */
  objects: PageObjects
  /** `reveal`: scroll to them (from the menu, the target page may be far). Says whether anything moved. */
  carry(ids: readonly string[], pageIndex: number, options?: { at?: StrokePoint; reveal?: boolean; measured?: ReadonlyMap<string, PageRect> }): boolean
  /** Takes over what an action left chosen (T32.3): the one place the selection and the focus follow an action. */
  settle(result: ActionResult, via?: ActionVia): void
}
export const PageCarryContext = createContext<PageCarry | null>(null)
export const usePageCarry = () => useContext(PageCarryContext)

/** Objects onto another page (T31.2): one step, then chosen on the target page with the focus, like a jump from the foil list.
 *  Given to the pages through `PageCarryContext`. */
export function usePageCarryFor(store: EditorStore, objects: PageObjects, viewport: Viewport, settle: PageCarry['settle']): PageCarry {
  return useMemo<PageCarry>(() => ({
    store,
    objects,
    settle,
    carry(ids, pageIndex, options = {}) {
      const page = store.state.pages?.[pageIndex], layer = objects.layerOf(ids)
      if (!page || !layer) return false
      const result = objects.carry(ids, pageIndex, { at: options.at, measured: options.measured ?? measuredBoxes(store, ids, viewport.getZoom()) })
      if (result.after.kind !== 'chosen') return false
      settle(result)
      const size = pageSize(page), moved = result.after.ids
      const box = options.reveal ? objects.boxOf(moved) : null
      if (box) viewport.showPoint(pageIndex, pageToText({ x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }, size.height))
      return true
    },
  }), [store, objects, settle, viewport])
}
/** The page objects' actions of the open document: views send their intents here (T32.2). */
export function usePageObjects(): PageObjects {
  const carry = useContext(PageCarryContext)
  if (!carry) throw new Error('PageCarryContext fehlt.')
  return carry.objects
}
/** Hands an action's result to the app, which sets what is chosen afterwards. */
export function useSettle(): PageCarry['settle'] {
  const carry = useContext(PageCarryContext)
  if (!carry) throw new Error('PageCarryContext fehlt.')
  return carry.settle
}

const PAGE = '.pages .page[data-page-index]'
const EDGE_PX = 56, MAX_SCROLL_PX = 18

export const pageElementOf = (element: Element | null) => element?.closest<HTMLElement>(PAGE) ?? null
const pageIndexOf = (page: HTMLElement) => Number(page.dataset.pageIndex)

/** A textbox's text as drawn, in page points: its width depends on the font, which only the view knows. */
export function measuredBoxes(store: EditorStore, ids: readonly string[], zoom: number): Map<string, PageRect> {
  const boxes = new Map<string, PageRect>()
  for (const overlay of store.state.overlays) {
    if (!ids.includes(overlay.id) || !isTextbox(overlay)) continue
    const element = objectElement(overlay.id), page = pageElementOf(element)
    if (!element || !page) continue
    const at = element.getBoundingClientRect(), origin = page.getBoundingClientRect()
    const height = origin.height / zoom
    boxes.set(overlay.id, { left: (at.left - origin.left) / zoom, right: (at.right - origin.left) / zoom, top: height - (at.top - origin.top) / zoom, bottom: height - (at.bottom - origin.top) / zoom })
  }
  return boxes
}

interface Running {
  source: HTMLElement
  scroller: HTMLElement | null
  /** Where the page the drag began on stood on screen at the press (its top, CSS pixels). */
  pageTop: number
  measured: ReadonlyMap<string, PageRect>
  zoom: number
  /** From the pointer to the box's top left corner, and the box's size, in CSS pixels. */
  grab: { x: number; y: number }
  size: { width: number; height: number }
  pointer: { x: number; y: number }
  target: HTMLElement | null
  ghost: HTMLElement | null
  scrolling: number | null
}

/** One drag that may end on another page. Nothing shows while the pointer stays over its own page. */
export class CarryDrag {
  private run: Running | null = null

  begin(source: HTMLElement | null, box: PageRect | null, zoom: number, clientX: number, clientY: number, measured: ReadonlyMap<string, PageRect> = new Map()) {
    this.cancel()
    if (!source || !box) return
    const origin = source.getBoundingClientRect()
    const rect = pageRectToScreen(box, origin.height / zoom, zoom)
    const scroller = source.closest<HTMLElement>('.pages')
    this.run = {
      source, zoom, measured, scroller, pageTop: source.getBoundingClientRect().top, target: null, ghost: null, scrolling: null, pointer: { x: clientX, y: clientY },
      grab: { x: clientX - (origin.left + rect.left), y: clientY - (origin.top + rect.top) },
      size: { width: rect.right - rect.left, height: rect.bottom - rect.top },
    }
  }

  move(clientX: number, clientY: number) {
    const run = this.run
    if (!run) return
    run.pointer = { x: clientX, y: clientY }
    this.follow(run)
    this.edgeScroll(run)
  }

  /** The page and place it lands on, when the pointer is over another page; the drag is over either way. */
  end(clientX: number, clientY: number): CarryDrop | null {
    const run = this.run
    if (!run) return null
    run.pointer = { x: clientX, y: clientY }
    this.follow(run)
    const target = run.target
    let drop: CarryDrop | null = null
    if (target) {
      const origin = target.getBoundingClientRect()
      const at = screenToPagePoint(clientX - run.grab.x - origin.left, clientY - run.grab.y - origin.top, origin.height / run.zoom, run.zoom)
      drop = { pageIndex: pageIndexOf(target), at, measured: run.measured }
    }
    this.cancel()
    return drop
  }

  /** The other page the pointer is over, if any. */
  overPage(): number | null {
    return this.run?.target ? pageIndexOf(this.run.target) : null
  }

  /** How far the page has moved up under the pointer since the drag began, in CSS pixels: a move within the page adds it to the
   *  pointer's way. Scrolling at the edge and with the wheel both move the page; a bar docking over the page as it is chosen
   *  scrolls the view by its height and leaves the page where it was, so a tap moves nothing. */
  scrolled(): number {
    const run = this.run
    return run ? run.pageTop - run.source.getBoundingClientRect().top : 0
  }

  cancel() {
    const run = this.run
    if (!run) return
    if (run.scrolling !== null) cancelAnimationFrame(run.scrolling)
    run.ghost?.remove()
    run.target?.classList.remove('carry-target')
    this.run = null
  }

  private follow(run: Running) {
    const under = document.elementsFromPoint(run.pointer.x, run.pointer.y).map(element => element.closest<HTMLElement>(PAGE)).find(Boolean) ?? null
    const target = under && under !== run.source ? under : null
    if (target !== run.target) {
      run.target?.classList.remove('carry-target')
      target?.classList.add('carry-target')
      run.target = target
    }
    if (!target) { run.ghost?.remove(); run.ghost = null; return }
    if (!run.ghost) {
      run.ghost = document.createElement('div')
      run.ghost.className = 'carry-ghost'
      run.ghost.setAttribute('aria-hidden', 'true')
      document.body.append(run.ghost)
    }
    Object.assign(run.ghost.style, {
      left: `${run.pointer.x - run.grab.x}px`, top: `${run.pointer.y - run.grab.y}px`,
      width: `${run.size.width}px`, height: `${run.size.height}px`,
    })
  }

  /** Near the top or bottom of the pages the view scrolls along, faster the closer the pointer is to the edge. */
  private edgeScroll(run: Running) {
    const scroller = run.scroller
    if (!scroller) return
    const speed = () => {
      const box = scroller.getBoundingClientRect(), y = run.pointer.y
      if (y < box.top + EDGE_PX) return -MAX_SCROLL_PX * Math.min(1, (box.top + EDGE_PX - y) / EDGE_PX)
      if (y > box.bottom - EDGE_PX) return MAX_SCROLL_PX * Math.min(1, (y - box.bottom + EDGE_PX) / EDGE_PX)
      return 0
    }
    if (run.scrolling !== null || speed() === 0) return
    const step = () => {
      const by = speed()
      if (this.run !== run || by === 0) { run.scrolling = null; return }
      scroller.scrollTop += by
      this.follow(run)
      run.scrolling = requestAnimationFrame(step)
    }
    run.scrolling = requestAnimationFrame(step)
  }
}
