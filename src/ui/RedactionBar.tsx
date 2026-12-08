import { useEffect, useRef, useState } from 'react'
import type { Redaction } from '../core/redactions'
import type { RedactionRun, RedactionStep } from '../core/redactionRun'
import type { Cut } from '../core/textCover'
import { cutAreasSentence } from '../core/redactionImpact'
import { Icon } from './Icon'
import { KEEP_CLEAR } from './useLockHint'
import { useNarrowPhone } from './device'
import { MoreAbout } from './MoreAbout'
import { HelpLink } from './HelpLink'
import { plainProblem } from '../core/plainProblem'
interface Props { marks: Redaction[]; fill: Redaction['fill']; onFill: (fill: Redaction['fill']) => void; selected: string | null; onRemove: () => void; onClear: () => void; onApply: () => void; busy: boolean
  /** The confirmation is open; opening it starts the dry run (RedactionRun). */
  confirming: boolean
  onConfirming: (open: boolean) => void
  /** The dry run: „Jetzt endgültig schwärzen“ only works once it is `ready`. */
  run: RedactionRun
  /** The dry run's result, one sentence for the precise pages and one per fallback reason (redactionPlanLines). */
  plan?: string[]
  /** What happens to the edits on the affected pages, one whole sentence each (redactionImpactLines). */
  impact?: string[]
  /** How many areas cut text; „Zeile/Wort ganz abdecken“ grows them over their lines and words as one command. */
  cut?: number
  /** `word` when every cut area only ends inside a word or number group; `line` when one cuts glyphs in height. */
  cutKind?: Cut
  onCoverLines?: () => void
  /** Said in place of the hint once, e.g. after the export undid the redaction and covered the words. */
  notice?: string }
const STEPS: Record<RedactionStep, string> = {
  reading: 'Inhalte unter den Bereichen werden entfernt.',
  images: 'Seiten werden als Bild aufgebaut.',
  checking: 'Die Gegenprüfung liest die fertige Datei.',
}
const EMPTY_HINT = 'Zieh einen Rahmen oder markiere Text oder Suchtreffer.'
/** The buttons that resolve a pending redaction; a lock hint elsewhere never covers them. */
const solves = { [KEEP_CLEAR]: '' }
const CUT_TEXT: Record<Cut, { why: string; fix: [string, string]; done: [string, string] }> = {
  line: {
    why: 'Was nur halb bedeckt ist, kann danach lesbar bleiben.',
    fix: ['Zeile ganz abdecken', 'Zeilen ganz abdecken'],
    done: ['Der Bereich deckt jetzt die ganze Zeile ab.', 'Die Bereiche decken jetzt die ganzen Zeilen ab.'],
  },
  word: {
    why: 'Der Rest des Worts oder der Zahlengruppe bleibt danach lesbar.',
    fix: ['Wort ganz abdecken', 'Wörter ganz abdecken'],
    done: ['Der Bereich deckt jetzt das ganze Wort ab.', 'Die Bereiche decken jetzt die ganzen Wörter ab.'],
  },
}

export function RedactionBar({ marks, fill, onFill, selected, onRemove, onClear, onApply, busy, confirming, onConfirming, run, plan = [], impact = [], cut = 0, cutKind = 'line', onCoverLines, notice }: Props) {
  // Said once after „Zeile/Wort ganz abdecken“ while the dialog stays open; cleared when it opens again.
  const [covered, setCovered] = useState<{ count: number; kind: Cut } | null>(null)
  const words = CUT_TEXT[cutKind]
  const narrow = useNarrowPhone()
  const dialog = useRef<HTMLDialogElement>(null), cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (confirming && !element?.open) { element?.showModal(); cancel.current?.focus() }
    if (!confirming && element?.open) element.close()
  }, [confirming])
  const title = `${marks.length} ${marks.length === 1 ? 'Bereich' : 'Bereiche'} vorgemerkt`
  // A cut word is said in the bar too: on narrow widths the label beside the page may only be a mark at its edge.
  const warns = !notice && cut > 0
  const hint = notice ?? (warns ? cutAreasSentence(cut) : 'Noch nicht entfernt. Vor dem Export anwenden oder verwerfen.')
  const ready = run.phase === 'ready'
  const failed = run.phase === 'failed' ? plainProblem(run.message, 'Es wurde nichts geschwärzt.') : null
  // Phones show an icon or a short word; the full words stay the buttons' names. Below 384 px the bin stands beside the sentence,
  // so fill, „Verwerfen“ and „Anwenden …“ share the second row (T28.5); it comes first in the order too, as it is seen.
  const remove = <button className="redaction-remove" disabled={busy || !marks.some(m => m.id === selected)} onClick={onRemove}><Icon name="trash" size={18} className="redaction-short" /><span className="redaction-long">Bereich entfernen</span></button>
  const described = ['redaction-core', ready && plan.length && 'redaction-plan', ready && impact.length && 'redaction-impact', run.phase === 'failed' && 'redaction-failed', cut && 'redaction-cut'].filter(Boolean).join(' ')
  return <section className="redaction-bar" aria-label="Schwärzung vormerken und anwenden">
    <div className="redaction-state">
      <span className="redaction-swatch" aria-hidden="true" />
      {/* At most two lines (app.css); the tooltip keeps the whole sentence where it is cut short. */}
      {marks.length
        ? <p title={`${title} ${hint}`}><strong>{title}</strong><small role="status" className={warns ? 'redaction-bar-cut' : undefined}>{warns && <Icon name="warning" size={14} />}{hint}</small></p>
        : <p title={`Schwärzen. ${EMPTY_HINT}`}><strong>Schwärzen</strong><small>{EMPTY_HINT}</small></p>}
    </div>
    {narrow && remove}
    <label><span className="redaction-fill-label">Füllung</span> <select value={fill} disabled={busy} onChange={e => onFill(e.target.value as Redaction['fill'])}><option value="black">Schwarz</option><option value="white">Weiß · für Ersatztext</option></select></label>
    {!narrow && remove}
    <button {...solves} disabled={busy || !marks.length} onClick={onClear}><span className="redaction-short" aria-hidden="true">Verwerfen</span><span className="redaction-long">Vormerkungen verwerfen</span></button>
    <button {...solves} className="redaction-primary" disabled={busy || !marks.length} onClick={() => { setCovered(null); onConfirming(true) }}><span className="redaction-short" aria-hidden="true">Anwenden …</span><span className="redaction-long">Schwärzung anwenden …</span></button>
    {/* The dry run starts when it opens; the red button waits for its result. Focus starts on „Abbrechen“. */}
    <dialog ref={dialog} className="redaction-confirm" aria-labelledby="redaction-title" aria-describedby={described} onCancel={() => onConfirming(false)} onClose={() => onConfirming(false)}>
      <h2 id="redaction-title">Endgültig schwärzen?</h2>
      <p id="redaction-core" className="redaction-core">Was unter den Bereichen steht, ist danach im Export-PDF endgültig weg.</p>
      <p aria-live="polite" className="redaction-progress">{run.phase === 'planning' ? `Wird geprüft … ${STEPS[run.step]}` : ''}</p>
      {ready && plan.length > 0 && <ul id="redaction-plan" className="redaction-plan">{plan.map(line => <li key={line}>{line}</li>)}</ul>}
      {ready && impact.length > 0 && <ul id="redaction-impact" className="redaction-impact">{impact.map(line => <li key={line}>{line}</li>)}</ul>}
      {failed && <><p id="redaction-failed" role="alert" className="redaction-failed"><Icon name="warning" size={18} /><span>{failed.text}</span></p><MoreAbout help="schwaerzen">{failed.more}</MoreAbout></>}
      {cut > 0 && <div id="redaction-cut" className="redaction-cut">
        <Icon name="warning" size={18} />
        <p><strong>{cutAreasSentence(cut)}</strong> {words.why}</p>
        <button type="button" onClick={() => { onCoverLines?.(); setCovered({ count: cut, kind: cutKind }); cancel.current?.focus() }}>{words.fix[cut === 1 ? 0 : 1]}</button>
      </div>}
      <p role="status" className="redaction-covered">{covered && !cut ? CUT_TEXT[covered.kind].done[covered.count === 1 ? 0 : 1] : ''}</p>
      <p className="redaction-warning"><Icon name="warning" size={18} /><span><strong>Originaldatei und lokale Entwürfe enthalten weiter die vertraulichen Inhalte.</strong> Gib nur das geprüfte Export-PDF weiter.</span></p>
      <details>
        <summary>Was passiert genau?<Icon name="chevron-down" size={16} /></summary>
        <ul>
          <li><strong>Entfernt wird alles unter den Bereichen:</strong> Text, Bilder, Formen, Formularfelder und Anmerkungen, auch Unsichtbares wie weißer oder verdeckter Text. Schriften verlieren die Zeichen, die danach nirgends mehr vorkommen.</li>
          <li><strong>Die Balken bleiben sichtbar.</strong> Wer das PDF ansieht, erkennt, wo etwas geschwärzt wurde und wie groß der Bereich ist. Weiße Bereiche bekommen ein leeres Textfeld für Ersatztext.</li>
          <li><strong>Vor dem Anwenden läuft eine Gegenprüfung:</strong> Sie liest die fertige Datei noch einmal und sucht unter den Bereichen nach Resten. Findet sie etwas, wird die Seite zum Bild; hilft auch das nicht, wird nichts angewendet.</li>
        </ul>
        <HelpLink topic="schwaerzen" />
      </details>
      <div className="redaction-actions"><button ref={cancel} type="button" onClick={() => onConfirming(false)}>Abbrechen</button><button type="button" className="redaction-final" disabled={!ready} onClick={onApply}>Jetzt endgültig schwärzen</button></div>
    </dialog>
  </section>
}
