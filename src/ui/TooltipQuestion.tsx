import { useId } from 'react'
import type { PreparedRedaction } from '../core/pdf/redactDocument'
import type { TooltipChoice } from '../core/redactionRun'
import { t } from '../i18n'

const CHOICES = ['remove', 'keep'] as const

/** Redacted words are still in tooltips of fields that stay: the person says what happens to them. Neither is chosen in advance. */
export function TooltipQuestion({ tooltips, value, disabled, onChange }: { tooltips: NonNullable<PreparedRedaction['tooltips']>; value?: TooltipChoice; disabled?: boolean; onChange: (choice: TooltipChoice) => void }) {
  const name = useId()
  const texts = t.exporting.redaction.tooltips
  return <fieldset className="redaction-tooltips" disabled={disabled}>
    <legend id="redaction-tooltips">{texts.question(tooltips.words, tooltips.fields, tooltips.pages)}</legend>
    <details>
      <summary>{texts.show}</summary>
      <ul>{tooltips.texts.map(text => <li key={text}>{text}</li>)}</ul>
    </details>
    {CHOICES.map(choice => <label key={choice}>
      <input type="radio" name={name} value={choice} checked={value === choice} onChange={() => onChange(choice)} />
      <span>{texts[choice]}<small>{texts[`${choice}Why`]}</small></span>
    </label>)}
  </fieldset>
}
