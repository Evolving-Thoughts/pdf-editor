import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react'
import type { EditorStore } from '../core/editorStore'
import type { Bounds } from '../core/images/geometry'
import { isComment } from '../core/model'
import { groupStep, moveGroup, redactionGroupStep, type Step } from '../core/groupEdit'
import { usePendingRedactions } from './pendingRedactionsContext'
import {
  bandHits, drawingIds, isSelected, selectableItems, selectedIds, selectIds, showsGroup, toggleItems, withDrawings, type Picking, type Selection,
  type SelectionLayer,
} from '../core/selection'
import type { Tool } from './tools'
import type { PinPreview } from './pinPreview'
import { LONG_PRESS_MS } from './tooltip'
import { OBJECT_ATTRIBUTES, PAGE_OBJECT } from './focusPlace'
import { screenRectOf, type ScreenRect } from '../core/rects'
import { carryBox } from '../core/pageCarry'
import { CarryDrag, measuredBoxes, usePageCarry } from './carryDrag'
import { t } from '../i18n'

/** Everything on a page that can be selected carries its id in one of these. */
const ITEM = PAGE_OBJECT
export const itemId = (element: Element) => OBJECT_ATTRIBUTES.map(name => element.getAttribute(name)).find(id => id !== null) ?? null
const DRAG_START_PX = 3
/** A finger that moves further than this is scrolling or dragging, not holding. */
const HOLD_SLOP_PX = 10

/** How a member of a group says it is chosen (`aria-description`; `aria-selected` belongs to tabs and options only, T27.7). */
export const chosenWord = () => t.pages.selection.chosen

/** What a group is called, for the screen reader and the frame. A drawing alone is one. */
export function groupName(count: number, layer: SelectionLayer): string {
  return t.pages.selection.group(count, layer === 'redaction')
}

/** The layer of a group, read from the store: pending areas are their own layer. */
export function selectionLayer(store: EditorStore, selection: Selection): SelectionLayer {
  const first = selectedIds(selection)[0]
  return first && (store.state.redactions ?? []).some(mark => mark.id === first) ? 'redaction' : 'overlay'
}

export const members = (page: HTMLElement, ids: readonly string[]) =>
  [...page.querySelectorAll<HTMLElement>(ITEM)].filter(element => { const id = itemId(element); return id !== null && ids.includes(id) })

/** What moves on screen while a member is dragged: a stroke's whole layer with its clips (they are in page points), else the member. */
function dragged(member: Element): HTMLElement | SVGElement {
  if (!member.matches('[data-stroke-id]')) return member as HTMLElement
  let node: HTMLElement | SVGElement = member.closest('svg') ?? (member as SVGElement)
  while (node.parentElement?.classList.contains('overlay-clip')) node = node.parentElement
  return node
}

/** A running press on a page: a group being dragged, or a frame being drawn over free paper. */
type PagePress =
  | { kind: 'idle' }
  /** `pick`: while picking, a press without moving adds or takes away its object instead of choosing it alone. */
  /** `chose`: the press itself chose this drawing, so letting go without moving leaves it chosen. */
  | { kind: 'group'; pointerId: number; x: number; y: number; member: string; ids: readonly string[]; chose: boolean; layer: SelectionLayer; version: number; zoom: number; moved: boolean; step: Step; pick: boolean }
  | { kind: 'band'; pointerId: number; x: number; y: number; version: number }

interface Options {
  page: RefObject<HTMLDivElement | null>
  pageId: string
  pageSize: Bounds | null
  zoom: number
  tool: Tool
  readOnly: boolean
  store: EditorStore
  selection: Selection
  onSelection: (selection: Selection) => void
  onSelect: (id: string | null) => void
  /** „Auswählen“ (touch) runs on this page: taps add and take away. */
  picking: boolean
  onPicking: (picking: Picking) => void
  /** Pins being dragged: the notes beside and under the page follow before the drop. */
  pinPreview: PinPreview
}

/** A finger resting on an object; after LONG_PRESS_MS „Auswählen“ starts with it. */
interface Hold { pointerId: number; x: number; y: number; id: string; timer: number }

/**
 * Shift-click adds or takes away, a drag on a member of a group moves the whole group as one step, and a frame drawn on free
 * paper (mouse and pen) selects what it touches (T26.16). Runs in the capture phase, before the views pick one thing.
 */
export function usePageSelection({ page, pageId, pageSize, zoom, tool, readOnly, store, selection, onSelection, onSelect, picking, onPicking, pinPreview }: Options) {
  const press = useRef<PagePress>({ kind: 'idle' })
  const [band, setBand] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  const selecting = !readOnly && (tool === 'select' || tool === 'redact')
  const lookup = (id: string) => selectableItems(store.state.overlays, store.state.redactions).find(item => item.id === id)
  /** A stroke goes with its whole drawing. */
  const unit = (id: string) => drawingIds(store.state.overlays, id).length ? drawingIds(store.state.overlays, id) : [id]
  const toggle = (current: Selection, id: string) => toggleItems(current, unit(id), lookup)
  // The long press ends after the render it started in: it reads the selection of its moment.
  const latest = useRef(selection)
  const pending = usePendingRedactions()
  const pageCarry = usePageCarry()
  const [carryDrag] = useState(() => new CarryDrag())
  useEffect(() => { latest.current = selection })
  const hold = useRef<Hold | null>(null)
  /** A Shift-click added or took away its object: the click that follows is not the object's own (a pin would open alone). */
  const shiftClicked = useRef(false)
  const letGo = () => { if (hold.current) window.clearTimeout(hold.current.timer); hold.current = null }
  useEffect(() => () => { letGo(); carryDrag.cancel() }, [carryDrag])
  const startHold = (event: PointerEvent<HTMLDivElement>, id: string) => {
    letGo()
    const timer = window.setTimeout(() => {
      hold.current = null
      const current = latest.current
      onSelection(isSelected(current, id) ? current : toggle(current, id))
      onPicking({ kind: 'on', pageId })
      // The finger lifts after the hold: that click and the system's menu belong to the long press, not to the object.
      const swallow = (next: Event) => { next.preventDefault(); next.stopPropagation() }
      window.addEventListener('click', swallow, { capture: true, once: true })
      window.addEventListener('contextmenu', swallow, { capture: true, once: true })
      window.setTimeout(() => { window.removeEventListener('click', swallow, true); window.removeEventListener('contextmenu', swallow, true) }, 800)
    }, LONG_PRESS_MS)
    hold.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, id, timer }
  }

  const shift = (step: Step) => {
    const element = page.current
    if (!element || press.current.kind !== 'group') return
    const translate = step.dx || step.dy ? `${step.dx * zoom}px ${-step.dy * zoom}px` : ''
    const moving = [...members(element, press.current.ids).map(dragged), ...element.querySelectorAll<HTMLElement>('.group-frame, .ink-chosen')]
    for (const member of new Set(moving)) {
      // The preview follows the pointer at once (the foil's lift animates `translate`); back at rest, the next frame animates again.
      member.style.transition = 'none'
      member.style.translate = translate
      if (!translate) requestAnimationFrame(() => { member.style.transition = '' })
    }
    const pins = press.current.ids.filter(id => store.state.overlays.some(overlay => overlay.id === id && isComment(overlay)))
    if (step.dx || step.dy) pinPreview.show(pins, step)
    else pinPreview.hide(pins)
  }
  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    shift({ dx: 0, dy: 0 })
    carryDrag.cancel()
    press.current = { kind: 'idle' }
    setBand(null)
  }

  const onPointerDownCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (!selecting || !event.isPrimary || event.button !== 0 || !pageSize) return
    const target = event.target instanceof Element ? event.target : null
    if (!target || !event.currentTarget.contains(target)) return
    const item = target.closest(ITEM)
    const id = item && itemId(item)
    if (!id || !lookup(id)) return
    // The controls of a selected object (grips, its text field while typing) keep their own presses, with Shift too (15° steps).
    const control = target.closest('button, input, textarea, select')
    const editing = control?.tagName === 'TEXTAREA' && selection.kind === 'one' && selection.id === id
    if (control && control !== item && (control.tagName !== 'TEXTAREA' || editing)) return
    shiftClicked.current = false
    if (event.shiftKey) {
      event.preventDefault(); event.stopPropagation()
      shiftClicked.current = true
      onSelection(toggle(selection, id))
      return
    }
    if (!picking && tool === 'select' && event.pointerType === 'touch') startHold(event, id)
    // A freehand line has no view of its own: a press on it chooses its drawing and can move it right away.
    const stroke = item.matches('[data-stroke-id]')
    const grouped = showsGroup(selection, store.state.overlays) && isSelected(selection, id)
    if (!picking && !grouped && !stroke) return
    event.preventDefault(); event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    let ids = isSelected(selection, id) ? selectedIds(selection) : []
    if (stroke && !picking && !grouped) { ids = unit(id); onSelection(selectIds(ids)) }
    press.current = {
      kind: 'group', pointerId: event.pointerId, x: event.clientX, y: event.clientY, member: id, ids, chose: stroke && !picking && !grouped,
      layer: lookup(id)!.layer, version: store.getVersion(), zoom, moved: false, step: { dx: 0, dy: 0 }, pick: picking,
    }
    if (pageCarry && ids.length && !picking) {
      const layer = lookup(id)!.layer
      const measured = measuredBoxes(store, ids, zoom)
      carryDrag.begin(event.currentTarget, carryBox(store.state, ids, layer, measured), zoom, event.clientX, event.clientY, measured)
    }
  }

  const onPointerMoveCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (hold.current?.pointerId === event.pointerId && Math.hypot(event.clientX - hold.current.x, event.clientY - hold.current.y) > HOLD_SLOP_PX) letGo()
    const current = press.current
    if (current.kind === 'idle' || current.pointerId !== event.pointerId || !pageSize) return
    event.stopPropagation()
    if (current.version !== store.getVersion() || current.kind === 'group' && current.zoom !== zoom) { end(event); return }
    if (current.kind === 'band') {
      const box = event.currentTarget.getBoundingClientRect()
      const left = Math.min(current.x, event.clientX) - box.left, top = Math.min(current.y, event.clientY) - box.top
      setBand({ left, top, width: Math.abs(event.clientX - current.x), height: Math.abs(event.clientY - current.y) })
      return
    }
    if (!current.moved && Math.hypot(event.clientX - current.x, event.clientY - current.y) < DRAG_START_PX) return
    const wanted = { dx: (event.clientX - current.x) / zoom, dy: (current.y - event.clientY - carryDrag.scrolled()) / zoom }
    const step = current.layer === 'redaction' ? redactionGroupStep(store.state, current.ids, wanted, pageSize)
      : groupStep(store.state.overlays, current.ids, wanted, pageSize)
    press.current = { ...current, moved: true, step }
    shift(step)
    carryDrag.move(event.clientX, event.clientY)
  }

  const onPointerUpCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (hold.current?.pointerId === event.pointerId) letGo()
    const current = press.current
    if (current.kind === 'idle' || current.pointerId !== event.pointerId) return
    event.stopPropagation()
    const element = event.currentTarget
    const valid = current.version === store.getVersion()
    const drop = current.kind === 'group' && current.moved ? carryDrag.end(event.clientX, event.clientY) : null
    end(event)
    if (!valid || !pageSize) return
    if (current.kind === 'group') {
      // A press without moving picks that one out of the group; while picking it adds or takes away.
      if (!current.moved) {
        if (current.pick) onSelection(toggle(latest.current, current.member))
        else if (current.chose) return
        else if (element.querySelector(`[data-stroke-id="${CSS.escape(current.member)}"]`)) onSelection(selectIds(unit(current.member)))
        else onSelect(current.member)
        return
      }
      if (!current.ids.length) return
      if (drop && pageCarry?.carry(current.ids, current.layer, drop.pageIndex, { at: drop.at, measured: drop.measured })) return
      if (current.layer === 'redaction') { pending.moveGroup(current.ids, current.step, pageSize); return }
      const command = moveGroup(store.state.overlays, current.ids, current.step, pageSize)
      if (command) store.dispatch(command)
      return
    }
    const rect: ScreenRect = { left: Math.min(current.x, event.clientX), top: Math.min(current.y, event.clientY), right: Math.max(current.x, event.clientX), bottom: Math.max(current.y, event.clientY) }
    if (rect.right - rect.left < DRAG_START_PX && rect.bottom - rect.top < DRAG_START_PX) { onSelect(null); return }
    const placed = [...element.querySelectorAll<HTMLElement>(ITEM)].flatMap(item => {
      const id = itemId(item), known = id ? lookup(id) : undefined
      if (!id || !known || known.pageId !== pageId) return []
      return [{ id, layer: known.layer, box: screenRectOf(item.getBoundingClientRect()) }]
    })
    // Additions first; only a frame over pending areas alone selects those (the layers never mix).
    const additions = withDrawings(store.state.overlays, bandHits(placed.filter(item => item.layer === 'overlay'), rect))
    onSelection(selectIds(additions.length ? additions : bandHits(placed.filter(item => item.layer === 'redaction'), rect)))
  }

  const onPointerCancelCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (hold.current?.pointerId === event.pointerId) letGo()
    if (press.current.kind !== 'idle' && press.current.pointerId === event.pointerId) end(event)
  }

  /** A press on free paper with the select tool: a frame starts where there is something to catch; true when it took the press. */
  const startBand = (event: PointerEvent<HTMLDivElement>) => {
    if (tool !== 'select' || event.pointerType === 'touch' || !pageSize) return false
    if (event.target instanceof Element && event.target.closest('.textLayer span')) return false
    if (!selectableItems(store.state.overlays, store.state.redactions).some(item => item.pageId === pageId)) return false
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    press.current = { kind: 'band', pointerId: event.pointerId, x: event.clientX, y: event.clientY, version: store.getVersion() }
    return true
  }

  /** While picking, a tap only adds or takes away, and so does a Shift-click: the object's own click (a pin opening its note) does not run. */
  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    const swallow = picking || shiftClicked.current
    shiftClicked.current = false
    if (!swallow || !(event.target instanceof Element) || !event.target.closest(ITEM)) return
    event.preventDefault(); event.stopPropagation()
  }

  return { band, startBand, capture: { onPointerDownCapture, onPointerMoveCapture, onPointerUpCapture, onPointerCancelCapture, onClickCapture } }
}

