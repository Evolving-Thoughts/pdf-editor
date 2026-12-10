import { chosenWord } from './usePageSelection'
import { useEffect } from 'react'
import { moveRedaction, resizeRedaction, type Redaction } from '../core/redactions'
import { usePageObjects } from './carryDrag'
import type { EditorStore } from '../core/editorStore'
import type { Tool } from './tools'
import type { Bounds, Corner } from '../core/images/geometry'
import { arrowStep } from '../core/overlayGesture'
import type { GestureStep } from '../core/objectDrag'
import { useObjectDrag } from './useObjectDrag'
import type { AreaText } from '../core/pendingRedactions'
import { CUT_WARNING } from '../core/redactionImpact'
import { pageRectToScreen } from '../core/viewport'
import { boxStyle, pageRectOf } from '../core/rects'
import { say, t } from '../i18n'
interface Props { mark: Redaction; zoom: number; pageSize: Bounds; selected: boolean; grouped?: boolean; tool: Tool; store: EditorStore; onSelect: (id: string | null) => void; readOnly?: boolean
  /** What lies under the area: covered text, cut text, none. */
  text?: AreaText
  /** While it is moved or resized its label (RedactionLabels) waits. */
  onMoving?: (id: string, moving: boolean) => void }
/** For screen readers, the same as the area's look. */
function described(text: AreaText | undefined) {
  const words = t.exporting.area
  return !text || text.kind === 'checking' ? words.checking
    : text.kind === 'unreadable' ? words.unreadable
    : text.cover === 'full' ? words.full : text.cover === 'none' ? words.none
    : words.cut(say(CUT_WARNING), text.cut === 'word')
}
export function RedactionView({ mark, zoom, pageSize, selected, grouped = false, tool, store, onSelect, readOnly, text, onMoving }: Props) {
  const active = !readOnly && (tool === 'redact' || tool === 'select')
  const objects = usePageObjects()
  const next = ({ data, dx, dy }: GestureStep<{ corner?: Corner; before: Redaction }>) => data.corner ? resizeRedaction(data.before, data.corner, dx, dy, pageSize) : moveRedaction(data.before, dx, dy, pageSize)
  const gesture = useObjectDrag({ id: mark.id, scene: () => ({ zoom, version: store.getVersion(), tool, active }), next,
    commit: (_: Redaction, { data, dx, dy }: GestureStep<{ corner?: Corner; before: Redaction }>) => data.corner ? objects.resize(mark.id, data.corner, { dx, dy }, 'drag') : objects.move([mark.id], { dx, dy }),
    // Whether it may go onto another page (an area tied to text may not, V2), the actions decide.
    carry: data => data.corner ? null : [mark.id] })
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
  /** Esc ends a drag; arrow keys on a grip scale the area. Moving and deleting it go through the editor's keys like every object's. */
  const key = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!active) return
    if (event.key === 'Escape') { gesture.cancel(); return }
    const corner = event.currentTarget.dataset.corner as Corner | undefined
    const step = corner && !(event.ctrlKey || event.metaKey) ? arrowStep(event) : null
    if (step && corner) { event.preventDefault(); event.stopPropagation(); objects.resize(mark.id, corner, step, 'keys') }
  }
  const cover = text?.kind === 'measured' ? text.cover : text?.kind ?? 'checking'
  // Where „Zeile/Wort ganz abdecken“ would reach, relative to the area; not while it is moved.
  const reach = !gesture.shown && text?.kind === 'measured' && text.cover === 'partial' ? text.snapped : null
  return <div className={`redaction-overlay${selected && active ? ' selected' : ''} ${mark.fill}`} data-redaction-id={mark.id} data-grouped={grouped || undefined} data-cover={cover} role="group" aria-label={t.exporting.area.label} aria-describedby={grouped ? `redaction-text-${mark.id} redaction-chosen-${mark.id}` : `redaction-text-${mark.id}`} tabIndex={active ? 0 : -1}
    style={{ ...boxStyle(pageRectToScreen(pageRectOf(shown), pageSize.height, zoom)), pointerEvents: active ? 'auto' : 'none' }}
    onFocus={() => { if (active && !grouped) onSelect(mark.id) }} onPointerDown={start} {...gesture.pointer} onKeyDown={key}>
    <span id={`redaction-text-${mark.id}`} className="visually-hidden">{described(text)}</span>
    {grouped && <span id={`redaction-chosen-${mark.id}`} className="visually-hidden">{chosenWord()}</span>}
    {/* The frame shows how far „Wort/Zeile ganz abdecken“ reaches; its label stands off the text (RedactionLabels). */}
    {reach && <span className="redaction-reach" aria-hidden="true" style={{ left: (reach.x - mark.x) * zoom - 1.5, top: (mark.y + mark.height - reach.y - reach.height) * zoom - 1.5, width: reach.width * zoom, height: reach.height * zoom }} />}
    {selected && active && (['nw', 'ne', 'sw', 'se'] as Corner[]).map(corner => <button key={corner} className={`redaction-grip ${corner}`} data-corner={corner} aria-label={t.exporting.area.resize(t.exporting.area.corners[corner])} onPointerDown={start} {...gesture.pointer} onKeyDown={key} />)}
  </div>
}
