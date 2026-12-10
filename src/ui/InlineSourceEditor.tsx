import { t } from '../i18n'
import { useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react'
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import type { SourcePageGeometry } from '../core/pdf/loadPdf'
import type { EditModel, LiveFont } from '../core/sourceText/editModel'
import { cssFill } from '../core/sourceText/editModel'
import { caretStops, hitOffset, nearestOffset, paintedGlyphs, selectionRects } from '../core/sourceText/inlineLayout'
import type { InlineView } from '../core/sourceText/inlineLayout'
import { pageBackground } from './pageBackground'
import { caretScroll } from '../core/paragraphZoom'
import { overflowCover } from '../core/sourceText/overflowCover'
import type { PageRect } from '../core/rects'

export interface TextRange { start: number; end: number; backward?: boolean }
interface Props {
  model: EditModel
  view: InlineView | null
  text: string
  range: TextRange
  size: SourcePageGeometry
  canvas: HTMLCanvasElement | null
  disabled?: boolean
  onChange: (text: string, range: TextRange) => void
  onRange: (range: TextRange) => void
  onSubmit: () => void
  onCancel: () => void
  /** Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y: the panel decides what they undo. */
  onUndo?: () => void
  onRedo?: () => void
  /** A changed paragraph that is not being edited: drawn, not focused. */
  passive?: boolean
  /** Tooltip of a passive paragraph: why it is still open. */
  note?: string
  onActivate?: (at?: { x: number; y: number }) => void
  /** Other text on the page: lines that overflow into it cover it as far as it reaches. */
  beneath?: readonly PageRect[]
}
const weight = (name: string) => (/bold|black|heavy|semibold|demi/i.test(name) ? 'bold' : 'normal')
const slant = (name: string) => (/italic|oblique/i.test(name) ? 'italic' : 'normal')

/** Edits a proved paragraph in place: the original lines are masked with the
 * page background and the live layout is drawn with the font's own outlines
 * (or a CSS fallback with the same advances). A hidden textarea carries
 * input, IME and clipboard; caret and selection are drawn here. */
export function InlineSourceEditor({ model, view, text, range, size, canvas, disabled, onChange, onRange, onSubmit, onCancel, onUndo, onRedo, passive, note, onActivate, beneath = [] }: Props) {
  const area = useRef<HTMLTextAreaElement>(null), svg = useRef<SVGSVGElement>(null)
  const hatch = `source-hatch-${useId().replace(/:/g, '')}`
  const goal = useRef<number | null>(null), drag = useRef<number | null>(null)
  const transform = size.sourceTransform
  const X = (x: number) => x + transform[4], Y = (y: number) => transform[5] - y
  const fill = useMemo(() => pageBackground(canvas, model.slots, size), [canvas, model.slots, size])
  const stops = useMemo(() => (view ? caretStops(view) : null), [view])
  const focus = range.backward ? range.start : range.end
  // Keep the hidden textarea's selection equal to the drawn one.
  useLayoutEffect(() => {
    const a = area.current
    if (!a || a.value !== text) return
    if (a.selectionStart !== range.start || a.selectionEnd !== range.end) a.setSelectionRange(range.start, range.end, range.backward ? 'backward' : 'forward')
  }, [text, range])
  useEffect(() => { if (!disabled && !passive) area.current?.focus({ preventScroll: true }) }, [disabled, passive, model.id])
  const lines = view?.lines ?? []
  /** Lines beyond the room: hatched and faded, the edge of the room marked. */
  const over = view ? [...view.overflow].sort((a, b) => a - b) : []
  const lastBaseline = lines.at(-1)?.baseline ?? model.lines.at(-1)!.baseline
  const frame: PageRect = {
    left: Math.min(...model.slots.map(s => s.left), ...lines.map(l => l.left)) - 2,
    right: Math.max(...model.slots.map(s => s.right), model.right, ...lines.map(l => l.extent)) + 2,
    bottom: Math.min(...model.slots.map(s => s.bottom), lastBaseline - 0.3 * model.size) - 2,
    top: Math.max(...model.slots.map(s => s.top)) + 2,
  }
  const pagePoint = (event: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect()
    return { x: ((event.clientX - r.left) / r.width) * size.width - transform[4], y: transform[5] - ((event.clientY - r.top) / r.height) * size.height }
  }
  function down(event: ReactPointerEvent<SVGRectElement>) {
    if (!view || !stops || disabled) return
    event.preventDefault()
    const p = pagePoint(event), o = hitOffset(view, stops, p.x, p.y, model.size)
    const anchor = event.shiftKey ? (range.backward ? range.end : range.start) : o
    drag.current = anchor
    goal.current = null
    event.currentTarget.setPointerCapture(event.pointerId)
    onRange(o < anchor ? { start: o, end: anchor, backward: true } : { start: anchor, end: o })
    area.current?.focus({ preventScroll: true })
  }
  function move(event: ReactPointerEvent<SVGRectElement>) {
    if (drag.current === null || !view || !stops) return
    const p = pagePoint(event), o = hitOffset(view, stops, p.x, p.y, model.size), a = drag.current
    onRange(o < a ? { start: o, end: a, backward: true } : { start: a, end: o })
  }
  function key(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key.toLowerCase() === 'z' || event.key.toLowerCase() === 'y')) {
      // The browser's own textarea undo does not know the other paragraphs.
      event.preventDefault()
      if (event.key.toLowerCase() === 'y' || event.shiftKey) onRedo?.(); else onUndo?.()
      return
    }
    if (event.key === 'Escape') { event.preventDefault(); onCancel(); return }
    if (event.key === 'Enter') { event.preventDefault(); if (event.ctrlKey || event.metaKey) onSubmit(); return }
    if (!view || !stops || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) || event.altKey) return
    if ((event.ctrlKey || event.metaKey) && (event.key === 'Home' || event.key === 'End')) return // native: text start/end
    event.preventDefault()
    const here = stops[focus], line = here.line
    let target: number
    if (event.key === 'Home') target = view.offsets[view.lines[line].from]
    else if (event.key === 'End') {
      const l = view.lines[line], end = view.offsets[l.to]
      target = line < view.lines.length - 1 && view.glyphs[l.to - 1].char === ' ' ? end - 1 : end
    } else {
      const x = (goal.current ??= here.x), next = line + (event.key === 'ArrowUp' ? -1 : 1)
      target = next < 0 ? 0 : next >= view.lines.length ? text.length : nearestOffset(view, stops, next, x)
    }
    if (event.key === 'Home' || event.key === 'End') goal.current = null
    const anchor = event.shiftKey ? (range.backward ? range.end : range.start) : target
    onRange(target < anchor ? { start: target, end: anchor, backward: true } : { start: anchor, end: target })
  }
  const caret = stops?.[focus], caretLine = caret && lines[caret.line]
  // While typing, the view follows the caret sideways (a short paragraph grows past the screen edge); not on opening.
  const typed = useRef({ text, focus })
  useLayoutEffect(() => {
    if (typed.current.text === text && typed.current.focus === focus) return
    typed.current = { text, focus }
    const view = svg.current?.closest<HTMLElement>('.source-scroller')
    if (passive || !caret || !view || !svg.current) return
    // The page edge is as far as the view goes: text past it is out of bounds anyway (the fit says so).
    const r = svg.current.getBoundingClientRect(), at = Math.min(r.right, Math.max(r.left, r.left + (X(caret.x) / size.width) * r.width))
    const origin = view.getBoundingClientRect().left - view.scrollLeft, content = (pageX: number) => r.left + (X(pageX) / size.width) * r.width - origin
    const x = at - origin, edge = Math.min(8, view.clientWidth / 16)
    const next = caretScroll(view.scrollLeft, view.clientWidth, x, Math.min(48, view.clientWidth / 4), { left: content(frame.left) - edge, right: content(frame.right) + edge })
    if (Math.abs(next - view.scrollLeft) >= 1) view.scrollLeft = next
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, focus])
  const textareaAt = caretLine ? { left: X(caret.x), top: Y(caretLine.baseline + model.size) } : { left: X(frame.left), top: Y(frame.top) }
  const pct = (v: number, axis: 'x' | 'y') => `${(v / (axis === 'x' ? size.width : size.height)) * 100}%`
  const box = (b: PageRect) => ({ left: pct(X(b.left), 'x'), top: pct(Y(b.top), 'y'), width: pct(b.right - b.left, 'x'), height: pct(b.top - b.bottom, 'y') })
  return <div className={`source-inline${passive ? ' source-inline-passive' : ''}`} data-block-id={model.id}>
    <svg ref={svg} className="source-inline-svg" viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="none" aria-hidden="true">
      {model.slots.map((s, i) => <rect key={i} x={X(s.left) - 0.6} y={Y(s.top) - 0.6} width={s.right - s.left + 1.2} height={s.top - s.bottom + 1.2} fill={fill} />)}
      {over.length > 0 && <defs><pattern id={hatch} className="source-inline-hatch" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" /></pattern></defs>}
      {over.map(i => { const top = lines[i].baseline + 0.9 * model.size, reach = overflowCover(frame, { bottom: top - 1.15 * model.size, top }, beneath)
        return <rect key={`c${i}`} className="source-inline-overflow-cover" x={X(reach.left)} y={Y(top)} width={reach.right - reach.left} height={1.15 * model.size} fill={fill} /> })}
      {over.map(i => <rect key={`o${i}`} className="source-inline-overflow" x={X(frame.left)} y={Y(lines[i].baseline + 0.9 * model.size)} width={frame.right - frame.left} height={1.15 * model.size} />)}
      {view && stops && !passive && selectionRects(view, stops, range.start, range.end, model.size).map((r, i) => <rect key={`s${i}`} className="source-inline-selection" x={X(r.left)} y={Y(r.top)} width={r.right - r.left} height={r.top - r.bottom} />)}
      {view && paintedGlyphs(view).map(p => {
        const g = p.glyph, font = g.font as LiveFont, x = X(p.x), y = Y(p.baseline), bad = view.missing.has(p.k), overflowing = view.overflow.has(p.line)
        if (bad) return <rect key={p.k} className="source-inline-missing" x={x} y={y - 0.7 * g.size} width={Math.max(g.width, 0.3 * g.size)} height={0.8 * g.size} />
        const color = cssFill(g.fill), path = font.paths?.get(g.code), faded = overflowing ? 'source-inline-over-text' : undefined
        if (path) return <path key={p.k} className={faded} d={path} fill={color} transform={`translate(${x} ${y}) scale(${g.size / 1000} ${-g.size / 1000})`} />
        return <text key={p.k} className={faded} x={x} y={y} fontSize={g.size} fill={color} fontFamily={font.family ?? 'sans-serif'} fontWeight={weight(font.name)} fontStyle={slant(font.name)} textLength={g.width > 0 ? g.width : undefined} lengthAdjust="spacingAndGlyphs">{p.char}</text>
      })}
      {over.length > 0 && <>
        <rect x={X(frame.left)} y={Y(lines[over[0]].baseline + 0.9 * model.size)} width={frame.right - frame.left} height={lines[over[0]].baseline - lines[over.at(-1)!].baseline + 1.15 * model.size} fill={`url(#${hatch})`} pointerEvents="none" />
        <line className="source-inline-limit" x1={X(frame.left)} x2={X(frame.right)} y1={Y(lines[over[0]].baseline + 0.9 * model.size)} y2={Y(lines[over[0]].baseline + 0.9 * model.size)} />
      </>}
      {caret && caretLine && range.start === range.end && !disabled && !passive && <line key={`${focus}:${text.length}`} className="source-inline-caret" x1={X(caret.x)} x2={X(caret.x)} y1={Y(caretLine.baseline - 0.22 * model.size)} y2={Y(caretLine.baseline + 0.88 * model.size)} />}
      {passive
        ? <rect className="source-inline-frame source-inline-draft" x={X(frame.left)} y={Y(frame.top)} width={frame.right - frame.left} height={frame.top - frame.bottom} />
        : <rect className="source-inline-frame" x={X(frame.left)} y={Y(frame.top)} width={frame.right - frame.left} height={frame.top - frame.bottom} onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }} />}
    </svg>
    {passive && <button type="button" className="source-inline-open" style={box(frame)} disabled={disabled} aria-label={t.sourceText.inline.editDraft(text.slice(0, 80))} title={note ?? t.sourceText.inline.draftTitle}
      onClick={event => onActivate?.(event.detail ? pagePoint(event) : undefined)} />}
    {!passive && <textarea ref={area} className="source-inline-input" aria-label={t.sourceText.inline.edit(model.text.slice(0, 80))} aria-describedby="source-fit" spellCheck={false} autoCapitalize="off" autoComplete="off" maxLength={4096} disabled={disabled} value={text} style={{ left: pct(textareaAt.left, 'x'), top: pct(textareaAt.top, 'y') }}
      onChange={event => {
        const a = event.currentTarget, value = a.value.replace(/[\r\n\t]/g, ' ')
        goal.current = null
        onChange(value, { start: a.selectionStart, end: a.selectionEnd, backward: a.selectionDirection === 'backward' })
      }}
      onSelect={event => {
        const a = event.currentTarget
        if (a.value !== text || drag.current !== null) return
        if (a.selectionStart !== range.start || a.selectionEnd !== range.end) { goal.current = null; onRange({ start: a.selectionStart, end: a.selectionEnd, backward: a.selectionDirection === 'backward' }) }
      }}
      onKeyDown={key} />}
  </div>
}
