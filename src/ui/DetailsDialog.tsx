import { useRef, useState, useSyncExternalStore } from 'react'
import { createId } from '../core/model'
import { DETAIL_KINDS, type Detail, type DetailKind, type DetailsSession, type DetailsState } from '../core/profile'
import { t } from '../i18n'
import { Icon } from './Icon'
import { useModalDialog } from './useModalDialog'

const blank = (kind: DetailKind = 'name'): Detail => ({ id: createId(), kind, label: '', value: '' })
/** The rows to edit, once the stored details are read; before that there is nothing to edit or save. */
const rowsOf = (state: DetailsState): Detail[] | null =>
  state.kind !== 'ready' ? null : state.details.length ? state.details : [blank('firstName'), blank('lastName')]

/** Edits the own details (T39.3). Opened only with an open vault; „Speichern“ writes them sealed, nothing else is kept. */
export function DetailsDialog({ details, onDone }: { details: DetailsSession; onDone: (saved: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useModalDialog(dialog)
  const state = useSyncExternalStore(details.subscribe, details.getState)
  const [rows, setRows] = useState<Detail[] | null>(() => rowsOf(state))
  // Read after the dialog opened (another read replaced the first): fill it then, not with empty rows.
  if (rows === null && state.kind === 'ready') setRows(rowsOf(state))
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const shown = problem ?? (state.kind === 'failed' ? t.details.unreadable : null)
  const ready = rows !== null && state.kind === 'ready'
  const change = (id: string, patch: Partial<Detail>) => setRows(list => list && list.map(row => row.id === id ? { ...row, ...patch } : row))
  const name = (row: Detail) => row.kind === 'other' && row.label.trim() ? row.label.trim() : t.details.kinds[row.kind]
  const save = async () => {
    if (!ready) return
    setBusy(true)
    setProblem(null)
    try {
      await details.save(rows)
      onDone(true)
    } catch {
      setProblem(t.details.notSaved)
      setBusy(false)
    }
  }
  return (
    <dialog ref={dialog} className="password-dialog details-dialog" aria-labelledby="details-title" aria-busy={busy || state.kind === 'checking' || undefined}
      onCancel={event => { event.preventDefault(); onDone(false) }}>
      <form onSubmit={event => { event.preventDefault(); void save() }}>
        <h2 id="details-title"><Icon name="lock" size={20} />{t.details.title}</h2>
        <p>{t.details.lead}</p>
        <ul className="details-rows">
          {(rows ?? []).map(row => <li key={row.id} className="details-row">
            <label>{t.details.kind}
              <select value={row.kind} onChange={event => change(row.id, { kind: event.target.value as DetailKind })}>
                {DETAIL_KINDS.map(kind => <option key={kind} value={kind}>{t.details.kinds[kind]}</option>)}
              </select>
            </label>
            {row.kind === 'other' && <label>{t.details.label}
              <input type="text" value={row.label} placeholder={t.details.labelHint} onChange={event => change(row.id, { label: event.target.value })} />
            </label>}
            <label>{t.details.value}
              <input type="text" name={`detail-${row.kind}`} autoComplete="off" value={row.value} aria-label={name(row)}
                onChange={event => change(row.id, { value: event.target.value })} />
            </label>
            <button type="button" className="details-remove" aria-label={t.details.remove(name(row))} data-tip={t.details.remove(name(row))}
              onClick={() => setRows(list => list && list.filter(other => other.id !== row.id))}><Icon name="trash" size={18} /></button>
          </li>)}
        </ul>
        <button type="button" className="details-add" disabled={!ready} onClick={() => setRows(list => list && [...list, blank('other')])}>
          <Icon name="plus" size={16} />{t.details.add}</button>
        {shown && <p role="alert" className="vault-problem">{shown}</p>}
        <div className="password-actions">
          <button type="button" onClick={() => onDone(false)}>{t.details.cancel}</button>
          <button type="submit" className="vault-go" disabled={busy || !ready}>{t.details.save}</button>
        </div>
      </form>
    </dialog>
  )
}
