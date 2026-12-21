import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import type { EditorStore } from '../core/editorStore'
import { usePageObjects, useSettle } from './carryDrag'
import { clearOfList } from '../core/barPosition'
import type { Bounds } from '../core/images/geometry'
import { groupStyle, shiftGroup, type GroupStyleChange } from '../core/groupEdit'
import { alignDeltas, distributeDeltas, unitDeltas, type AlignEdge, type Delta, type SpreadAxis } from '../core/objectGeometry'
import type { OverlayFont } from '../core/model'
import { selectableItems, selectedIds, selectionUnits, showsGroup, type Selection, type SelectionUnit } from '../core/selection'
import { usePhoneLayout } from './device'
import { FloatingBar } from './FloatingBar'
import { TABBABLE, tabIntoGroupBar } from './groupBarTab'
import { PageMoveButton } from './PageMoveButton'
import { FONT_OPTIONS } from './fontStacks'
import { Icon } from './Icon'
import { stroke, widths } from './shapeChoices'
import { groupName, members, selectionLayer } from './usePageSelection'
import { usePopoverPlace } from './usePopoverPlace'
import { screenRectOf } from '../core/rects'
import { inWindow, onPage, pageRectToScreen, screenRectToPage } from '../core/viewport'
import { t } from '../i18n'

const SIZES = [8, 10, 12, 14, 18, 24, 36]
const MIXED = 'mixed'

const ALIGN: { edge: AlignEdge; path: string }[] = [
  { edge: 'left', path: 'M4 3v18M8 7h10M8 13h6M8 19h12' },
  { edge: 'center', path: 'M12 3v18M6 7h12M8 13h8M5 19h14' },
  { edge: 'right', path: 'M20 3v18M6 7h10M10 13h6M4 19h12' },
  { edge: 'top', path: 'M3 4h18M7 8v10M13 8v6M19 8v12' },
  { edge: 'bottom', path: 'M3 20h18M7 6v10M13 10v6M19 4v12' },
]
const SPREAD: { axis: SpreadAxis; path: string }[] = [
  { axis: 'horizontal', path: 'M3 4v16M21 4v16M9 8h2v8H9zM14 8h2v8h-2z' },
  { axis: 'vertical', path: 'M4 3h16M4 21h16M8 9v2h8V9zM8 14v2h8v-2z' },
]

const Glyph = ({ path }: { path: string }) => <svg className="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>

/** The `translate` a drag gives an element, in pixels. */
function dragOffset(element: HTMLElement | null): { x: number; y: number } {
  const [x = '0', y = '0'] = element?.style.translate.split(/\s+/).filter(Boolean) ?? []
  return { x: parseFloat(x) || 0, y: parseFloat(y) || 0 }
}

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
function BarPopover({ label, tip, icon, open, onOpen, onShown, clearOf, children }: {
  label: string
  tip: string
  icon: ReactNode
  open: boolean
  onOpen: (open: boolean) => void
  /** Called once the list stands, with the list. */
  onShown?: (list: HTMLElement) => void
  /** The group the bar floats at: the list opens on the bar's other side, so it covers none of the chosen ones. */
  clearOf?: RefObject<HTMLElement | null>
  children: ReactNode
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const popover = usePopoverPlace(open, clearOf)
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
export function GroupFrame({ page, pageId, pageSize, zoom, selection, store, picking, onDone }: {
  page: RefObject<HTMLDivElement | null>
  pageId: string
  pageSize: Bounds
  zoom: number
  selection: Selection
  store: EditorStore
  /** „Auswählen“ runs on this page. */
  picking: boolean
  onDone: () => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const [popover, setPopover] = useState(false)
  const phone = usePhoneLayout()
  const layer = selectionLayer(store, selection)
  const objects = usePageObjects(), settle = useSettle()
  const ids = selectedIds(selection)
  const key = ids.join(' ')
  const onThisPage = picking || selectableItems(store.state.overlays, store.state.redactions).some(item => item.id === ids[0] && item.pageId === pageId)
  const shown = onThisPage && (picking || showsGroup(selection, store.state.overlays))
  // What the person counts: a drawing of several strokes is one (T27.7).
  const units: SelectionUnit[] = layer === 'overlay' ? selectionUnits(store.state.overlays, ids) : ids.map(id => ({ key: id, ids: [id] }))

  /** Where each unit stands on screen without a running drag: a drawing by the outline of its strokes, anything else as drawn.
   *  While the group is dragged its members and the frame carry the same `translate` (usePageSelection); the frame adds its own. */
  const unitRects = (element: HTMLElement) => {
    const origin = element.getBoundingClientRect()
    const { x, y } = dragOffset(frame.current)
    return units.flatMap(unit => {
      if (!unit.box) return members(element, [unit.key]).map(member => {
        const r = member.getBoundingClientRect()
        return { key: unit.key, rect: new DOMRect(r.left - x, r.top - y, r.width, r.height) }
      })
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
    // A drawing reached by Tab keeps the focus where it is in the order of the page (PageView's .ink-focus).
    if (focused?.matches('.ink-focus')) return
    if (!focused || focused === document.body || page.current?.contains(focused)) frame.current.focus({ preventScroll: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a changed group takes the focus
  }, [key, shown, picking, page])

  if (!shown) return null
  const overlays = store.state.overlays.filter(overlay => ids.includes(overlay.id))
  const style = layer === 'overlay' ? groupStyle(overlays) : { kind: 'none' as const }
  const removeAll = () => settle(objects.remove(ids))
  const duplicate = () => settle(objects.duplicate(ids))
  const restyle = (change: GroupStyleChange) => objects.restyle(ids, change)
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
  const inBar = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return
    const items = [...bar.current?.querySelectorAll<HTMLElement>(TABBABLE) ?? []]
    // A drawing alone goes back to its own place in the page's order (PageView's .ink-focus), anything else to the frame.
    const drawing = units.length === 1 && units[0].box ? page.current?.querySelector<HTMLElement>(`.ink-focus[data-ink-of="${CSS.escape(units[0].key)}"]`) : null
    const back = drawing ?? frame.current
    if (event.shiftKey && document.activeElement === items[0] && ids.length) { event.preventDefault(); back?.focus({ preventScroll: true }); return }
    if (!event.shiftKey && document.activeElement === items.at(-1) && ids.length && back) {
      // On past the bar: to what follows the frame, or the drawing it came from, on the page.
      const order = [...document.querySelectorAll<HTMLElement>(TABBABLE)].filter(element => element.offsetParent !== null && !bar.current?.contains(element))
      const next = order[order.indexOf(back) + 1]
      if (next) { event.preventDefault(); next.focus() }
    }
  }
  const count = units.length
  const text = t.objects.group
  const canArrange = layer === 'overlay' && count > 1
  /** In the phone's list the fields carry their word; in the bar they stand beside the count. */
  const field = (word: string, control: ReactNode) => phone ? <label className="group-field"><span>{word}</span>{control}</label> : control
  const formatting = <>
    {style.kind === 'text' && <>
      {field(text.font, <select aria-label={text.fontAll} value={style.font} onChange={event => restyle({ font: event.target.value as OverlayFont })}>
        {style.font === MIXED && <option value={MIXED} disabled>{text.fontMixed}</option>}
        {FONT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>)}
      {field(text.size, <select aria-label={text.sizeAll} value={style.fontSize} onChange={event => restyle({ fontSize: Number(event.target.value) })}>
        {style.fontSize === MIXED && <option value={MIXED} disabled>{text.sizeMixed}</option>}
        {[...new Set([...SIZES, ...(style.fontSize === MIXED ? [] : [style.fontSize])])].sort((a, b) => a - b)
          .map(size => <option key={size} value={size}>{size} pt</option>)}
      </select>)}
    </>}
    {style.kind === 'shape' && <>
      {field(text.stroke, <select aria-label={text.strokeAll} value={style.strokeColor === MIXED ? MIXED : style.strokeColor ?? 'none'}
        onChange={event => restyle({ strokeColor: event.target.value === 'none' ? null : event.target.value })}>
        {style.strokeColor === MIXED && <option value={MIXED} disabled>{text.strokeMixed}</option>}
        {stroke().map(choice => <option key={choice.label} value={choice.value ?? 'none'}>{choice.label}</option>)}
      </select>)}
      {field(text.width, <select aria-label={text.widthAll} value={style.strokeWidth} onChange={event => restyle({ strokeWidth: Number(event.target.value) })}>
        {style.strokeWidth === MIXED && <option value={MIXED} disabled>{text.widthMixed}</option>}
        {widths(false).map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
      </select>)}
    </>}
  </>
  // Each choice says what it does in words, not only as an icon (T27.7).
  const arranging = canArrange && <>
    {ALIGN.map(({ edge, path }) => <button key={edge} type="button" className="group-choice"
      onClick={() => arrange(alignDeltas(placed(), edge))}><Glyph path={path} />{text.align[edge]}</button>)}
    {SPREAD.map(({ axis, path }) => <button key={axis} type="button" className="group-choice" disabled={count < 3}
      aria-describedby={count < 3 ? 'group-spread-hint' : undefined} onClick={() => arrange(distributeDeltas(placed(), axis))}><Glyph path={path} />{text.spread[axis]}</button>)}
    {count < 3 && <small id="group-spread-hint" className="group-hint">{text.spreadHint}</small>}
  </>
  const carry = count > 0 && <PageMoveButton ids={ids} />
  const remove = count > 0 && <button type="button" aria-label={text.delete} data-tip={text.deleteTip} onClick={removeAll}><Icon name="trash" size={18} /></button>
  const done = picking && <button type="button" className="group-done" onClick={onDone}>{text.done}</button>
  return <>
    <div ref={frame} className="group-frame" tabIndex={count ? 0 : -1} role="group" aria-label={groupName(count, layer)} hidden={!count}
      aria-description={text.keys}
      onKeyDown={tabIntoGroupBar} />
    <FloatingBar anchor={count ? frame : page} barRef={bar} className="minibar group-bar" label={text.actions} dock onKeyDown={inBar}>
      <span className="group-count">{picking && !count ? text.tapToPick : text.chosen(count)}</span>
      {phone ? <>
        {/* Phones: one row like the text bar; formatting, arranging and copying wait in „Mehr“. */}
        {layer === 'overlay' && count > 0 && <BarPopover label={text.more} tip={text.moreTip} icon={<Icon name="more" size={18} />} open={popover} onOpen={setPopover}
          onShown={list => keepInSight(frame.current, list)}>
          {formatting}
          {arranging}
          <button type="button" className="group-choice" aria-label={text.duplicate} onClick={duplicate}><Icon name="layers" size={18} />{text.duplicateShort}</button>
        </BarPopover>}
        {carry}
        {remove}
        {done}
      </> : <>
        {formatting}
        {canArrange && <BarPopover label={text.arrange} tip={text.arrange} icon={<Glyph path={ALIGN[0].path} />} open={popover} onOpen={setPopover} clearOf={frame}>
          {arranging}
        </BarPopover>}
        {layer === 'overlay' && count > 0 && <button type="button" aria-label={text.duplicate} data-tip={text.duplicateShort} onClick={duplicate}><Icon name="layers" size={18} /></button>}
        {carry}
        {remove}
        {done}
      </>}
    </FloatingBar>
  </>
}
