import { useEffect, useRef, useState } from 'react'
import type { Redaction } from '../core/redactions'
import { Icon } from './Icon'
import { KEEP_CLEAR } from './useLockHint'
interface Props { marks: Redaction[]; fill: Redaction['fill']; onFill: (fill: Redaction['fill']) => void; selected: string | null; onRemove: () => void; onClear: () => void; onApply: () => void; busy: boolean
  /** What happens to the edits on the affected pages, one whole sentence each (redactionImpactLines). */
  impact?: string[]
  /** How many areas cut text; „Zeile ganz abdecken“ grows them over their lines as one command. */
  cut?: number
  onCoverLines?: () => void }
/** The buttons that resolve a pending redaction; a lock hint elsewhere never covers them. */
const solves = { [KEEP_CLEAR]: '' }
export function RedactionBar({ marks, fill, onFill, selected, onRemove, onClear, onApply, busy, impact = [], cut = 0, onCoverLines }: Props) {
  // Said once after „Zeile ganz abdecken“ while the dialog stays open; cleared when it opens again.
  const [covered, setCovered] = useState(0)
  const [confirm, setConfirm] = useState(false), dialog = useRef<HTMLDialogElement>(null), cancel = useRef<HTMLButtonElement>(null), count = new Set(marks.map(m => m.pageId)).size
  useEffect(() => {
    const element = dialog.current
    if (confirm && !element?.open) { element?.showModal(); cancel.current?.focus() }
    if (!confirm && element?.open) element.close()
  }, [confirm])
  const pages = count === 1 ? 'Die betroffene Seite wird' : `Die ${count} betroffenen Seiten werden`
  return <section className="redaction-bar" aria-label="Schwärzung vormerken und anwenden">
    <div className="redaction-state">
      <span className="redaction-swatch" aria-hidden="true" />
      {marks.length
        ? <p><strong>{marks.length} {marks.length === 1 ? 'Bereich' : 'Bereiche'} vorgemerkt</strong><small>Noch nicht entfernt. Zum Exportieren zuerst anwenden oder verwerfen.</small></p>
        : <p><strong>Schwärzen</strong><small>Zieh einen Rahmen über alles, was verschwinden soll. Markierten Text oder Suchtreffer kannst du auch direkt vormerken.</small></p>}
    </div>
    <label><span className="redaction-fill-label">Füllung</span> <select value={fill} disabled={busy} onChange={e => onFill(e.target.value as Redaction['fill'])}><option value="black">Schwarz</option><option value="white">Weiß · für Ersatztext</option></select></label>
    {/* Phones show an icon or a short word; the full words stay the buttons' names. */}
    <button className="redaction-remove" disabled={busy || !marks.some(m => m.id === selected)} onClick={onRemove}><Icon name="trash" size={18} className="redaction-short" /><span className="redaction-long">Bereich entfernen</span></button>
    <button {...solves} disabled={busy || !marks.length} onClick={onClear}><span className="redaction-short" aria-hidden="true">Verwerfen</span><span className="redaction-long">Vormerkungen verwerfen</span></button>
    <button {...solves} className="redaction-primary" disabled={busy || !marks.length} onClick={() => { setCovered(0); setConfirm(true) }}><span className="redaction-short" aria-hidden="true">Anwenden …</span><span className="redaction-long">Schwärzung anwenden …</span></button>
    {/* Short for frequent use: the core sentence, the warning and the red button at once; the rest on request. Focus starts on „Abbrechen“. */}
    <dialog ref={dialog} className="redaction-confirm" aria-labelledby="redaction-title" aria-describedby={['redaction-core', impact.length && 'redaction-impact', cut && 'redaction-cut'].filter(Boolean).join(' ')} onCancel={() => setConfirm(false)} onClose={() => setConfirm(false)}>
      <h2 id="redaction-title">Endgültig schwärzen?</h2>
      <p id="redaction-core" className="redaction-core">{pages} als Bild neu aufgebaut. Was unter den Bereichen steht, ist danach im Export-PDF endgültig weg.</p>
      {impact.length > 0 && <ul id="redaction-impact" className="redaction-impact">{impact.map(line => <li key={line}>{line}</li>)}</ul>}
      {cut > 0 && <div id="redaction-cut" className="redaction-cut">
        <Icon name="warning" size={18} />
        <p><strong>{cut === 1 ? '1 Bereich schneidet Text an.' : `${cut} Bereiche schneiden Text an.`}</strong> Was nur halb bedeckt ist, kann danach lesbar bleiben.</p>
        <button type="button" onClick={() => { onCoverLines?.(); setCovered(cut); cancel.current?.focus() }}>{cut === 1 ? 'Zeile ganz abdecken' : 'Zeilen ganz abdecken'}</button>
      </div>}
      <p role="status" className="redaction-covered">{covered && !cut ? covered === 1 ? 'Der Bereich deckt jetzt die ganze Zeile ab.' : 'Die Bereiche decken jetzt die ganzen Zeilen ab.' : ''}</p>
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
