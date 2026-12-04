import { useEffect, useLayoutEffect, useRef } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { SourcePageGeometry } from '../core/pdf/loadPdf'
import type { Box } from '../core/sourceText/space'
import { Icon } from './Icon'

/** One way out of „passt nicht“: available with a description, or unavailable with the reason. */
export type WayOffer = { available: true; text: string } | { available: false; text: string }

/** Small note beside the open paragraph: room left, or „Geprüft · passt“. */
export function ParagraphFlag({ style, room, checked, children }: { style: CSSProperties; room?: number; checked?: boolean; children: ReactNode }) {
  return <p className={`source-flag${checked ? ' source-flag-checked' : ''}`} style={style}>
    {checked && <Icon name="check" size={16} />}
    {room !== undefined && <span className="source-room" aria-hidden="true">{[0, 1, 2].map(i => <i key={i} data-free={i < room || undefined} />)}</span>}
    {children}
  </p>
}

/** „Passt nicht“: the core sentence and the ways out, beside the paragraph (a sheet on phones). */
export function WaysPopover({ style, title, tighten, push, onTighten, onPush, onTextbox, onShorter }: {
  style: CSSProperties; title: string; tighten: WayOffer; push?: WayOffer
  onTighten: () => void; onPush: () => void; onTextbox: () => void; onShorter: () => void
}) {
  const way = (offer: WayOffer, name: string, onClick: () => void, extra?: ReactNode) => (
    <button type="button" className="source-way" aria-disabled={offer.available ? undefined : 'true'}
      onClick={() => { if (offer.available) onClick() }}>
      <b>{name}</b><small>{offer.text}</small>{extra}
    </button>
  )
  return <div className="source-ways" style={style} role="group" aria-labelledby="source-ways-title">
    <h3 id="source-ways-title"><Icon name="info" size={18} />{title}</h3>
    {way(tighten, 'Etwas enger setzen', onTighten)}
    {push && way(push, 'Absätze darunter nachrücken', onPush)}
    {way({ available: true, text: 'Dein Text liegt als eigenes Feld über dem Absatz, in ähnlicher Schrift und Größe.' }, 'Als Textfeld darüberlegen', onTextbox,
      <em>Der alte Text bleibt im PDF darunter erhalten und wird nur abgedeckt – zum Entfernen Schwärzen nutzen.</em>)}
    <div className="source-ways-row"><button type="button" className="source-link" onClick={onShorter}>Kürzer formulieren</button></div>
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

/** This page cannot be changed: the reason, and the way that still works. */
export function RefuseCard({ text, why, onTextbox }: { text: string; why: string; onTextbox: () => void }) {
  return <div className="source-refuse" role="status">
    <p><Icon name="info" size={20} />{text}</p>
    <div className="source-refuse-row">
      <button type="button" className="source-primary" onClick={onTextbox}>Stattdessen Textfeld darüberlegen</button>
      <details><summary>Warum?<Icon name="chevron-down" size={16} /></summary><p>{why}</p></details>
    </div>
  </div>
}
