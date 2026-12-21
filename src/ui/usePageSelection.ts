import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react'
import type { EditorStore } from '../core/editorStore'
import type { Bounds } from '../core/images/geometry'
import { isComment } from '../core/model'
import type { Step } from '../core/objectGeometry'
import { usePageObjects } from './carryDrag'
import {
  bandHits, drawingIds, isSelected, selectableItems, selectedIds, selectIds, showsGroup, soleId, toggleItems, withDrawings, type Picking, type Selection,
  type SelectionLayer,
} from '../core/selection'
import type { Tool } from './tools'
import type { PinPreview } from './pinPreview'
import { LONG_PRESS_MS } from './tooltip'
import { OBJECT_ATTRIBUTES, PAGE_OBJECT, pressOf } from './focusPlace'
import { screenRectOf, type ScreenRect } from '../core/rects'
import { DRAG_START_PX } from '../core/objectDrag'
import { useObjectDrag } from './useObjectDrag'
import { t } from '../i18n'

/** Everything on a page that can be selected carries its id in one of these. */
const ITEM = PAGE_OBJECT
const itemId = (element: Element) => OBJECT_ATTRIBUTES.map(name => element.getAttribute(name)).find(id => id !== null) ?? null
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

/** A press on a member of a group: the whole group moves (useObjectDrag). */
interface GroupPress {
  member: string
  ids: readonly string[]
  layer: SelectionLayer
  /** The press itself chose this drawing, so letting go without moving leaves it chosen. */
  chose: boolean
  /** While picking, a press without moving adds or takes away its object instead of choosing it alone. */
  pick: boolean
}
/** A frame being drawn over free paper. */
type Band = { kind: 'idle' } | { kind: 'band'; pointerId: number; x: number; y: number; version: number }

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
  const press = useRef<Band>({ kind: 'idle' })
  const [band, setBand] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  const selecting = !readOnly && (tool === 'select' || tool === 'redact')
  const lookup = (id: string) => selectableItems(store.state.overlays, store.state.redactions).find(item => item.id === id)
  /** A stroke goes with its whole drawing. */
  const unit = (id: string) => drawingIds(store.state.overlays, id).length ? drawingIds(store.state.overlays, id) : [id]
  const toggle = (current: Selection, id: string) => toggleItems(current, unit(id), lookup)
  // The long press ends after the render it started in: it reads the selection of its moment.
  const latest = useRef(selection)
  const objects = usePageObjects()
  useEffect(() => { latest.current = selection })
  const hold = useRef<Hold | null>(null)
  /** A Shift-click added or took away its object: the click that follows is not the object's own (a pin would open alone). */
  const shiftClicked = useRef(false)
  const letGo = () => { if (hold.current) window.clearTimeout(hold.current.timer); hold.current = null }
  useEffect(() => () => letGo(), [])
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

  /** The members as the group is dragged: their elements move, the store only changes when it is let go. */
  const shift = (ids: readonly string[], step: Step) => {
    const element = page.current
    if (!element) return
    const translate = step.dx || step.dy ? `${step.dx * zoom}px ${-step.dy * zoom}px` : ''
    // A pin beside the words takes its dot and line along: they mark its point, which moves with it.
    const anchors = [...element.querySelectorAll<SVGElement>('.comment-anchor[data-anchor-of]')].filter(anchor => ids.includes(anchor.dataset.anchorOf ?? ''))
    const moving = [...members(element, ids).map(dragged), ...anchors, ...element.querySelectorAll<HTMLElement>('.group-frame, .ink-chosen')]
    for (const member of new Set(moving)) {
      // The preview follows the pointer at once (the foil's lift animates `translate`); back at rest, the next frame animates again.
      member.style.transition = 'none'
      member.style.translate = translate
      if (!translate) requestAnimationFrame(() => { member.style.transition = '' })
    }
    const pins = ids.filter(id => store.state.overlays.some(overlay => overlay.id === id && isComment(overlay)))
    if (step.dx || step.dy) pinPreview.show(pins, step)
    else pinPreview.hide(pins)
  }
  const shifted = useRef<readonly string[]>([])
  const groupDrag = useObjectDrag<GroupPress, { press: GroupPress; step: Step }>({
    id: null,
    scene: () => ({ zoom, version: store.getVersion(), tool, active: true }),
    next: ({ data, dx, dy }) => ({
      press: data,
      step: !pageSize ? { dx: 0, dy: 0 } : objects.step(data.ids, { dx, dy }),
    }),
    preview: moved => {
      if (moved) shifted.current = moved.press.ids
      shift(shifted.current, moved?.step ?? { dx: 0, dy: 0 })
    },
    carry: data => data.ids.length && !data.pick ? data.ids : null,
    // A press without moving picks that one out of the group; while picking it adds or takes away.
    click: data => {
      if (data.pick) onSelection(toggle(latest.current, data.member))
      else if (data.chose) return
      else if (page.current?.querySelector(`[data-stroke-id="${CSS.escape(data.member)}"]`)) onSelection(selectIds(unit(data.member)))
      else onSelect(data.member)
    },
    commit: ({ press, step }) => { objects.move(press.ids, step) },
  })
  const endBand = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    press.current = { kind: 'idle' }
    setBand(null)
  }

  const onPointerDownCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (!selecting || !event.isPrimary || event.button !== 0 || !pageSize) return
    const owner = pressOf(event, { tool, grouped: id => showsGroup(selection, store.state.overlays) && isSelected(selection, id), typing: id => soleId(selection) === id })
    // The controls of a selected object (grips, its text field while typing) keep their own presses, with Shift too (15° steps).
    if (owner.kind !== 'object' && owner.kind !== 'member') return
    const id = owner.id
    if (!lookup(id)) return
    shiftClicked.current = false
    if (event.shiftKey) {
      event.preventDefault(); event.stopPropagation()
      shiftClicked.current = true
      onSelection(toggle(selection, id))
      return
    }
    if (!picking && tool === 'select' && event.pointerType === 'touch') startHold(event, id)
    // A freehand line has no view of its own: a press on it chooses its drawing and can move it right away.
    const stroke = owner.object.attribute === 'data-stroke-id'
    const grouped = owner.kind === 'member'
    if (!picking && !grouped && !stroke) return
    let ids = isSelected(selection, id) ? selectedIds(selection) : []
    const chose = stroke && !picking && !grouped
    if (chose) { ids = unit(id); onSelection(selectIds(ids)) }
    groupDrag.begin(event, { member: id, ids, layer: lookup(id)!.layer, chose, pick: picking })
  }

  const onPointerMoveCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (hold.current?.pointerId === event.pointerId && Math.hypot(event.clientX - hold.current.x, event.clientY - hold.current.y) > HOLD_SLOP_PX) letGo()
    groupDrag.pointer.onPointerMove(event)
    const current = press.current
    if (current.kind === 'idle' || current.pointerId !== event.pointerId) return
    event.stopPropagation()
    if (current.version !== store.getVersion()) { endBand(event); return }
    const box = event.currentTarget.getBoundingClientRect()
    const left = Math.min(current.x, event.clientX) - box.left, top = Math.min(current.y, event.clientY) - box.top
    setBand({ left, top, width: Math.abs(event.clientX - current.x), height: Math.abs(event.clientY - current.y) })
  }

  const onPointerUpCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (hold.current?.pointerId === event.pointerId) letGo()
    groupDrag.pointer.onPointerUp(event)
    const current = press.current
    if (current.kind === 'idle' || current.pointerId !== event.pointerId) return
    event.stopPropagation()
    const element = event.currentTarget
    const valid = current.version === store.getVersion()
    endBand(event)
    if (!valid || !pageSize) return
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
    groupDrag.pointer.onPointerCancel(event)
    if (press.current.kind !== 'idle' && press.current.pointerId === event.pointerId) endBand(event)
  }

  /** The page lost the capture of a drag or frame without a pointercancel (screen lock, an OS gesture): it ends like a cancel,
   *  so the drag does not stay stuck or follow a pointer it no longer holds (Gemini 14). Captures of the page's children
   *  (grips) end their own drags. */
  const onLostPointerCaptureCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    onPointerCancelCapture(event)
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

  return { band, startBand, capture: { onPointerDownCapture, onPointerMoveCapture, onPointerUpCapture, onPointerCancelCapture, onLostPointerCaptureCapture, onClickCapture } }
}

