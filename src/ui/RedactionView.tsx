import { CHOSEN } from './usePageSelection'
import { useEffect } from 'react'
import { moveRedaction, resizeRedaction, replaceRedactions, type Redaction } from '../core/redactions'
import type { EditorStore } from '../core/editorStore'
import type { Tool } from './tools'
import type { Bounds, Corner } from '../core/images/geometry'
import { arrowStep, type GestureStep } from '../core/overlayGesture'
import { useOverlayGesture } from './useOverlayGesture'
import type { AreaText } from './usePageText'
import { CUT_WARNING } from '../core/redactionImpact'
const names: Record<Corner, string> = { nw: 'oben links', ne: 'oben rechts', sw: 'unten links', se: 'unten rechts' }
interface Props { mark: Redaction; zoom: number; pageSize: Bounds; selected: boolean; grouped?: boolean; tool: Tool; store: EditorStore; onSelect: (id: string | null) => void; readOnly?: boolean
  /** What lies under the area: covered text, cut text, none. */
  text?: AreaText
  /** While it is moved or resized its label (RedactionLabels) waits. */
  onMoving?: (id: string, moving: boolean) => void }
/** For screen readers, the same as the area's look. */
const described = (text: AreaText | undefined) => !text || text.kind === 'checking' ? 'Text darunter wird geprüft.'
  : text.kind === 'unreadable' ? 'Der Text der Seite ließ sich nicht prüfen.'
  : text.cover === 'full' ? 'Text ganz bedeckt.' : text.cover === 'none' ? 'Kein erkannter Text darunter.'
  : `${CUT_WARNING}: ${text.cut === 'word' ? 'der Rest des Worts bleibt lesbar.' : 'Teile der Zeile bleiben lesbar.'}`
export function RedactionView({ mark, zoom, pageSize, selected, grouped = false, tool, store, onSelect, readOnly, text, onMoving }: Props) {
  const active = !readOnly && (tool === 'redact' || tool === 'select')
  const commit = (next: Redaction) => { if (JSON.stringify(next) !== JSON.stringify(mark)) store.dispatch(replaceRedactions(store.state, (store.state.redactions ?? []).map(m => m.id === mark.id ? next : m))) }
  const next = ({ data, dx, dy }: GestureStep<{ corner?: Corner; before: Redaction }>) => data.corner ? resizeRedaction(data.before, data.corner, dx, dy, pageSize) : moveRedaction(data.before, dx, dy, pageSize)
  const gesture = useOverlayGesture(() => ({ zoom, version: store.getVersion(), tool, active }), next, commit)
  const shown = gesture.shown ?? mark
  const moving = !!gesture.shown
  useEffect(() => {
    if (!moving || !onMoving) return
    onMoving(mark.id, true)
    return () => onMoving(mark.id, false)
  }, [moving, onMoving, mark.id])
  const start = (event: React.PointerEvent<HTMLElement>) => {
    if (!active || !gesture.begin(event, { corner: event.currentTarget.dataset.corner as Corner | undefined, before: { ...mark } })) return
    onSelect(mark.id); event.currentTarget.focus({ preventScroll: true })
  }
  const key = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!active) return
    if (event.key === 'Escape') { gesture.cancel(); return }
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); event.stopPropagation(); store.dispatch(replaceRedactions(store.state, (store.state.redactions ?? []).filter(m => m.id !== mark.id))); onSelect(null) }
    const step = event.ctrlKey || event.metaKey ? null : arrowStep(event)
    if (step) { event.preventDefault(); event.stopPropagation(); const corner = event.currentTarget.dataset.corner as Corner | undefined; commit(corner ? resizeRedaction(mark, corner, step.dx, step.dy, pageSize) : moveRedaction(mark, step.dx, step.dy, pageSize)) }
  }
  const cover = text?.kind === 'measured' ? text.cover : text?.kind ?? 'checking'
  // Where „Zeile/Wort ganz abdecken“ would reach, relative to the area; not while it is moved.
  const reach = !gesture.shown && text?.kind === 'measured' && text.cover === 'partial' ? text.snapped : null
  return <div className={`redaction-overlay${selected && active ? ' selected' : ''} ${mark.fill}`} data-redaction-id={mark.id} data-grouped={grouped || undefined} data-cover={cover} role="group" aria-label="Vorgemerkter Schwärzungsbereich" aria-describedby={grouped ? `redaction-text-${mark.id} redaction-chosen-${mark.id}` : `redaction-text-${mark.id}`} tabIndex={active ? 0 : -1}
    style={{ left: shown.x * zoom, top: (pageSize.height - shown.y - shown.height) * zoom, width: shown.width * zoom, height: shown.height * zoom, pointerEvents: active ? 'auto' : 'none' }}
    onFocus={() => { if (active && !grouped) onSelect(mark.id) }} onPointerDown={start} {...gesture.pointer} onKeyDown={key}>
    <span id={`redaction-text-${mark.id}`} className="visually-hidden">{described(text)}</span>
    {grouped && <span id={`redaction-chosen-${mark.id}`} className="visually-hidden">{CHOSEN}</span>}
    {/* The frame shows how far „Wort/Zeile ganz abdecken“ reaches; its label stands off the text (RedactionLabels). */}
    {reach && <span className="redaction-reach" aria-hidden="true" style={{ left: (reach.x - mark.x) * zoom - 1.5, top: (mark.y + mark.height - reach.y - reach.height) * zoom - 1.5, width: reach.width * zoom, height: reach.height * zoom }} />}
    {selected && active && (['nw', 'ne', 'sw', 'se'] as Corner[]).map(corner => <button key={corner} className={`redaction-grip ${corner}`} data-corner={corner} aria-label={`Schwärzungsbereich ${names[corner]} skalieren`} onPointerDown={start} {...gesture.pointer} onKeyDown={key} />)}
  </div>
}
