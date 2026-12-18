import { useId } from 'react'
import type { WordKeep } from '../core/initials'
import { t } from '../i18n'

/** „Wörter schwärzen: ganz / bis auf den Anfangsbuchstaben“ (T39.12), with the honest note while initials stay. */
export function WordKeepChoice({ value, onChange, disabled, compact }: { value: WordKeep; onChange: (keep: WordKeep) => void; disabled?: boolean; compact?: boolean }) {
  const noteId = useId()
  const texts = t.app.wordKeep
  return <div className="word-keep">
    <label>
      <span className={compact ? 'word-keep-label' : undefined}>{texts.label}</span>{' '}
      <select value={value} disabled={disabled} aria-describedby={value === 'initials' ? noteId : undefined} title={compact && value === 'initials' ? texts.note : undefined}
        onChange={event => onChange(event.target.value === 'initials' ? 'initials' : 'whole')}>
        <option value="whole">{texts.whole}</option>
        <option value="initials">{texts.initials}</option>
      </select>
    </label>
    {/* In a bar the note would change its height: there it is the select's description and tooltip. */}
    {value === 'initials' && <p id={noteId} className={compact ? 'visually-hidden' : 'search-note word-keep-note'}>{texts.note}</p>}
  </div>
}
