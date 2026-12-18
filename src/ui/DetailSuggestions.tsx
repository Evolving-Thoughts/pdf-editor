import { useContext } from 'react'
import { detailsFor, type Detail } from '../core/profile'
import { DetailsContext } from './detailsContext'
import { t } from '../i18n'

const what = (detail: Detail) => detail.kind === 'other' && detail.label.trim() ? detail.label.trim() : t.details.kinds[detail.kind]

/**
 * Own details that fit a field, under it while it is being filled in. Only a click puts one in; the press keeps the focus
 * in the field. `caption` null: a free text box, every detail fits.
 */
export function DetailSuggestions({ caption, onPick }: { caption: string | null; onPick: (value: string) => void }) {
  const offered = detailsFor(caption, useContext(DetailsContext))
  if (!offered.length) return null
  return <div className="detail-suggest" role="group" aria-label={t.details.suggest}>
    {offered.map(detail => <button key={detail.id} type="button" aria-label={t.details.insert(detail.value, what(detail))}
      onPointerDown={event => event.preventDefault()} onClick={() => onPick(detail.value)}>
      <span className="detail-value">{detail.value}</span><small>{what(detail)}</small>
    </button>)}
  </div>
}
