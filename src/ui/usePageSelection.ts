import { useRef, useState, type PointerEvent, type RefObject } from 'react'
import type { EditorStore } from '../core/editorStore'
import type { Bounds } from '../core/images/geometry'
import { groupStep, moveGroup, moveRedactionGroup, redactionGroupStep, type Step } from '../core/groupEdit'
import {
  bandHits, isSelected, selectableItems, selectedIds, selectIds, toggleSelected, type Selection, type SelectionLayer,
} from '../core/selection'
import type { Tool } from './tools'

/** Everything on a page that can be selected carries its id in one of these. */
const ITEM = '[data-textbox-id], [data-image-id], [data-shape-id], .comment-pin[data-comment-id], [data-redaction-id]'
const ID_ATTRIBUTES = ['data-textbox-id', 'data-image-id', 'data-shape-id', 'data-comment-id', 'data-redaction-id']
const itemId = (element: Element) => ID_ATTRIBUTES.map(name => element.getAttribute(name)).find(id => id !== null) ?? null
const DRAG_START_PX = 3

/** What a group is called, for the screen reader and the frame (one string each, for a later translation layer). */
export function groupName(count: number, layer: SelectionLayer): string {
  return layer === 'redaction' ? `${count} Schwärzungsbereiche gewählt` : `${count} Ergänzungen gewählt`
}

/** The layer of a group, read from the store: pending areas are their own layer. */
export function selectionLayer(store: EditorStore, selection: Selection): SelectionLayer {
  const first = selectedIds(selection)[0]
  return first && (store.state.redactions ?? []).some(mark => mark.id === first) ? 'redaction' : 'overlay'
}

export const members = (page: HTMLElement, ids: readonly string[]) =>
  [...page.querySelectorAll<HTMLElement>(ITEM)].filter(element => { const id = itemId(element); return id !== null && ids.includes(id) })

/** A running press on a page: a group being dragged, or a frame being drawn over free paper. */
type PagePress =
  | { kind: 'idle' }
  | { kind: 'group'; pointerId: number; x: number; y: number; member: string; ids: readonly string[]; layer: SelectionLayer; version: number; zoom: number; moved: boolean; step: Step }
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
}

/**
 * Shift-click adds or takes away, a drag on a member of a group moves the whole group as one step, and a frame drawn on free
 * paper (mouse and pen) selects what it touches (T26.16). Runs in the capture phase, before the views pick one thing.
 */
export function usePageSelection({ page, pageId, pageSize, zoom, tool, readOnly, store, selection, onSelection, onSelect }: Options) {
  const press = useRef<PagePress>({ kind: 'idle' })
  const [band, setBand] = useState<{ left: number; top: number; width: number; height: number } | null>(null)
  const selecting = !readOnly && (tool === 'select' || tool === 'redact')
  const lookup = (id: string) => selectableItems(store.state.overlays, store.state.redactions).find(item => item.id === id)

  const shift = (step: Step) => {
    const element = page.current
    if (!element || press.current.kind !== 'group') return
    const translate = step.dx || step.dy ? `${step.dx * zoom}px ${-step.dy * zoom}px` : ''
    for (const member of [...members(element, press.current.ids), ...element.querySelectorAll<HTMLElement>('.group-frame')]) member.style.translate = translate
  }
  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    shift({ dx: 0, dy: 0 })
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
    if (event.shiftKey) {
      event.preventDefault(); event.stopPropagation()
      onSelection(toggleSelected(selection, id, lookup))
      return
    }
    if (selection.kind !== 'many' || !isSelected(selection, id)) return
    event.preventDefault(); event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    press.current = {
      kind: 'group', pointerId: event.pointerId, x: event.clientX, y: event.clientY, member: id, ids: selection.ids,
      layer: lookup(id)!.layer, version: store.getVersion(), zoom, moved: false, step: { dx: 0, dy: 0 },
    }
  }

  const onPointerMoveCapture = (event: PointerEvent<HTMLDivElement>) => {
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
    const wanted = { dx: (event.clientX - current.x) / zoom, dy: (current.y - event.clientY) / zoom }
    const step = current.layer === 'redaction' ? redactionGroupStep(store.state, current.ids, wanted, pageSize)
      : groupStep(store.state.overlays, current.ids, wanted, pageSize)
    press.current = { ...current, moved: true, step }
    shift(step)
  }

  const onPointerUpCapture = (event: PointerEvent<HTMLDivElement>) => {
    const current = press.current
    if (current.kind === 'idle' || current.pointerId !== event.pointerId) return
    event.stopPropagation()
    const element = event.currentTarget
    const valid = current.version === store.getVersion()
    end(event)
    if (!valid || !pageSize) return
    if (current.kind === 'group') {
      // A press without moving picks that one out of the group.
      if (!current.moved) { onSelect(current.member); return }
      const command = current.layer === 'redaction' ? moveRedactionGroup(store.state, current.ids, current.step, pageSize)
        : moveGroup(store.state.overlays, current.ids, current.step, pageSize)
      if (command) store.dispatch(command)
      return
    }
    const rect = { x: Math.min(current.x, event.clientX), y: Math.min(current.y, event.clientY), width: Math.abs(event.clientX - current.x), height: Math.abs(event.clientY - current.y) }
    if (rect.width < DRAG_START_PX && rect.height < DRAG_START_PX) { onSelect(null); return }
    const placed = [...element.querySelectorAll<HTMLElement>(ITEM)].flatMap(item => {
      const id = itemId(item), known = id ? lookup(id) : undefined
      if (!id || !known || known.pageId !== pageId) return []
      const box = item.getBoundingClientRect()
      return [{ id, layer: known.layer, box: { x: box.left, y: box.top, width: box.width, height: box.height } }]
    })
    // Additions first; only a frame over pending areas alone selects those (the layers never mix).
    const additions = bandHits(placed.filter(item => item.layer === 'overlay'), rect)
    onSelection(selectIds(additions.length ? additions : bandHits(placed.filter(item => item.layer === 'redaction'), rect)))
  }

  const onPointerCancelCapture = (event: PointerEvent<HTMLDivElement>) => {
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

  return { band, startBand, capture: { onPointerDownCapture, onPointerMoveCapture, onPointerUpCapture, onPointerCancelCapture } }
}

