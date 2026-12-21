import { useId } from 'react'
import type { Redaction } from '../core/redactions'
import type { SharedFill } from '../core/redactionPreview'
import { t } from '../i18n'

const FILLS = ['black', 'white'] as const

/** „Füllung: Schwarz | Weiß“ as two segments of one radio group; with `mixed` neither is chosen until one is picked. */
export function FillChoice({ value, onChange, disabled, className }: { value: SharedFill; onChange: (fill: Redaction['fill']) => void; disabled?: boolean; className?: string }) {
  const name = useId()
  const texts = t.exporting.redaction
  return <fieldset className={`fill-choice${className ? ` ${className}` : ''}`} disabled={disabled}>
    <legend className="fill-choice-legend">{texts.fill}</legend>
    <span className="fill-choice-segments">
      {FILLS.map(fill => <label key={fill} title={fill === 'white' ? texts.white : undefined}>
        <input type="radio" name={name} value={fill} checked={value === fill} onChange={() => onChange(fill)} />
        <span className="fill-chip" data-fill={fill} aria-hidden="true" />
        <span className="fill-choice-word">{fill === 'black' ? texts.black : texts.whiteShort}</span>
      </label>)}
    </span>
  </fieldset>
}
