import { nativeDisplayFontSize } from '../core/pdf/acroForm'
import { useRef } from 'react'
import { createId } from '../core/model'
import { setNativeFieldValue, shownFieldValue, type NativeFieldValue, type NativeWidget } from '../core/forms'
import type { EditorStore } from '../core/editorStore'
import { errorText, t } from '../i18n'
import { PRESS_SURFACE } from './focusPlace'
import { DetailSuggestions } from './DetailSuggestions'
import { useFocusWithin } from './detailsContext'
import { keepFocusOnPage } from './objectFocus'
function NativeControl({ field, store, interactive, zoom, onSelect, onError }: { field: NativeWidget; store: EditorStore; interactive: boolean; zoom: number; onSelect: (id: string | null) => void; onError?: (message: string) => void }) {
  const session = useRef('')
  const stored = store.state.formValues?.[field.key], value = shownFieldValue(field, stored)
  const label = (text: string) => field.options?.find(option => option.value === text)?.label ?? text
  const single = Array.isArray(value) ? value[0] ?? '' : String(value)
  // An editable list shows what is typed as it is typed, even while it happens to be the value of an entry.
  const written = field.editable ? (typeof stored === 'string' ? stored : label(single)) : single
  const disabled = !interactive || field.readOnly
  const [filling, within] = useFocusWithin()
  const text = field.kind === 'text' && !field.password
  const change = (next: NativeFieldValue) => {
    try { store.dispatch(setNativeFieldValue(store.state, field, next, session.current)); }
    catch (e) { onError?.(errorText(e, t.pages.form.failed)) }
  }
  const shared = {
    'aria-label': field.option === undefined ? field.label : `${field.label}: ${label(field.option)}`,
    title: t.pages.form.title(field.label, field.readOnly),
    disabled,
    onFocus: () => { session.current = createId(); onSelect(null) },
    // Esc ends the entry like in a textbox (T28.1): what was typed stays (one undo takes it back) and the focus stays on the page.
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      event.stopPropagation()
      if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
      event.preventDefault()
      const page = event.currentTarget.closest('.pages .page')
      event.currentTarget.blur(); keepFocusOnPage(page)
    },
    style: { fontSize: nativeDisplayFontSize(field, value) * zoom, textAlign: field.alignment },
  }
  return <div className="native-widget" {...PRESS_SURFACE} style={{ left: field.x * zoom, top: field.y * zoom, width: field.width * zoom, height: field.height * zoom, pointerEvents: disabled ? 'none' : 'auto' }}
    onDrop={event => event.stopPropagation()} {...within}>
    <div className="native-widget-content" style={{ width: field.inputWidth * zoom, height: field.inputHeight * zoom, transform: `translate(-50%,-50%) rotate(${field.rotation}deg)` }}>
    {field.kind === 'checkbox' ? <input {...shared} type="checkbox" checked={field.option === undefined ? value === true : value === field.option}
        onChange={e => change(field.option === undefined ? e.target.checked : e.target.checked ? field.option : '')} />
      : field.kind === 'radio' ? <input {...shared} type="radio" name={field.key} checked={value === field.option} onChange={() => change(field.option ?? '')} />
      : field.kind === 'choice' && !field.editable ? <select {...shared} multiple={field.multiple} value={field.multiple ? Array.isArray(value) ? value : [String(value)] : single}
          onChange={e => change(field.multiple ? Array.from(e.target.selectedOptions, option => option.value) : e.target.value)}>
          {!field.multiple && !field.options?.some(option => option.value === '') && <option value="">—</option>}{field.options?.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      : field.multiline ? <textarea {...shared} maxLength={field.maxLength} value={String(value)} onChange={e => change(e.target.value)} />
      : <input {...shared} type={field.password ? 'password' : 'text'} maxLength={field.maxLength} value={written} onChange={e => change(e.target.value)} />}
    </div>
    {text && !disabled && filling && value === '' && <DetailSuggestions caption={`${field.name} ${field.label}`}
      onPick={next => { session.current = createId(); change(field.maxLength ? next.slice(0, field.maxLength) : next) }} />}
  </div>
}
export function NativeFormLayer({ fields, store, interactive, highlight, zoom, onSelect, onError }: { fields: NativeWidget[]; store: EditorStore; interactive: boolean; highlight: boolean; zoom: number; onSelect: (id: string | null) => void; onError?: (message: string) => void }) {
  return <div className={`native-form-layer${highlight && interactive ? ' highlighted' : ''}`}>
    {fields.map(field => <NativeControl key={field.id} {...{ field, store, interactive, zoom, onSelect, onError }} />)}
  </div>
}
