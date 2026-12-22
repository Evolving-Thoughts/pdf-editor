import { useId } from 'react'
import type { PreparedRedaction } from '../core/pdf/redactDocument'
import type { HintChoice } from '../core/redactionRun'
import { t } from '../i18n'

const CHOICES = ['remove', 'keep'] as const

/** Redacted words are still in hints of fields that stay: the person says what happens to them. Neither is chosen in advance. */
export function HintQuestion({ hints, value, disabled, onChange }: { hints: NonNullable<PreparedRedaction['hints']>; value?: HintChoice; disabled?: boolean; onChange: (choice: HintChoice) => void }) {
  const name = useId()
  const texts = t.exporting.redaction.hints, where = !hints.names.length ? 'tooltips' : !hints.texts.length ? 'names' : 'both'
  return <fieldset className="redaction-hints" disabled={disabled}>
    <legend id="redaction-hints">{texts.question(hints.words, where, hints.fields, hints.pages)}</legend>
    <details>
      <summary>{texts.show}</summary>
      <ul>
        {hints.texts.map(text => <li key={`text ${text}`}>{texts.tooltip(text)}</li>)}
        {hints.names.map(name => <li key={`name ${name}`}>{texts.name(name)}</li>)}
      </ul>
    </details>
    {CHOICES.map(choice => <label key={choice}>
      <input type="radio" name={name} value={choice} checked={value === choice} onChange={() => onChange(choice)} />
      <span>{texts[choice][where]}<small>{texts[`${choice}Why`][where]}</small></span>
    </label>)}
  </fieldset>
}
