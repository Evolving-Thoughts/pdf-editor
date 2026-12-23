// Form fields on the page (T39.4): filled in with „Auswählen“ and „Ausfüllen“ like the fields of a form PDF, moved, resized,
// renamed and deleted with the tool „Formularfeld“. Suggestions lie dashed over the page; writing into one or ticking it makes
// it a field. Every change is one command; the suggestions themselves are no change (core/formFields).
import { useEffect, useRef, useState } from 'react'
import type { EditorStore } from '../core/editorStore'
import { moveImage, resizeImage, type Bounds, type Corner } from '../core/images/geometry'
import { createId, type FieldOverlay } from '../core/model'
import type { GestureStep } from '../core/objectDrag'
import { addFields, fieldFontSize, fieldFromSuggestion, renameField, setFieldValue, uncovered } from '../core/formFields/fields'
import type { Suggestion } from '../core/formFields/detect'
import { crowdedActions } from '../core/formFields/crowded'
import type { FieldSuggestions } from '../core/formFields/suggestionSession'
import { boxStyle, pageRectOf } from '../core/rects'
import { pageRectToScreen, textRectToScreen } from '../core/viewport'
import { usePageObjects, useSettle } from './carryDrag'
import { FloatingBar } from './FloatingBar'
import { PRESS_SURFACE } from './focusPlace'
import { Icon } from './Icon'
import { ObjectGrips } from './ObjectGrips'
import type { Tool } from './tools'
import { useObjectDrag } from './useObjectDrag'
import { usePageSuggestions } from './useFieldSuggestions'
import { DetailSuggestions } from './DetailSuggestions'
import { useFocusWithin } from './detailsContext'
import { t } from '../i18n'

/** Filling in: the tools that write into fields. */
const fillsFields = (tool: Tool) => tool === 'select' || tool === 'text'
/** Where suggestions show: while filling in and with the tool „Formularfeld“. */
const showsSuggestions = (tool: Tool) => fillsFields(tool) || tool === 'field'

/** The field made from a suggestion takes the focus when it appears, with the caret after what was typed. */
const focusWhenShown = new Set<string>()

interface Frame { x: number; y: number; width: number; height: number; rotation: number; lockAspectRatio: boolean }
const frameOf = (field: FieldOverlay): Frame => ({ x: field.x, y: field.y, width: field.width, height: field.height, rotation: 0, lockAspectRatio: field.field === 'checkbox' })
interface Gesture { before: Frame; corner?: Corner }

export function FieldView({ field, zoom, pageSize, selected, tool, store, onSelect }: {
  field: FieldOverlay; zoom: number; pageSize: Bounds; selected: boolean; tool: Tool; store: EditorStore; onSelect: (id: string | null) => void
}) {
  const anchor = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const typing = useRef(createId())
  const objects = usePageObjects(), settle = useSettle()
  const editing = tool === 'field', active = editing && selected
  const gesture = useObjectDrag<Gesture, Frame>({
    id: field.id, scene: () => ({ zoom, version: store.getVersion(), tool, active }),
    next: ({ data, dx, dy }: GestureStep<Gesture>) => ({ ...data.before, ...(data.corner ? resizeImage(data.before, data.corner, dx, dy, pageSize) : moveImage(data.before, dx, dy, pageSize)) }),
    commit: (_next, { data, dx, dy }) => data.corner ? objects.resize(field.id, data.corner, { dx, dy }, 'drag') : objects.move([field.id], { dx, dy }),
    carry: data => data.corner ? null : [field.id],
  })
  const shown = gesture.shown ?? frameOf(field)
  useEffect(() => {
    if (!focusWhenShown.has(field.id) || !input.current) return
    focusWhenShown.delete(field.id)
    input.current.focus({ preventScroll: true })
    if (field.field === 'text') input.current.setSelectionRange(input.current.value.length, input.current.value.length)
  })
  const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (!editing) return
    const corner = event.currentTarget.dataset.corner as Corner | undefined
    if (!gesture.begin(event, { before: frameOf(field), corner })) return
    onSelect(field.id)
    ;(corner ? event.currentTarget : anchor.current)?.focus({ preventScroll: true })
  }
  const write = (value: string | boolean) => store.dispatch(setFieldValue(store.state, field.id, value, typing.current))
  const [filling, within] = useFocusWithin()
  const font = fieldFontSize(field) * zoom
  const multiline = field.field === 'text' && field.height >= fieldFontSize(field) * 2.4
  const box = boxStyle(pageRectToScreen(pageRectOf(shown), pageSize.height, zoom))
  if (!editing) {
    const fills = fillsFields(tool)
    return <div className="field-overlay" data-field-id={field.id} data-field={field.field} style={fills ? box : { ...box, pointerEvents: 'none' }} {...(fills ? PRESS_SURFACE : {})} {...within}>
      {field.field === 'checkbox'
        ? <input ref={input} type="checkbox" aria-label={field.name} checked={field.value === true} disabled={!fills}
          onFocus={() => { typing.current = createId() }} onChange={event => write(event.currentTarget.checked)} />
        : multiline
          ? <textarea ref={input} aria-label={field.name} value={String(field.value)} readOnly={!fills} tabIndex={fills ? 0 : -1} style={{ fontSize: font }}
            onFocus={() => { typing.current = createId() }} onChange={event => write(event.currentTarget.value)} />
          : <input ref={input} type="text" aria-label={field.name} value={String(field.value)} readOnly={!fills} tabIndex={fills ? 0 : -1} style={{ fontSize: font }}
            onFocus={() => { typing.current = createId() }} onChange={event => write(event.currentTarget.value)} />}
      {fills && filling && field.field === 'text' && field.value === '' && <DetailSuggestions caption={field.name} onPick={value => { write(value); input.current?.focus() }} />}
    </div>
  }
  return <div ref={anchor} className={`field-overlay editing${active ? ' selected' : ''}`} data-field-id={field.id} data-field={field.field}
    tabIndex={0} role="group" aria-label={t.objects.field.named(field.name)} style={box}
    onFocus={event => { if (event.target === event.currentTarget) onSelect(field.id) }}
    onPointerDown={onPointerDown} {...gesture.pointer}>
    <span className="field-name" style={{ fontSize: Math.min(font, 12) }} aria-hidden="true">{field.field === 'checkbox' ? '' : field.name}</span>
    {active && <ObjectGrips corners={corner => t.objects.field.scale(t.objects.corners[corner])}
      onPointerDown={onPointerDown} onCorner={(corner, step) => objects.resize(field.id, corner, step, 'keys')} />}
    {active && <FieldOptions field={field} anchor={anchor} store={store} onDelete={() => settle(objects.remove([field.id]))} />}
  </div>
}

function FieldOptions({ field, anchor, store, onDelete }: { field: FieldOverlay; anchor: React.RefObject<HTMLDivElement | null>; store: EditorStore; onDelete: () => void }) {
  const [name, setName] = useState<string | null>(null)
  const commit = () => {
    if (name !== null) { const command = renameField(store.state, field.id, name); if (command) store.dispatch(command) }
    setName(null)
  }
  return <FloatingBar anchor={anchor} className="minibar field-options" label={t.objects.field.options(field.name)} dock>
    <label className="field-rename">{t.objects.field.name}
      <input type="text" value={name ?? field.name} aria-description={t.objects.field.nameHint}
        onFocus={event => setName(event.currentTarget.value)} onChange={event => setName(event.currentTarget.value)} onBlur={commit}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') { event.preventDefault(); commit(); anchor.current?.focus({ preventScroll: true }) }
          if (event.key === 'Escape') { event.preventDefault(); setName(null); anchor.current?.focus({ preventScroll: true }) }
        }} />
    </label>
    <button type="button" aria-label={t.objects.field.delete} data-tip={t.objects.field.deleteTip} onClick={onDelete}>
      <Icon name="trash" size={20} />
    </button>
  </FloatingBar>
}

/** The suggestions of one page, dashed over it; the fields already there cover theirs. */
export function FieldSuggestionLayer({ session, pageId, pageSize, zoom, tool, store, onSelect }: {
  session: FieldSuggestions; pageId: string; pageSize: Bounds; zoom: number; tool: Tool; store: EditorStore; onSelect: (id: string | null) => void
}) {
  const page = usePageSuggestions(session, pageId)
  if (page?.kind !== 'ready' || !showsSuggestions(tool)) return null
  const shown = uncovered(page.suggestions, store.state.overlays, pageId, pageSize.height)
  const accept = (suggestion: Suggestion, value?: string | boolean) => {
    const taken = session.take(pageId, suggestion.id)
    if (!taken) return
    const made = fieldFromSuggestion(taken, pageId, pageSize.height, value)
    store.dispatch(addFields([made]))
    if (tool === 'field' && value === undefined) onSelect(made.id)
    else focusWhenShown.add(made.id)
  }
  const crowded = crowdedActions(shown, zoom)
  return <>{shown.map(suggestion => <SuggestionView key={suggestion.id} suggestion={suggestion} crowded={crowded.has(suggestion.id)} zoom={zoom} fills={fillsFields(tool)}
    onAccept={value => accept(suggestion, value)} onDismiss={() => session.dismiss(pageId, [suggestion.id])} />)}</>
}

/** One suggestion. While filling in, a text one offers own details like a field (T39.3); one click takes it with the value. */
function SuggestionView({ suggestion, crowded, zoom, fills, onAccept, onDismiss }: {
  suggestion: Suggestion; crowded: boolean; zoom: number; fills: boolean; onAccept: (value?: string | boolean) => void; onDismiss: () => void
}) {
  const [focused, within] = useFocusWithin()
  const box = boxStyle(textRectToScreen({ left: suggestion.rect.left, top: suggestion.rect.top, right: suggestion.rect.right, bottom: suggestion.rect.bottom }, zoom))
  return <div className="field-suggestion" data-field={suggestion.field} data-suggestion-id={suggestion.id} data-crowded={crowded || undefined} style={box} {...PRESS_SURFACE} {...within}>
    {suggestion.field === 'checkbox'
      ? <input type="checkbox" checked={false} aria-label={t.objects.field.suggestion(suggestion.name)} aria-description={t.objects.field.typeToAccept}
        onChange={() => onAccept(true)} />
      : <input type="text" value="" aria-label={t.objects.field.suggestion(suggestion.name)} aria-description={t.objects.field.typeToAccept}
        style={{ fontSize: fieldFontSize({ height: suggestion.rect.bottom - suggestion.rect.top }) * zoom }}
        onChange={event => { if (event.currentTarget.value) onAccept(event.currentTarget.value) }} />}
    <span className="field-suggestion-actions">
      <button type="button" aria-label={t.objects.field.accept(suggestion.name)} data-tip={t.objects.field.accept(suggestion.name)} onClick={() => onAccept()}>
        <Icon name="check" size={14} />
      </button>
      <button type="button" aria-label={t.objects.field.dismiss(suggestion.name)} data-tip={t.objects.field.dismiss(suggestion.name)} onClick={onDismiss}>
        <Icon name="close" size={14} />
      </button>
    </span>
    {fills && focused && suggestion.field === 'text' && <DetailSuggestions caption={suggestion.name} onPick={value => onAccept(value)} />}
  </div>
}

/**
 * The bar of the tool „Formularfeld“ and of the suggestions on the page in view: what a new field becomes, how many fields
 * were found there and that they need checking, and „Alle übernehmen“ / „Alle verwerfen“ for that page.
 */
export function FieldBanner({ session, store, tool, pageId, pageIndex, pageHeight, kind, onKind }: {
  session: FieldSuggestions; store: EditorStore; tool: Tool; pageId: string | undefined; pageIndex: number; pageHeight: number
  kind: FieldOverlay['field']; onKind: (kind: FieldOverlay['field']) => void
}) {
  const page = usePageSuggestions(session, pageId ?? '')
  const shown = pageId && page?.kind === 'ready' && showsSuggestions(tool) ? uncovered(page.suggestions, store.state.overlays, pageId, pageHeight) : []
  if (tool !== 'field' && !shown.length) return null
  const acceptAll = () => {
    if (!pageId) return
    const taken = uncovered(session.takeAll(pageId), store.state.overlays, pageId, pageHeight)
    if (taken.length) store.dispatch(addFields(taken.map(suggestion => fieldFromSuggestion(suggestion, pageId, pageHeight))))
  }
  return <div className="lift-banner field-banner" role="group" aria-label={t.tools.field.label}>
    {tool === 'field' && <div className="field-kinds" role="group" aria-label={t.objects.field.kind}>
      {(['text', 'checkbox'] as const).map(choice => <button key={choice} type="button" aria-pressed={kind === choice} onClick={() => onKind(choice)}>
        {choice === 'text' ? t.objects.field.text : t.objects.field.checkbox}
      </button>)}
    </div>}
    <span role="status">{shown.length ? t.objects.field.found(shown.length, pageIndex + 1) : t.objects.field.draw}
      {shown.length > 0 && <small>{t.objects.field.typeToAccept}</small>}</span>
    {shown.length > 0 && <>
      <button type="button" className="field-dismiss-all" onClick={() => pageId && session.dismiss(pageId)}>{t.objects.field.dismissAll}</button>
      <button type="button" className="field-accept-all" onClick={acceptAll}>{t.objects.field.acceptAll}</button>
    </>}
  </div>
}
