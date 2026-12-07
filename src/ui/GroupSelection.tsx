import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react'
import type { EditorStore } from '../core/editorStore'
import type { Bounds } from '../core/images/geometry'
import { duplicateGroup, removeGroup, removeRedactionGroup } from '../core/groupEdit'
import { selectableItems, selectIds, type Selection } from '../core/selection'
import { FloatingBar } from './FloatingBar'
import { Icon } from './Icon'
import { groupName, members, selectionLayer } from './usePageSelection'

const TABBABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** The frame around a group on its page and the bar for all of them (T26.16). Tab goes from the frame into the bar and on. */
export function GroupFrame({ page, pageId, pageSize, selection, store, onSelection }: {
  page: RefObject<HTMLDivElement | null>
  pageId: string
  pageSize: Bounds
  selection: Selection & { kind: 'many' }
  store: EditorStore
  onSelection: (selection: Selection) => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const layer = selectionLayer(store, selection)
  const ids = selection.ids
  const key = ids.join(' ')
  const onThisPage = selectableItems(store.state.overlays, store.state.redactions).some(item => item.id === selection.anchor && item.pageId === pageId)

  // The frame follows its members with every render (moves, zoom, undo); it is placed by hand, like the floating bars.
  useLayoutEffect(() => {
    const element = page.current, own = frame.current
    if (!element || !own || !onThisPage) return
    const origin = element.getBoundingClientRect()
    const rects = members(element, ids).map(member => member.getBoundingClientRect())
    own.hidden = !rects.length
    if (!rects.length) return
    const left = Math.min(...rects.map(r => r.left)) - origin.left, top = Math.min(...rects.map(r => r.top)) - origin.top
    Object.assign(own.style, {
      left: `${left - 4}px`, top: `${top - 4}px`,
      width: `${Math.max(...rects.map(r => r.right)) - origin.left - left + 8}px`, height: `${Math.max(...rects.map(r => r.bottom)) - origin.top - top + 8}px`,
    })
  })
  // A new group takes the focus from the page (or nowhere), so the arrow keys and Tab go to it right away.
  useEffect(() => {
    const focused = document.activeElement
    if (!onThisPage || !frame.current) return
    if (!focused || focused === document.body || page.current?.contains(focused)) frame.current.focus({ preventScroll: true })
  }, [key, onThisPage, page])

  if (!onThisPage) return null
  const removeAll = () => {
    store.dispatch(layer === 'redaction' ? removeRedactionGroup(store.state, ids) : removeGroup(store.state.overlays, ids))
    onSelection(selectIds([]))
  }
  const duplicate = () => {
    const { command, ids: copies } = duplicateGroup(store.state.overlays, ids, pageSize)
    store.dispatch(command)
    onSelection(selectIds(copies))
  }
  const toBar = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab' || event.shiftKey) return
    const first = bar.current?.querySelector<HTMLElement>(TABBABLE)
    if (!first) return
    event.preventDefault()
    first.focus()
  }
  const inBar = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return
    const items = [...bar.current?.querySelectorAll<HTMLElement>(TABBABLE) ?? []]
    if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); frame.current?.focus({ preventScroll: true }); return }
    if (!event.shiftKey && document.activeElement === items.at(-1)) {
      // On past the bar: to what follows the group's frame on the page.
      const order = [...document.querySelectorAll<HTMLElement>(TABBABLE)].filter(element => element.offsetParent !== null && !bar.current?.contains(element))
      const next = order[order.indexOf(frame.current!) + 1]
      if (next) { event.preventDefault(); next.focus() }
    }
  }
  const name = groupName(ids.length, layer)
  return <>
    <div ref={frame} className="group-frame" tabIndex={0} role="group" aria-label={name}
      aria-description="Pfeiltasten verschieben alle, Umschalt mit Pfeil in großen Schritten, Entf löscht, Tab führt zu den Aktionen"
      onKeyDown={toBar} />
    <FloatingBar anchor={frame} barRef={bar} className="minibar group-bar" label="Aktionen für die Auswahl" dock onKeyDown={inBar}>
      <span className="group-count">{ids.length} gewählt</span>
      {layer === 'overlay' && <button type="button" aria-label="Auswahl duplizieren" data-tip="Duplizieren" onClick={duplicate}><Icon name="layers" size={18} /></button>}
      <button type="button" aria-label="Auswahl löschen" data-tip="Löschen (Entf)" onClick={removeAll}><Icon name="trash" size={18} /></button>
    </FloatingBar>
  </>
}
