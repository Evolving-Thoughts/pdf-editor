import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import type { EditorStore } from '../core/editorStore'
import { usePendingRedactions } from './pendingRedactionsContext'
import { clearOfList } from '../core/barPosition'
import type { Bounds } from '../core/images/geometry'
import {
  alignDeltas, distributeDeltas, duplicateGroup, groupStyle, removeGroup, restyleGroup, shiftGroup, unitDeltas,
  type AlignEdge, type Delta, type GroupStyleChange, type SpreadAxis,
} from '../core/groupEdit'
import type { OverlayFont } from '../core/model'
import { selectableItems, selectedIds, selectIds, selectionUnits, showsGroup, type Selection, type SelectionUnit } from '../core/selection'
import { usePhoneLayout } from './device'
import { FloatingBar } from './FloatingBar'
import { FONT_OPTIONS } from './fontStacks'
import { Icon } from './Icon'
import { STROKE, widths } from './shapeChoices'
import { groupName, members, selectionLayer } from './usePageSelection'
import { usePopoverPlace } from './usePopoverPlace'
import { screenRectOf } from '../core/rects'
import { inWindow, onPage, pageRectToScreen, screenRectToPage } from '../core/viewport'

const TABBABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
const SIZES = [8, 10, 12, 14, 18, 24, 36]
const MIXED = 'mixed'

const ALIGN: { edge: AlignEdge; label: string; path: string }[] = [
  { edge: 'left', label: 'Links ausrichten', path: 'M4 3v18M8 7h10M8 13h6M8 19h12' },
  { edge: 'center', label: 'Mittig ausrichten', path: 'M12 3v18M6 7h12M8 13h8M5 19h14' },
  { edge: 'right', label: 'Rechts ausrichten', path: 'M20 3v18M6 7h10M10 13h6M4 19h12' },
  { edge: 'top', label: 'Oben ausrichten', path: 'M3 4h18M7 8v10M13 8v6M19 8v12' },
  { edge: 'bottom', label: 'Unten ausrichten', path: 'M3 20h18M7 6v10M13 10v6M19 4v12' },
]
const SPREAD: { axis: SpreadAxis; label: string; path: string }[] = [
  { axis: 'horizontal', label: 'Waagerecht gleichmäßig verteilen', path: 'M3 4v16M21 4v16M9 8h2v8H9zM14 8h2v8h-2z' },
  { axis: 'vertical', label: 'Senkrecht gleichmäßig verteilen', path: 'M4 3h16M4 21h16M8 9v2h8V9zM8 14v2h8v-2z' },
]

const Glyph = ({ path }: { path: string }) => <svg className="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>

const CHOICES = 'button:not(:disabled), select'
/** Phones (T28.6): „Mehr für die Auswahl“ covers the lower part of the screen; the page moves the chosen ones above it. Where the
 *  page cannot scroll that far, the list gets shorter (it scrolls itself), down to three rows. */
function keepInSight(frame: HTMLElement | null, list: HTMLElement) {
  const pages = frame?.closest<HTMLElement>('.pages')
  if (!frame || !pages) return
  const room = { top: pages.getBoundingClientRect().top + 8, bottom: list.getBoundingClientRect().top - 8 }
  const box = frame.getBoundingClientRect()
  const by = clearOfList(box, room, { top: pages.scrollTop, max: pages.scrollHeight - pages.clientHeight })
  const left = box.bottom - by - room.bottom
  if (left > 0) list.style.maxHeight = `${Math.max(3 * 46 + 8, list.getBoundingClientRect().height - left)}px`
  if (Math.abs(by) >= 1) pages.scrollBy({ top: by, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}
/** A button of the group bar that opens a short list with words (T27.7): arrows walk it, Tab goes through, Esc back to the button. */
function BarPopover({ label, tip, icon, open, onOpen, onShown, children }: {
  label: string
  tip: string
  icon: ReactNode
  open: boolean
  onOpen: (open: boolean) => void
  /** Called once the list stands, with the list. */
  onShown?: (list: HTMLElement) => void
  children: ReactNode
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const popover = usePopoverPlace(open)
  const shown = useRef(onShown)
  useLayoutEffect(() => { shown.current = onShown })
  useEffect(() => {
    if (!open || !popover.current) return
    popover.current.querySelector<HTMLElement>(CHOICES)?.focus({ preventScroll: true })
    shown.current?.(popover.current)
  }, [open, popover])
  return <div className="group-pop">
    <button ref={trigger} type="button" aria-haspopup="true" aria-expanded={open} aria-label={label} data-tip={tip} onClick={() => onOpen(!open)}
      onKeyDown={event => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); onOpen(true) } }}>{icon}</button>
    {open && <div ref={popover} role="group" aria-label={label} className="group-popover"
      onBlur={event => {
        const next = event.relatedTarget
        if (next instanceof Node && !event.currentTarget.parentElement?.contains(next)) onOpen(false)
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onOpen(false); trigger.current?.focus(); return }
        if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || event.target instanceof HTMLSelectElement) return
        const items = [...popover.current?.querySelectorAll<HTMLElement>(CHOICES) ?? []]
        const index = items.indexOf(document.activeElement as HTMLElement)
        event.preventDefault()
        items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
      }}>{children}</div>}
  </div>
}

/**
 * The frame around a group on its page and the bar for all of them (T26.16). Tab goes from the frame into the bar and on.
 * While picking on touch („Auswählen“) the bar stands with any number chosen, and „Fertig“ ends it.
 */
export function GroupFrame({ page, pageId, pageSize, zoom, selection, store, onSelection, picking, onDone }: {
  page: RefObject<HTMLDivElement | null>
  pageId: string
  pageSize: Bounds
  zoom: number
  selection: Selection
  store: EditorStore
  onSelection: (selection: Selection) => void
  /** „Auswählen“ runs on this page. */
  picking: boolean
  onDone: () => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const [popover, setPopover] = useState(false)
  const phone = usePhoneLayout()
  const layer = selectionLayer(store, selection)
  const pending = usePendingRedactions()
  const ids = selectedIds(selection)
  const key = ids.join(' ')
  const onThisPage = picking || selectableItems(store.state.overlays, store.state.redactions).some(item => item.id === ids[0] && item.pageId === pageId)
  const shown = onThisPage && (picking || showsGroup(selection, store.state.overlays))
  // What the person counts: a drawing of several strokes is one (T27.7).
  const units: SelectionUnit[] = layer === 'overlay' ? selectionUnits(store.state.overlays, ids) : ids.map(id => ({ key: id, ids: [id] }))

  /** Where each unit stands on screen: a drawing by the outline of its strokes, anything else as drawn. */
  const unitRects = (element: HTMLElement) => {
    const origin = element.getBoundingClientRect()
    return units.flatMap(unit => {
      if (!unit.box) return members(element, [unit.key]).map(member => ({ key: unit.key, rect: member.getBoundingClientRect() }))
      const box = inWindow(pageRectToScreen(unit.box, pageSize.height, zoom), screenRectOf(origin))
      return [{ key: unit.key, rect: new DOMRect(box.left, box.top, box.right - box.left, box.bottom - box.top) }]
    })
  }

  // The frame follows its members with every render (moves, zoom, undo); it is placed by hand, like the floating bars.
  useLayoutEffect(() => {
    const element = page.current, own = frame.current
    if (!element || !own || !shown) return
    const origin = element.getBoundingClientRect()
    const rects = unitRects(element).map(({ rect }) => rect)
    own.hidden = !rects.length
    if (!rects.length) return
    const left = Math.min(...rects.map(r => r.left)) - origin.left, top = Math.min(...rects.map(r => r.top)) - origin.top
    Object.assign(own.style, {
      left: `${left - 4}px`, top: `${top - 4}px`,
      width: `${Math.max(...rects.map(r => r.right)) - origin.left - left + 8}px`, height: `${Math.max(...rects.map(r => r.bottom)) - origin.top - top + 8}px`,
    })
  })
  // A new group takes the focus from the page (or nowhere), so the arrow keys and Tab go to it right away; a finger picking needs none.
  useEffect(() => {
    const focused = document.activeElement
    if (!shown || !ids.length || picking || !frame.current) return
    if (!focused || focused === document.body || page.current?.contains(focused)) frame.current.focus({ preventScroll: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a changed group takes the focus
  }, [key, shown, picking, page])

  if (!shown) return null
  const overlays = store.state.overlays.filter(overlay => ids.includes(overlay.id))
  const style = layer === 'overlay' ? groupStyle(overlays) : { kind: 'none' as const }
  const removeAll = () => {
    if (layer === 'redaction') pending.remove(ids)
    else store.dispatch(removeGroup(store.state.overlays, ids))
    onSelection(selectIds([]))
  }
  const duplicate = () => {
    const { command, ids: copies } = duplicateGroup(store.state.overlays, ids, pageSize)
    store.dispatch(command)
    onSelection(selectIds(copies))
  }
  const restyle = (change: GroupStyleChange) => {
    const command = restyleGroup(store.state.overlays, ids, change)
    if (command) store.dispatch(command)
  }
  /** Where the members stand on the page, in page points (y upwards), as drawn. */
  const placed = () => {
    const element = page.current
    if (!element) return []
    const origin = element.getBoundingClientRect()
    return unitRects(element).map(({ key, rect: box }) =>
      ({ id: key, box: screenRectToPage(onPage(screenRectOf(box), screenRectOf(origin)), pageSize.height, zoom) }))
  }
  const arrange = (deltas: Delta[]) => {
    const command = shiftGroup(store.state.overlays, unitDeltas(deltas, units), pageSize)
    if (command) store.dispatch(command)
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
    if (event.shiftKey && document.activeElement === items[0] && ids.length) { event.preventDefault(); frame.current?.focus({ preventScroll: true }); return }
    if (!event.shiftKey && document.activeElement === items.at(-1) && ids.length) {
      // On past the bar: to what follows the group's frame on the page.
      const order = [...document.querySelectorAll<HTMLElement>(TABBABLE)].filter(element => element.offsetParent !== null && !bar.current?.contains(element))
      const next = order[order.indexOf(frame.current!) + 1]
      if (next) { event.preventDefault(); next.focus() }
    }
  }
  const count = units.length
  const canArrange = layer === 'overlay' && count > 1
  /** In the phone's list the fields carry their word; in the bar they stand beside the count. */
  const field = (word: string, control: ReactNode) => phone ? <label className="group-field"><span>{word}</span>{control}</label> : control
  const formatting = <>
    {style.kind === 'text' && <>
      {field('Schriftart', <select aria-label="Schriftart für alle" value={style.font} onChange={event => restyle({ font: event.target.value as OverlayFont })}>
        {style.font === MIXED && <option value={MIXED} disabled>Verschiedene Schriften</option>}
        {FONT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>)}
      {field('Schriftgröße', <select aria-label="Schriftgröße für alle" value={style.fontSize} onChange={event => restyle({ fontSize: Number(event.target.value) })}>
        {style.fontSize === MIXED && <option value={MIXED} disabled>Verschiedene Größen</option>}
        {[...new Set([...SIZES, ...(style.fontSize === MIXED ? [] : [style.fontSize])])].sort((a, b) => a - b)
          .map(size => <option key={size} value={size}>{size} pt</option>)}
      </select>)}
    </>}
    {style.kind === 'shape' && <>
      {field('Konturfarbe', <select aria-label="Konturfarbe für alle" value={style.strokeColor === MIXED ? MIXED : style.strokeColor ?? 'none'}
        onChange={event => restyle({ strokeColor: event.target.value === 'none' ? null : event.target.value })}>
        {style.strokeColor === MIXED && <option value={MIXED} disabled>Verschiedene Farben</option>}
        {STROKE.map(choice => <option key={choice.label} value={choice.value ?? 'none'}>{choice.label}</option>)}
      </select>)}
      {field('Strichstärke', <select aria-label="Strichstärke für alle" value={style.strokeWidth} onChange={event => restyle({ strokeWidth: Number(event.target.value) })}>
        {style.strokeWidth === MIXED && <option value={MIXED} disabled>Verschiedene Stärken</option>}
        {widths(false).map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
      </select>)}
    </>}
  </>
  // Each choice says what it does in words, not only as an icon (T27.7).
  const arranging = canArrange && <>
    {ALIGN.map(({ edge, label, path }) => <button key={edge} type="button" className="group-choice"
      onClick={() => arrange(alignDeltas(placed(), edge))}><Glyph path={path} />{label}</button>)}
    {SPREAD.map(({ axis, label, path }) => <button key={axis} type="button" className="group-choice" disabled={count < 3}
      aria-describedby={count < 3 ? 'group-spread-hint' : undefined} onClick={() => arrange(distributeDeltas(placed(), axis))}><Glyph path={path} />{label}</button>)}
    {count < 3 && <small id="group-spread-hint" className="group-hint">Verteilen geht ab drei.</small>}
  </>
  const remove = count > 0 && <button type="button" aria-label="Auswahl löschen" data-tip="Löschen (Entf)" onClick={removeAll}><Icon name="trash" size={18} /></button>
  const done = picking && <button type="button" className="group-done" onClick={onDone}>Fertig</button>
  return <>
    <div ref={frame} className="group-frame" tabIndex={count ? 0 : -1} role="group" aria-label={groupName(count, layer)} hidden={!count}
      aria-description="Pfeiltasten verschieben alle, Umschalt mit Pfeil in großen Schritten, Entf löscht, Tab führt zu den Aktionen"
      onKeyDown={toBar} />
    <FloatingBar anchor={count ? frame : page} barRef={bar} className="minibar group-bar" label="Aktionen für die Auswahl" dock onKeyDown={inBar}>
      <span className="group-count">{picking && !count ? 'Antippen zum Auswählen' : `${count} gewählt`}</span>
      {phone ? <>
        {/* Phones: one row like the text bar; formatting, arranging and copying wait in „Mehr“. */}
        {layer === 'overlay' && count > 0 && <BarPopover label="Mehr für die Auswahl" tip="Mehr" icon={<Icon name="more" size={18} />} open={popover} onOpen={setPopover}
          onShown={list => keepInSight(frame.current, list)}>
          {formatting}
          {arranging}
          <button type="button" className="group-choice" aria-label="Auswahl duplizieren" onClick={duplicate}><Icon name="layers" size={18} />Duplizieren</button>
        </BarPopover>}
        {remove}
        {done}
      </> : <>
        {formatting}
        {canArrange && <BarPopover label="Ausrichten und verteilen" tip="Ausrichten und verteilen" icon={<Glyph path={ALIGN[0].path} />} open={popover} onOpen={setPopover}>
          {arranging}
        </BarPopover>}
        {layer === 'overlay' && count > 0 && <button type="button" aria-label="Auswahl duplizieren" data-tip="Duplizieren" onClick={duplicate}><Icon name="layers" size={18} /></button>}
        {remove}
        {done}
      </>}
    </FloatingBar>
  </>
}
