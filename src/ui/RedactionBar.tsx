import { useEffect, useRef, useState } from 'react'
import type { Redaction } from '../core/redactions'
import type { Cut } from '../core/textCover'
import { Icon } from './Icon'
import { KEEP_CLEAR } from './useLockHint'
interface Props { marks: Redaction[]; fill: Redaction['fill']; onFill: (fill: Redaction['fill']) => void; selected: string | null; onRemove: () => void; onClear: () => void; onApply: () => void; busy: boolean
  /** What happens to the edits on the affected pages, one whole sentence each (redactionImpactLines). */
  impact?: string[]
  /** How many areas cut text; „Zeile/Wort ganz abdecken“ grows them over their lines and words as one command. */
  cut?: number
  /** `word` when every cut area only ends inside a word or number group; `line` when one cuts glyphs in height. */
  cutKind?: Cut
  onCoverLines?: () => void
  /** Said in place of the hint once, e.g. after the export undid the redaction and covered the words. */
  notice?: string }
const EMPTY_HINT = 'Zieh einen Rahmen über alles, was verschwinden soll, oder markiere Text oder Suchtreffer.'
/** The buttons that resolve a pending redaction; a lock hint elsewhere never covers them. */
const solves = { [KEEP_CLEAR]: '' }
const CUT_TEXT: Record<Cut, { one: string; many: (count: number) => string; why: string; fix: [string, string]; done: [string, string] }> = {
  line: {
    one: '1 Bereich schneidet Text an.', many: count => `${count} Bereiche schneiden Text an.`,
    why: 'Was nur halb bedeckt ist, kann danach lesbar bleiben.',
    fix: ['Zeile ganz abdecken', 'Zeilen ganz abdecken'],
    done: ['Der Bereich deckt jetzt die ganze Zeile ab.', 'Die Bereiche decken jetzt die ganzen Zeilen ab.'],
  },
  word: {
    one: '1 Bereich endet mitten in einem Wort.', many: count => `${count} Bereiche enden mitten in einem Wort.`,
    why: 'Der Rest des Worts oder der Zahlengruppe bleibt danach lesbar.',
    fix: ['Wort ganz abdecken', 'Wörter ganz abdecken'],
    done: ['Der Bereich deckt jetzt das ganze Wort ab.', 'Die Bereiche decken jetzt die ganzen Wörter ab.'],
  },
}

export function RedactionBar({ marks, fill, onFill, selected, onRemove, onClear, onApply, busy, impact = [], cut = 0, cutKind = 'line', onCoverLines, notice }: Props) {
  // Said once after „Zeile/Wort ganz abdecken“ while the dialog stays open; cleared when it opens again.
  const [covered, setCovered] = useState<{ count: number; kind: Cut } | null>(null)
  const words = CUT_TEXT[cutKind]
  const [confirm, setConfirm] = useState(false), dialog = useRef<HTMLDialogElement>(null), cancel = useRef<HTMLButtonElement>(null), count = new Set(marks.map(m => m.pageId)).size
  useEffect(() => {
    const element = dialog.current
    if (confirm && !element?.open) { element?.showModal(); cancel.current?.focus() }
    if (!confirm && element?.open) element.close()
  }, [confirm])
  const title = `${marks.length} ${marks.length === 1 ? 'Bereich' : 'Bereiche'} vorgemerkt`
  const hint = notice ?? 'Noch nicht entfernt. Zum Exportieren zuerst anwenden oder verwerfen.'
  const pages = count === 1 ? 'Die betroffene Seite wird' : `Die ${count} betroffenen Seiten werden`
  return <section className="redaction-bar" aria-label="Schwärzung vormerken und anwenden">
    <div className="redaction-state">
      <span className="redaction-swatch" aria-hidden="true" />
      {/* At most two lines (app.css); the tooltip keeps the whole sentence where it is cut short. */}
      {marks.length
        ? <p title={`${title} ${hint}`}><strong>{title}</strong><small role="status">{hint}</small></p>
        : <p title={`Schwärzen. ${EMPTY_HINT}`}><strong>Schwärzen</strong><small>{EMPTY_HINT}</small></p>}
    </div>
    <label><span className="redaction-fill-label">Füllung</span> <select value={fill} disabled={busy} onChange={e => onFill(e.target.value as Redaction['fill'])}><option value="black">Schwarz</option><option value="white">Weiß · für Ersatztext</option></select></label>
    {/* Phones show an icon or a short word; the full words stay the buttons' names. */}
    <button className="redaction-remove" disabled={busy || !marks.some(m => m.id === selected)} onClick={onRemove}><Icon name="trash" size={18} className="redaction-short" /><span className="redaction-long">Bereich entfernen</span></button>
    <button {...solves} disabled={busy || !marks.length} onClick={onClear}><span className="redaction-short" aria-hidden="true">Verwerfen</span><span className="redaction-long">Vormerkungen verwerfen</span></button>
    <button {...solves} className="redaction-primary" disabled={busy || !marks.length} onClick={() => { setCovered(null); setConfirm(true) }}><span className="redaction-short" aria-hidden="true">Anwenden …</span><span className="redaction-long">Schwärzung anwenden …</span></button>
    {/* Short for frequent use: the core sentence, the warning and the red button at once; the rest on request. Focus starts on „Abbrechen“. */}
    <dialog ref={dialog} className="redaction-confirm" aria-labelledby="redaction-title" aria-describedby={['redaction-core', impact.length && 'redaction-impact', cut && 'redaction-cut'].filter(Boolean).join(' ')} onCancel={() => setConfirm(false)} onClose={() => setConfirm(false)}>
      <h2 id="redaction-title">Endgültig schwärzen?</h2>
      <p id="redaction-core" className="redaction-core">{pages} als Bild neu aufgebaut. Was unter den Bereichen steht, ist danach im Export-PDF endgültig weg.</p>
      {impact.length > 0 && <ul id="redaction-impact" className="redaction-impact">{impact.map(line => <li key={line}>{line}</li>)}</ul>}
      {cut > 0 && <div id="redaction-cut" className="redaction-cut">
        <Icon name="warning" size={18} />
        <p><strong>{cut === 1 ? words.one : words.many(cut)}</strong> {words.why}</p>
        <button type="button" onClick={() => { onCoverLines?.(); setCovered({ count: cut, kind: cutKind }); cancel.current?.focus() }}>{words.fix[cut === 1 ? 0 : 1]}</button>
      </div>}
      <p role="status" className="redaction-covered">{covered && !cut ? CUT_TEXT[covered.kind].done[covered.count === 1 ? 0 : 1] : ''}</p>
      <p className="redaction-warning"><Icon name="warning" size={18} /><span><strong>Originaldatei und lokale Entwürfe enthalten weiter die vertraulichen Inhalte.</strong> Gib nur das geprüfte Export-PDF weiter.</span></p>
      <details>
        <summary>Was passiert genau?<Icon name="chevron-down" size={16} /></summary>
        <ul>
          <li>Die <strong>ganzen betroffenen Seiten</strong> werden zu einem Bild in Druckqualität (300 dpi), auch Textfelder, Bilder und Formularfelder darauf. Ihr Text ist dort danach nicht mehr markier- oder durchsuchbar, Ergänzungen und Felder sind nicht mehr einzeln bearbeitbar.</li>
          <li>Kommentare bleiben echte Kommentare. Liegt ihr Pin oder ihre Notiz in einem geschwärzten Bereich, entfallen sie, damit nichts vom Geschwärzten durchsickert.</li>
          <li>Alle anderen Seiten bleiben unverändert, ihr Text bleibt durchsuchbar.</li>
          <li>Geschwärzt wird nur, was vorgemerkt ist. Prüfe, ob dieselben Angaben noch an anderen Stellen im Dokument stehen, zum Beispiel mit der Suche.</li>
          <li>Auf weißen Bereichen entstehen anschließend leere Textfelder für Ersatztext. Sie bleiben echter Text; Schrift und Position sind nur eine Näherung und lassen sich anpassen.</li>
          <li>Beim Export entfallen außerdem Dokumentangaben (Titel, Autor), Link-Aktionen und unsichtbare Formularwerte. PDF-Bestandteile, die sich nicht sicher prüfen lassen, werden abgelehnt statt still übernommen.</li>
          <li>Rückgängig stellt den vorherigen Stand auf diesem Gerät wieder her.</li>
        </ul>
      </details>
      <div className="redaction-actions"><button ref={cancel} type="button" onClick={() => setConfirm(false)}>Abbrechen</button><button type="button" className="redaction-final" onClick={() => { setConfirm(false); onApply() }}>Jetzt endgültig schwärzen</button></div>
    </dialog>
  </section>
}
