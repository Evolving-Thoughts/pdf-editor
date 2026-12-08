import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { SourceRun } from '../core/sourceText/sourceTypes'
import type { SourcePageGeometry } from '../core/pdf/loadPdf'
import type { SearchFragment } from '../core/search'
import { directSelection } from '../core/sourceText/directSelection'
import { touchReach } from '../core/touchTargets'
import type { DirectSelection } from '../core/sourceText/directSelection'
import { Icon } from './Icon'
import { besideText, type StateColumn } from '../core/pageMargin'
import type { PageTextRect, ScreenRect } from '../core/rects'
import { textWidth } from './labelSize'
import { textRectToScreen } from '../core/viewport'

/** Screen pixels a paragraph target on touch should be high at least. */
const TOUCH_TARGET = 44
/** How far, in screen pixels, a hint on hover may stand from its paragraph's first line. */
const HINT_REACH = 48

interface Props {
  runs: SourceRun[]
  size: SourcePageGeometry
  fragments: SearchFragment[]
  selection: DirectSelection | null
  onSelect: (value: DirectSelection) => void
  onReject: (text: string) => void
  /** Blocks with an inline editor model; a click opens it at that point. */
  blocks: ReadonlySet<string>
  /** False while the page's previous analysis is shown and the new one is still being made. */
  fresh?: boolean
  /** Block currently edited inline (drawn by the editor instead). */
  editing?: string
  /** Blocks with an unchecked draft (drawn by a passive editor instead). */
  drafted: ReadonlySet<string>
  /** Paragraphs (by block id) and fragments (by run id) an edit lies on, with a few words why. A click asks for the reason instead of opening them. */
  locked?: ReadonlyMap<string, string>
  onBlock: (id: string, from?: { x: number; y: number }, to?: { x: number; y: number }) => void
  /** The panel shows the locks' labels in the column beside the page (T25.3). */
  lockTagsInMargin?: boolean
  /** Blocks whose state already stands beside them: no hint on hover over it. */
  tagless?: ReadonlySet<string>
  /** That column, in pixels from the page's left edge: the labels on hover stand there instead of over the text. */
  column?: Extract<StateColumn, { kind: 'column' }>
  /** Opened by its key: the first paragraph of the page takes the focus once it is there (`onFocused` says so). */
  focusFirst?: boolean
  onFocused?: () => void
}

export function SourceTextSelection({ runs, size, fragments, selection, onSelect, onReject, blocks, fresh = true, editing, drafted, locked, onBlock, lockTagsInMargin = false, tagless, column, focusFirst = false, onFocused }: Props) {
  const lastUp = useRef<{ x: number; y: number } | undefined>(undefined)
  const mask = useId().replace(/:/g, ''), dragged = useRef(false), layer = useRef<HTMLDivElement>(null), downAt = useRef<{ x: number; y: number } | undefined>(undefined)
  useEffect(() => {
    if (!focusFirst || !fresh) return
    const first = layer.current?.querySelector<HTMLElement>('.source-run-hit[tabindex="0"]')
    if (!first) return
    first.focus()
    onFocused?.()
  }, [focusFirst, fresh, runs, onFocused])
  const transform = size.sourceTransform
  const horizontal = Math.abs(transform[0] - 1) < 1e-8 && Math.abs(transform[1]) < 1e-8 && Math.abs(transform[2]) < 1e-8 && Math.abs(transform[3] + 1) < 1e-8
  const position = (run: SourceRun) => ({ x: run.x + transform[4], y: -run.baseline + transform[5] })
  const percent = (x: number, axis = 'x') => `${x / (axis === 'x' ? size.width : size.height) * 100}%`
  // Screen pixels per page unit, to know whether a lock label fits in the margin right of its paragraph.
  const [scale, setScale] = useState(1)
  useLayoutEffect(() => {
    const element = layer.current
    if (!element) return
    const measure = () => setScale(element.clientWidth / size.width || 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [size.width])
  /** A label at a paragraph never lies on text: in the column beside the page when there is one; else a lock label right of
   * the paragraph's first line when the paper has room there (or not at all: the lock and a click explain it), a hint on
   * hover beside the lines near the paragraph's first line (T26.8), or none when no paper is free close by (the title says it). */
  const tagPlace = (line: PageTextRect, text: string, lock: boolean): { style: CSSProperties; place: string } | null => {
    if (column) return { style: { ...(column.side === 'right' ? { left: column.left } : { right: size.width * scale - column.left - column.width }), top: percent(line.top, 'y') }, place: 'margin' }
    if (!lock) {
      const px = (box: PageTextRect): ScreenRect => textRectToScreen(box, scale)
      const spot = besideText(px(line), { width: Math.ceil(textWidth(text, 12)) + 18, height: 22 }, words.map(px), { width: size.width * scale, height: size.height * scale }, HINT_REACH)
      return spot && { style: { left: percent(spot.left / scale), top: percent(spot.top / scale, 'y') }, place: 'beside' }
    }
    return (size.width - line.right) * scale >= text.length * 6.6 + 32 ? { style: { left: percent(line.right), top: percent(line.top, 'y') }, place: 'right' } : null
  }
  // Bound DOM work separately from the worker's PDF limits. Unshown runs do not
  // become editable through extraction or through a cross-line native selection.
  let budget = 40000
  const withinBudget: SourceRun[] = []
  for (const run of runs) {
    if (!horizontal || !run.selection || run.text.length > budget) continue
    budget -= run.text.length
    withinBudget.push(run)
  }
  const included = new Set(withinBudget.map(run => run.id))
  const incomplete = new Set(runs.filter(run => run.selection?.groupId && !included.has(run.id)).map(run => run.selection!.groupId))
  const selectable = withinBudget.filter(run => !run.selection?.groupId || !incomplete.has(run.selection.groupId))
  const boxes = selectable.map(run => {
    const p = position(run), chars = run.selection!.characters
    const left = Math.min(0, ...chars.map(c => c.offset)), right = Math.max(run.width, ...chars.map(c => c.offset + c.width))
    return { run, x: p.x + left, y: p.y - run.fontSize * .95, width: right - left, height: run.fontSize * 1.25 }
  })
  const words: PageTextRect[] = [...boxes.map(b => ({ left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height })),
    ...fragments.map(f => ({ left: Math.min(...f.quad.map(p => p.x)), top: Math.min(...f.quad.map(p => p.y)), right: Math.max(...f.quad.map(p => p.x)), bottom: Math.max(...f.quad.map(p => p.y)) }))]
  // On touch a line's target grows towards 44 px into free paper, never onto a neighbour (T25.4, T26.10).
  const reaches = touchReach(boxes.map(b => ({ left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height })), TOUCH_TARGET / scale, { top: 0, bottom: size.height, left: 0, right: size.width }, boxes.map(b => b.run.selection?.groupId))
  const reach = new Map(boxes.map((b, i) => [b.run.id, reaches[i]]))
  const unknown = fragments.filter(fragment => !fragment.quad.every(p => boxes.some(b => p.x >= b.x - 1 && p.x <= b.x + b.width + 1 && p.y >= b.y - 1 && p.y <= b.y + b.height + 1)))
  // One outline per proved paragraph/source block; its member runs carry the
  // selectable characters but no frames of their own.
  const groups = new Map<string, typeof boxes>()
  for (const b of boxes) {
    const id = b.run.selection?.groupId
    if (id) groups.set(id, [...(groups.get(id) ?? []), b])
  }
  // Keep reading order: a block renders where its first member appears.
  const order = boxes.filter(b => { const id = b.run.selection?.groupId; return !id || groups.get(id)![0] === b })
  // Client point → PDF page space (horizontal pages only, see `horizontal`).
  const pagePoint = (event: { clientX: number; clientY: number }) => {
    const r = layer.current!.getBoundingClientRect()
    return { x: ((event.clientX - r.left) / r.width) * size.width - transform[4], y: transform[5] - ((event.clientY - r.top) / r.height) * size.height }
  }
  const inline = (run: SourceRun) => { const id = run.selection?.groupId; return id && blocks.has(id) ? id : undefined }
  function choose(run: SourceRun, at?: { x: number; y: number }) {
    const id = inline(run)
    if (id) { onBlock(id, at); return }
    const value = directSelection(selectable.find(value => value.id === run.id))
    if (value) onSelect(value)
  }
  function finish() {
    const native = window.getSelection()
    if (!native || native.isCollapsed) { dragged.current = false; return }
    dragged.current = true
    const range = native.getRangeAt(0)
    const element = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-source-id]')
    const start = element(range.startContainer), end = element(range.endContainer)
    const startRun = start && runs.find(r => r.id === start.dataset.sourceId), endRun = end && runs.find(r => r.id === end.dataset.sourceId)
    const id = startRun && inline(startRun)
    if (id && endRun && inline(endRun) === id) {
      native.removeAllRanges()
      onBlock(id, downAt.current, lastUp.current)
      return
    }
    if (!start || !end) {
      native.removeAllRanges()
      onReject('Bitte nur innerhalb eines unterstützten Bereichs markieren. Nicht unterstützte und unabhängige Textfragmente dürfen nicht gemeinsam geändert werden.')
      return
    }
    const offset = (el: HTMLElement, node: Node, n: number) => {
      const part = document.createRange()
      part.selectNodeContents(el); part.setEnd(node, n)
      return part.toString().length
    }
    const value = start === end ? directSelection(selectable.find(run => run.id === start.dataset.sourceId), offset(start, range.startContainer, range.startOffset), offset(end, range.endContainer, range.endOffset)) : null
    native.removeAllRanges()
    if (value) onSelect(value)
    else onReject('Diese Auswahl überschreitet unabhängig positionierte oder nicht unterstützte Textbereiche. Bitte eine einzelne unterstützte Stelle markieren.')
  }
  return <div ref={layer} className="source-selection-layer" data-analysis-state={fresh ? 'ready' : 'stale'} data-column={column?.side} onPointerDown={event => { downAt.current = pagePoint(event) }} onPointerUp={event => { lastUp.current = pagePoint(event); finish() }}>
    <svg className="source-support-mask" viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="none" aria-hidden="true">
      <defs><mask id={mask}><rect width={size.width} height={size.height} fill="black" />
        {fragments.map((f, i) => <polygon key={i} points={f.quad.map(p => `${p.x},${p.y}`).join(' ')} fill="white" />)}
        {boxes.map(b => <rect key={b.run.id} x={b.x - 1} y={b.y - 1} width={b.width + 2} height={b.height + 2} fill="black" />)}
      </mask></defs>
      <rect width={size.width} height={size.height} fill="white" opacity=".65" mask={`url(#${mask})`} />
    </svg>
    {unknown.map((f, i) => {
      const x = Math.min(...f.quad.map(p => p.x)), y = Math.min(...f.quad.map(p => p.y))
      const w = Math.max(...f.quad.map(p => p.x)) - x, h = Math.max(...f.quad.map(p => p.y)) - y
      return <button key={i} className="source-unknown-hit" style={{ left: percent(x), top: percent(y, 'y'), width: percent(w), height: percent(h, 'y') }} aria-label={`Unterstützung nicht nachgewiesen: ${f.text.slice(0, 80)}`} onClick={() => onReject('Dieser Bereich ist nicht als sicher markierbarer Originaltext nachgewiesen. Schriftkodierung, Ligaturen, Textstruktur oder das Markierungslimit können die Ursache sein. Er bleibt unverändert.')} />
    })}
    {order.map(first => {
      const id = first.run.selection?.groupId
      if (!id) {
        const lock = locked?.get(first.run.id), text = lock ? `Gesperrt · ${lock}` : 'Nur diese Textstelle änderbar'
        const place = lock && lockTagsInMargin ? null : tagPlace({ left: first.x, top: first.y, right: first.x + first.width, bottom: first.y + first.height }, text, !!lock)
        return <Fragment key={first.run.id}>{hit(first, true)}{place && <span className={`source-tag${lock ? ' source-tag-locked' : ''}`} data-place={place.place} aria-hidden="true" style={place.style}>{text}</span>}{lock && lockBadge(first.x, first.y)}</Fragment>
      }
      if (id === editing || drafted.has(id)) return null
      const members = groups.get(id)!
      const x = Math.min(...members.map(b => b.x)), y = Math.min(...members.map(b => b.y))
      const width = Math.max(...members.map(b => b.x + b.width)) - x, height = Math.max(...members.map(b => b.y + b.height)) - y
      const lock = locked?.get(id), many = members[0].run.paragraph!.lineCount > 1
      const text = lock ? `Gesperrt · ${lock}` : many ? 'Absatz · anklicken und tippen' : 'Zeile · anklicken und tippen'
      const firstLine = members.filter(b => Math.abs(b.y - y) < 1)
      const line = { left: x, top: y, right: Math.max(...firstLine.map(b => b.x + b.width)), bottom: Math.max(...firstLine.map(b => b.y + b.height)) }
      const place = (lock && lockTagsInMargin) || tagless?.has(id) ? null : tagPlace(line, text, !!lock)
      return <div key={id} className={`source-block${lock ? ' source-block-locked' : ''}`} data-block-id={id}>
        <div className="source-block-outline" aria-hidden="true" style={{ left: percent(x), top: percent(y, 'y'), width: percent(width), height: percent(height, 'y') }} />
        {members.map((b, i) => hit(b, i === 0))}
        {lock && lockBadge(x, y)}
        {place && <span className={`source-tag${lock ? ' source-tag-locked' : ''}`} data-place={place.place} aria-hidden="true" style={place.style}>{text}</span>}
      </div>
    })}
  </div>
  /** The lock in the margin beside a locked paragraph: seen before anything is clicked. */
  function lockBadge(x: number, y: number) {
    return <span className="source-lock-badge" aria-hidden="true" style={{ left: percent(x), top: percent(y, 'y') }}><Icon name="lock" size={14} /></span>
  }
  function reachStyle(b: typeof boxes[number]): CSSProperties {
    const r = reach.get(b.run.id)
    return r ? { '--reach-up': r.up / b.height, '--reach-down': r.down / b.height, '--reach-left': r.left / b.width, '--reach-right': r.right / b.width } as CSSProperties : {}
  }
  function hit(b: typeof boxes[number], primary: boolean) {
    const run = b.run, active = selection?.runId === run.id
    const grouped = !!run.selection?.groupId, lock = locked?.get(grouped ? run.selection!.groupId! : run.id)
    const noun = grouped ? (run.paragraph!.lineCount > 1 ? 'Absatz' : 'Zeile') : 'Textstelle'
    const label = lock ? `${noun} gesperrt, ${lock}: ${(grouped ? run.paragraph!.text : run.text).slice(0, 120)}`
      : grouped ? `${noun} auswählen: ${run.paragraph!.text.slice(0, 120)}` : `Textstelle auswählen: ${run.text}`
    const title = lock ? `Gesperrt · ${lock} · klicken nennt den Grund` : grouped ? 'Zusammenhängender Absatz · klicken öffnet ihn zum Bearbeiten' : 'Nur dieses Textfragment unterstützt · markieren oder mit Enter auswählen'
    const focusable = !grouped || primary
    return <div key={run.id} className={`source-run-hit ${grouped ? 'source-member' : ''} ${grouped ? 'source-paragraph' : 'source-fragment'} ${!grouped && active ? 'source-picked' : ''}`} data-source-id={run.id} role={focusable ? 'button' : undefined} aria-hidden={focusable ? undefined : true} tabIndex={focusable ? 0 : -1} aria-label={focusable ? label : undefined} title={title} style={{ left: percent(b.x), top: percent(b.y, 'y'), width: percent(b.width), height: percent(b.height, 'y'), ...reachStyle(b) }} onKeyDown={event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(run) }
    }} onClick={event => {
      if (dragged.current) { dragged.current = false; return }
      choose(run, event.detail ? pagePoint(event) : undefined)
    }}>
      {Array.from(run.text).map((char, i) => {
        const c = run.selection!.characters[i]
        const picked = active && i >= selection!.from && i < selection!.to
        return <span key={i} className={picked ? 'source-char-picked' : ''} style={{ position: 'absolute', left: `${(position(run).x + c.offset - b.x) / b.width * 100}%`, width: `${c.width / b.width * 100}%`, height: '100%', fontSize: `${run.fontSize / b.height * 100}cqh` }}>{char}</span>
      })}
    </div>
  }
}
