import { useEffect, useRef, useState } from 'react'
import { ObjectDrag, sameScene, type GestureScene, type GestureStep, type PointerSample } from '../core/objectDrag'
import { pressReaches } from '../core/keyOwner'
import { carryBox } from '../core/pageCarry'
import { CarryDrag, measuredBoxes, pageElementOf, usePageCarry } from './carryDrag'
import { pressOf } from './focusPlace'

/** The objects a drag carries along when it ends over another page (T31.2); whether they may go, the actions decide. */
export type Carried = readonly string[]

export interface ObjectDragOptions<Data, Result> {
  /** The object whose own presses (on it or its grips) may start this drag; null: the caller decided (a member of a group). */
  id: string | null
  scene: () => GestureScene
  /** What a step changes: the views' part. */
  next: (step: GestureStep<Data>) => Result
  commit: (result: Result, step: GestureStep<Data>) => void
  /** What goes onto another page when the drag ends over one (null for a resize or a turn). */
  carry?: (data: Data) => Carried | null
  /** Let go without passing the threshold: nothing moved. */
  click?: (data: Data) => void
  /** The running result for a preview the view draws itself (a group moves its members' elements); null when it ends. */
  preview?: (result: Result | null) => void
}

/**
 * The one drag mechanism for page objects and groups (T32.1, core/objectDrag.ts): pointer capture, the threshold, scrolling
 * along at the window edge, the rules that cancel it and the drop on another page. A preview while it runs, one commit at the end.
 */
export function useObjectDrag<Data, Result>({ id, scene, next, commit, carry, click, preview: draw }: ObjectDragOptions<Data, Result>) {
  const [drag] = useState(() => new ObjectDrag<Data>())
  const [carryDrag] = useState(() => new CarryDrag())
  const carried = useRef<Carried | null>(null)
  const pageCarry = usePageCarry()
  const [preview, setPreview] = useState<{ result: Result; scene: GestureScene } | null>(null)
  const stop = () => {
    drag.cancel()
    carryDrag.cancel()
    setPreview(null)
    draw?.(null)
  }
  const begin = (event: React.PointerEvent<HTMLElement>, data: Data) => {
    if (!event.isPrimary || event.button !== 0) return false
    const now = scene()
    if (id !== null && !pressReaches(pressOf(event, { tool: now.tool }), id)) return false
    if (!drag.press(sampleOf(event), now, data)) return false
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const ids = pageCarry ? carry?.(data) ?? null : null
    carried.current = ids && pageCarry?.objects.canChangePage(ids) ? ids : null
    const layer = carried.current && pageCarry?.objects.layerOf(carried.current)
    if (pageCarry && carried.current && layer) {
      const measured = measuredBoxes(pageCarry.store, carried.current, now.zoom)
      const source = event.currentTarget.matches('.page') ? event.currentTarget : pageElementOf(event.currentTarget)
      carryDrag.begin(source, carryBox(pageCarry.store.state, carried.current, layer, measured), now.zoom, event.clientX, event.clientY, measured)
    }
    return true
  }
  useEffect(() => () => carryDrag.cancel(), [carryDrag])
  const ours = (event: React.PointerEvent) => drag.state.kind !== 'ready' && drag.state.press.start.pointerId === event.pointerId
  const onPointerMove = (event: React.PointerEvent) => {
    if (!ours(event)) return
    event.stopPropagation()
    const moved = drag.move(sampleOf(event), scene(), carryDrag.scrolled())
    if (moved.kind === 'cancel') { stop(); return }
    if (moved.kind !== 'preview') return
    const result = next(moved.step)
    setPreview({ result, scene: moved.step.scene })
    draw?.(result)
    carryDrag.move(event.clientX, event.clientY)
    drag.over(carryDrag.overPage())
  }
  const onPointerUp = (event: React.PointerEvent) => {
    if (!ours(event)) return
    event.stopPropagation()
    const scrolled = carryDrag.scrolled(), drop = carryDrag.end(event.clientX, event.clientY), what = carried.current
    drag.over(drop?.pageIndex ?? null)
    const end = drag.release(sampleOf(event), scene(), scrolled)
    stop()
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    if (end.kind === 'click') click?.(end.data)
    if (end.kind === 'carry' && drop && what && pageCarry?.carry(what, end.pageIndex, { at: drop.at, measured: drop.measured })) return
    if (end.kind === 'commit' || end.kind === 'carry') commit(next(end.step), end.step)
  }
  const onPointerCancel = (event: React.PointerEvent) => { if (ours(event)) stop() }
  return {
    /** The running drag's result, unless the scene has moved on. */
    shown: preview && sameScene(preview.scene, scene()) ? preview.result : null,
    begin,
    cancel: stop,
    pointer: { onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture: onPointerCancel },
  }
}

const sampleOf = (event: React.PointerEvent): PointerSample =>
  ({ pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, shiftKey: event.shiftKey })
