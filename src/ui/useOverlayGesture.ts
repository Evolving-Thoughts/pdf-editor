import { useEffect, useRef, useState } from 'react'
import { PointerGesture, sameScene, type GestureScene, type GestureStep } from '../core/overlayGesture'
import { carryBox } from '../core/pageCarry'
import { CarryDrag, measuredBoxes, pageElementOf, usePageCarry, type CarryLayer } from './carryDrag'

/** The objects a drag carries along when it ends over another page (T31.2). */
export interface Carried { ids: readonly string[]; layer: CarryLayer }

/** Connects a pointer drag to an overlay view: a preview while it runs, one commit at the end. `carry`: what goes onto another
 *  page when the drag ends over one (null for a resize or a turn). */
export function useOverlayGesture<Data, Result>(
  scene: () => GestureScene,
  next: (step: GestureStep<Data>) => Result,
  commit: (result: Result) => void,
  carry?: (data: Data) => Carried | null,
) {
  const [gesture] = useState(() => new PointerGesture<Data>())
  const [drag] = useState(() => new CarryDrag())
  const carried = useRef<Carried | null>(null)
  const pageCarry = usePageCarry()
  const [preview, setPreview] = useState<{ result: Result; scene: GestureScene } | null>(null)
  const cancel = () => {
    gesture.cancel()
    drag.cancel()
    setPreview(null)
  }
  const begin = (event: React.PointerEvent<HTMLElement>, data: Data) => {
    if (!event.isPrimary || event.button !== 0 || !gesture.begin(event, scene(), data)) return false
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    carried.current = pageCarry ? carry?.(data) ?? null : null
    if (pageCarry && carried.current) {
      const { ids, layer } = carried.current, zoom = scene().zoom, measured = measuredBoxes(pageCarry.store, ids, zoom)
      drag.begin(pageElementOf(event.currentTarget), carryBox(pageCarry.store.state, ids, layer, measured), zoom, event.clientX, event.clientY, measured)
    }
    return true
  }
  useEffect(() => () => drag.cancel(), [drag])
  /** The pointer as if the page had not scrolled under it: scrolling along at the window edge moves the object too. */
  const sample = (event: React.PointerEvent) =>
    ({ pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY + drag.scrolled(), shiftKey: event.shiftKey })
  const onPointerMove = (event: React.PointerEvent) => {
    const step = gesture.step(sample(event), scene())
    if (!step) return
    event.stopPropagation()
    if (step.valid) { setPreview({ result: next(step), scene: step.scene }); drag.move(event.clientX, event.clientY) }
    else cancel()
  }
  const onPointerUp = (event: React.PointerEvent) => {
    const step = gesture.step(sample(event), scene())
    if (!step) return
    event.stopPropagation()
    const result = next(step)
    const drop = drag.end(event.clientX, event.clientY), what = carried.current
    cancel()
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    if (!step.valid) return
    if (drop && what && pageCarry?.carry(what.ids, what.layer, drop.pageIndex, { at: drop.at, measured: drop.measured })) return
    commit(result)
  }
  return {
    /** The running gesture's result, unless the scene has moved on. */
    shown: preview && sameScene(preview.scene, scene()) ? preview.result : null,
    begin,
    cancel,
    pointer: { onPointerMove, onPointerUp, onPointerCancel: cancel, onLostPointerCapture: cancel },
  }
}
