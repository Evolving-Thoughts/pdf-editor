import { useEffect, useLayoutEffect, useRef } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { SourcePageGeometry } from '../core/pdf/loadPdf'
import type { Box } from '../core/sourceText/space'
import { Icon } from './Icon'
import { useHelpWording } from './device'
import { wordHelp } from '../core/help'
import { SOURCE_UNDO } from './sourceWording'

/** One way out of „passt nicht“: available with a description, or unavailable with the reason. */
export type WayOffer = { available: true; text: string } | { available: false; text: string }

/** Small label beside a paragraph: room left, its state („Offen · …“), or „Geprüft · passt“. */
/** `place`: a one-line flag at a changed paragraph (right of its first line or on it) or at the open one (right, above or below; see the panel). */
export function ParagraphFlag({ style, room, checked, tone, place, lines, children }: { style: CSSProperties; room?: number; checked?: boolean; tone?: string; place?: 'margin' | 'paper' | 'mark' | 'none'; lines?: 2; children: ReactNode }) {
  return <p className={`source-flag${checked ? ' source-flag-checked' : ''}`} data-tone={tone} data-place={place} data-lines={lines} style={style}>
    {checked && <Icon name="check" size={16} />}
    {room !== undefined && <span className="source-room" aria-hidden="true">{[0, 1, 2].map(i => <i key={i} data-free={i < room || undefined} />)}</span>}
    {children}
  </p>
}

const scrollerOf = (element: HTMLElement) => {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node
  }
  return null
}
/** As a sheet over the page (phones), the open paragraph is scrolled above it instead of hidden under it,
 * again whenever the paragraph's place changes (it grows while typing, the page is zoomed). */
function useParagraphAboveSheet(place: CSSProperties) {
  const sheet = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const own = sheet.current, frame = document.querySelector<HTMLElement>('.source-inline:not(.source-inline-passive) .source-inline-frame')
    if (!own || !frame || getComputedStyle(own).position !== 'fixed') return
    const scroller = scrollerOf(frame)
    if (!scroller) return
    const paragraph = frame.getBoundingClientRect(), top = scroller.getBoundingClientRect().top, limit = own.getBoundingClientRect().top - 12
    const below = paragraph.bottom - limit
    if (below > 0) scroller.scrollBy({ top: Math.min(below, paragraph.top - top - 8) })
  }, [place.top, place.left])
  return sheet
}

/** „Passt nicht“: the core sentence and the ways out, beside the paragraph (a sheet on phones). */
export function WaysPopover({ style, title, tighten, push, onTighten, onPush, onTextbox, onShorter }: {
  style: CSSProperties; title: string; tighten: WayOffer; push?: WayOffer
  onTighten: () => void; onPush: () => void; onTextbox: () => void; onShorter: () => void
}) {
  const sheet = useParagraphAboveSheet(style)
  const way = (offer: WayOffer, name: string, onClick: () => void, extra?: ReactNode) => (
    <button type="button" className="source-way" aria-disabled={offer.available ? undefined : 'true'}
      onClick={() => { if (offer.available) onClick() }}>
      <b>{name}</b><small>{offer.text}</small>{extra}
    </button>
  )
  // Escape from a way goes back to the text, like „Kürzer formulieren“.
  return <div ref={sheet} className="source-ways" style={style} role="group" aria-labelledby="source-ways-title" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onShorter() } }}>
    <h3 id="source-ways-title"><Icon name="info" size={18} />{title}</h3>
    {way(tighten, 'Etwas enger setzen', onTighten)}
    {push && way(push, 'Absätze darunter nachrücken', onPush)}
    {way({ available: true, text: 'Dein Text liegt als eigenes Feld über dem Absatz, in ähnlicher Schrift und Größe.' }, 'Als Textfeld darüberlegen', onTextbox,
      <em>Der alte Text bleibt im PDF darunter erhalten und wird nur abgedeckt – zum Entfernen Schwärzen nutzen.</em>)}
    <div className="source-ways-row"><button type="button" className="source-link" onClick={onShorter}>Kürzer formulieren</button></div>
  </div>
}

const SPACES: Readonly<Record<string, string>> = { ' ': 'Leerzeichen', ' ': 'geschütztes Leerzeichen', ' ': 'schmales geschütztes Leerzeichen', ' ': 'schmales Leerzeichen', ' ': 'Ziffernleerzeichen' }
const DASHES: Readonly<Record<string, string>> = { '-': 'Bindestrich', '–': 'Gedankenstrich', '—': 'langer Gedankenstrich' }
const named = (c: string) => SPACES[c] ?? (DASHES[c] ? `„${c}“ (${DASHES[c]})` : `„${c}“`)

/** A character the paragraph's typeface has nowhere in the document: the honest
 * reason, and a plain stand-in as a one-click suggestion when the font has one. */
export function SubstitutePopover({ style, chars, suggestion, onApply, onBack }: {
  style: CSSProperties; chars: readonly string[]
  suggestion: { text: string; swaps: { from: string; to: string; count: number }[] } | null
  onApply: () => void
  /** Escape: back to the text. */
  onBack: () => void
}) {
  const list = chars.map(named).join(', '), one = chars.length === 1
  const places = suggestion?.swaps.reduce((sum, s) => sum + s.count, 0) ?? 0
  const sheet = useParagraphAboveSheet(style), wording = useHelpWording()
  return <div ref={sheet} className="source-ways" style={style} role="group" aria-labelledby="source-substitute-title" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onBack() } }}>
    <h3 id="source-substitute-title"><Icon name="info" size={18} />{`${list} gibt es in dieser Schrift nicht.`}</h3>
    <p className="source-ways-why">{one ? 'Auch anderswo im Dokument hat dieselbe Schrift dieses Zeichen nicht.' : 'Auch anderswo im Dokument hat dieselbe Schrift diese Zeichen nicht.'} Eine fremde Schrift wird nicht eingesetzt.</p>
    {suggestion && <button type="button" className="source-way source-substitute" onClick={onApply}>
      <b>{suggestion.swaps.map(s => `${named(s.to)} statt ${named(s.from)}`).join(', ')}</b>
      <small>{places === 1 ? 'Ändert 1 Stelle in diesem Absatz.' : `Ändert ${places} Stellen in diesem Absatz.`} {wordHelp(SOURCE_UNDO, wording)}</small>
    </button>}
  </div>
}

/** Bottom bar of a preview: what is shown, and confirm or go back. */
export function PreviewBar({ title, scope, back, confirm, onBack, onConfirm }: {
  title: string; scope: string; back: string; confirm: string; onBack: () => void; onConfirm: () => void
}) {
  const primary = useRef<HTMLButtonElement>(null)
  useEffect(() => { primary.current?.focus({ preventScroll: true }) }, [])
  return <div className="source-preview-bar" role="group" aria-label={title}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onBack() } }}>
    <b>{title}</b><span className="source-preview-scope">{scope}</span>
    <button type="button" onClick={onBack}>{back}</button>
    <button ref={primary} type="button" className="source-primary" onClick={onConfirm}>{confirm}</button>
  </div>
}

/** The page as it would look with the following paragraphs moved down: the
 * region is copied from the rendered page, its old place is covered in the page colour. */
export function PushPreview({ canvas, size, area, shift, fill, note }: {
  canvas: HTMLCanvasElement; size: SourcePageGeometry; area: Box; shift: number; fill: string; note: string
}) {
  const copy = useRef<HTMLCanvasElement>(null)
  const t = size.sourceTransform, sx = canvas.width / size.width, sy = canvas.height / size.height
  const x0 = Math.max(0, Math.floor((area.left + t[4]) * sx)), y0 = Math.max(0, Math.floor((t[5] - area.top) * sy))
  const x1 = Math.min(canvas.width, Math.ceil((area.right + t[4]) * sx)), y1 = Math.min(canvas.height, Math.ceil((t[5] - area.bottom) * sy))
  useLayoutEffect(() => {
    const target = copy.current, ctx = target?.getContext('2d')
    if (!target || !ctx || x1 <= x0 || y1 <= y0) return
    target.width = x1 - x0
    target.height = y1 - y0
    ctx.drawImage(canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0)
  }, [canvas, x0, y0, x1, y1])
  if (x1 <= x0 || y1 <= y0) return null
  const pct = (v: number, of: number) => `${(v / of) * 100}%`
  const place = (top: number): CSSProperties => ({ left: pct(x0, canvas.width), top: pct(top, canvas.height), width: pct(x1 - x0, canvas.width), height: pct(y1 - y0, canvas.height) })
  const down = shift * sy
  return <div className="source-push" aria-hidden="true">
    <div className="source-push-mask" style={{ ...place(y0), background: fill }} />
    <canvas ref={copy} className="source-push-copy" style={place(y0 + down)} />
    <div className="source-push-arrow" style={{ left: pct(Math.max(0, x0 - 14 * sx), canvas.width), top: pct(y0, canvas.height), height: pct(y1 - y0 + down, canvas.height) }} />
    <p className="source-push-note" style={{ left: pct(x1, canvas.width), top: pct(y0 + down, canvas.height) }}>{note}</p>
  </div>
}

/** A way to the edit that locks a paragraph: its label and what it does. */
export interface CauseWay { label: string; onClick: () => void }

/** This page or paragraph cannot be changed: the reason, and the ways that still work. Beside a
 * paragraph it is a small card that takes the focus and closes with Esc or its close button.
 * When an edit locks it, the first ways lead to that edit (move it aside, show it); laying a textbox over comes second. */
export function RefuseCard({ text, why, onTextbox, style, onClose, move, show }: {
  text: string; why: string; onTextbox: () => void; style?: CSSProperties; onClose?: () => void
  move?: CauseWay; show?: CauseWay
}) {
  const primary = useRef<HTMLButtonElement>(null), card = useRef<HTMLDivElement>(null), beside = !!style
  // Beside the paragraph (below it on phones): brought into view without moving the paragraph more than needed.
  useEffect(() => { if (beside) { primary.current?.focus({ preventScroll: true }); card.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) } }, [beside, text])
  const cause = move ?? show
  return <div ref={card} className={`source-refuse${beside ? ' source-refuse-beside' : ''}`} role="status" style={style}>
    <p><Icon name={beside ? 'lock' : 'info'} size={20} />{text}</p>
    {cause && <div className="source-refuse-ways">
      {move && <button ref={primary} type="button" className="source-primary" onClick={move.onClick}>{move.label}</button>}
      {show && <button ref={move ? undefined : primary} type="button" className={move ? undefined : 'source-primary'} onClick={show.onClick}>{show.label}</button>}
    </div>}
    <div className="source-refuse-row">
      <button ref={cause ? undefined : primary} type="button" className={cause ? 'source-refuse-second' : 'source-primary'} onClick={onTextbox}>Stattdessen Textfeld darüberlegen</button>
      <details><summary>Warum?<Icon name="chevron-down" size={16} /></summary><p>{why}</p></details>
    </div>
    {onClose && <button type="button" className="source-refuse-close" aria-label="Hinweis schließen" onClick={onClose}><Icon name="close" size={18} /></button>}
  </div>
}
