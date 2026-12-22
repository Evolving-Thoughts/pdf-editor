import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { Redaction } from '../core/redactions'
import { asksForTooltips, type RedactionRun, type TooltipChoice } from '../core/redactionRun'
import type { Cut } from '../core/textCover'
import { cutAreasSentence } from '../core/redactionImpact'
import { Icon } from './Icon'
import { PageMoveButton } from './PageMoveButton'
import { KEEP_CLEAR } from './useLockHint'
import { useNarrowPhone, usePhoneLayout } from './device'
import { MoreAbout } from './MoreAbout'
import { HelpLink } from './HelpLink'
import { plainProblem } from '../core/plainProblem'
import { say, t, type Msg } from '../i18n'
import type { WordKeep } from '../core/initials'
import { WordKeepChoice } from './WordKeepChoice'
import { usePopoverPlace } from './usePopoverPlace'
import { useDismiss } from './useDismiss'
import type { PdfHandle } from '../core/pdf/loadPdf'
import type { DocumentPage } from '../core/pages'
import { sharedFill, shownMarks } from '../core/redactionPreview'
import { FillChoice } from './FillChoice'
import { TooltipQuestion } from './TooltipQuestion'
import { RedactionMiniature } from './RedactionMiniature'
interface Props { marks: Redaction[]; fill: Redaction['fill']; onFill: (fill: Redaction['fill']) => void; selected: boolean
  /** The chosen areas; one alone can go onto another page from here (a group from its own bar). */
  chosen?: readonly string[]; onRemove: () => void; onClear: () => void; onApply: () => void; busy: boolean
  /** The confirmation is open; opening it starts the dry run (RedactionRun). */
  confirming: boolean
  onConfirming: (open: boolean) => void
  /** The dry run: „Jetzt endgültig schwärzen“ only works once it is `ready`. */
  run: RedactionRun
  /** The dry run's result, one sentence for the precise pages and one per fallback reason (redactionPlanLines). */
  plan?: readonly Msg[]
  /** What happens to the edits on the affected pages, one whole sentence each (redactionImpactLines). */
  impact?: readonly Msg[]
  /** How many areas cut text; „Zeile/Wort ganz abdecken“ grows them over their lines and words as one command. */
  cut?: number
  /** `word` when every cut area only ends inside a word or number group; `line` when one cuts glyphs in height. */
  cutKind?: Cut
  onCoverLines?: () => void
  /** The dry run named fields or comments that still hold redacted words: they become areas too, and it runs again. */
  onCoverResidues?: () => void
  /** Redacted words are left in tooltips: „Jetzt endgültig schwärzen“ waits for the choice. */
  onTooltips?: (choice: TooltipChoice) => void
  /** Said in place of the hint once, e.g. after the export undid the redaction and covered the words. */
  notice?: Msg
  /** T39.5: the two ways to find text to redact, the search and „Sensible Daten finden“. */
  onFindWords?: () => void
  onFindSensitive?: () => void
  /** T39.12: whether words are redacted whole or keep their initials. */
  wordKeep?: WordKeep
  onWordKeep?: (keep: WordKeep) => void
  /** The shown document and its pages: the confirmation draws the first page with areas from it. */
  pdf?: PdfHandle | null
  pages?: readonly DocumentPage[]
  /** The fill chosen in the confirmation: it goes for every area (one step), and the dry run starts again. */
  onFillAll?: (fill: Redaction['fill']) => void }
/** The buttons that resolve a pending redaction; a lock hint elsewhere never covers them. */
const solves = { [KEEP_CLEAR]: '' }

export function RedactionBar({ marks, fill, onFill, selected, chosen = [], onRemove, onClear, onApply, busy, confirming, onConfirming, run, plan = [], impact = [], cut = 0, cutKind = 'line', onCoverLines, onCoverResidues, onTooltips, notice, onFindWords, onFindSensitive, wordKeep = 'whole', onWordKeep, pdf = null, pages = [], onFillAll }: Props) {
  // Said once after „Zeile/Wort ganz abdecken“ while the dialog stays open; cleared when it opens again.
  const [covered, setCovered] = useState<{ count: number; kind: Cut } | null>(null)
  const texts = t.exporting.redaction, words = texts.cut[cutKind], emptyHint = texts.emptyHint
  const narrow = useNarrowPhone(), phone = usePhoneLayout()
  const dialog = useRef<HTMLDialogElement>(null), cancel = useRef<HTMLButtonElement>(null)
  // Opened and closed in the commit that shows or ends the question, not a task later (T37, as useModalDialog).
  useLayoutEffect(() => {
    const element = dialog.current
    if (confirming && !element?.open) { element?.showModal(); cancel.current?.focus() }
    if (!confirming && element?.open) element.close()
  }, [confirming])
  const title = texts.marked(marks.length)
  // A cut word is said in the bar too: on narrow widths the label beside the page may only be a mark at its edge.
  const warns = !notice && cut > 0
  const hint = notice ? say(notice) : warns ? say(cutAreasSentence(cut)) : texts.notYet
  const ready = run.phase === 'ready'
  const failed = run.phase === 'failed' ? plainProblem(run.message, texts.nothingRedacted) : null
  // Phones show an icon or a short word; the full words stay the buttons' names. Below 384 px the bin stands beside the sentence,
  // so fill, „Verwerfen“ and „Anwenden …“ share the second row (T28.5); it comes first in the order too, as it is seen.
  // One area drawn by hand goes onto another page from here, on phones too (V3), there beside the sentence so the rows stay; one tied to text has no button (V2).
  const carry = chosen.length === 1 && !busy && <PageMoveButton ids={chosen} className="redaction-carry" />
  const remove = <button className="redaction-remove" disabled={busy || !selected} onClick={onRemove}><Icon name="trash" size={18} className="redaction-short" /><span className="redaction-long">{texts.remove}</span></button>
  // T39.5/T39.12: the ways to find text and how words are redacted wait behind one button, so the bar keeps its single row
  // (desktop) and the page its height (phones); on phones the button stands beside the sentence.
  const find = (onFindWords || onFindSensitive || onWordKeep) && <FindPop busy={busy} onFindWords={onFindWords} onFindSensitive={onFindSensitive} wordKeep={wordKeep} onWordKeep={onWordKeep} />
  const described = ['redaction-core', ready && plan.length && 'redaction-plan', ready && impact.length && 'redaction-impact', run.phase === 'failed' && 'redaction-failed', cut && 'redaction-cut'].filter(Boolean).join(' ')
  return <section className="redaction-bar" aria-label={texts.label}>
    <div className="redaction-state">
      <span className="redaction-swatch" aria-hidden="true" />
      {/* At most two lines (app.css); the tooltip keeps the whole sentence where it is cut short. */}
      {marks.length
        ? <p title={`${title} ${hint}`}><strong>{title}</strong><small role="status" className={warns ? 'redaction-bar-cut' : undefined}>{warns && <Icon name="warning" size={14} />}{hint}</small></p>
        : <p title={`${texts.title}. ${emptyHint}`}><strong>{texts.title}</strong><small>{emptyHint}</small></p>}
    </div>
    {phone && find}
    {phone && carry}
    {narrow && remove}
    <FillChoice className="redaction-bar-fill" value={fill} disabled={busy} onChange={onFill} />
    {!phone && carry}
    {!narrow && remove}
    {!phone && find}
    <button {...solves} disabled={busy || !marks.length} onClick={onClear}><span className="redaction-short" aria-hidden="true">{texts.discardShort}</span><span className="redaction-long">{texts.discard}</span></button>
    <button {...solves} className="redaction-primary" disabled={busy || !marks.length} onClick={() => { setCovered(null); onConfirming(true) }}><span className="redaction-short" aria-hidden="true">{texts.applyShort}</span><span className="redaction-long">{texts.apply}</span></button>
    {/* The dry run starts when it opens; the red button waits for its result. Focus starts on „Abbrechen“. */}
    <dialog ref={dialog} className="redaction-confirm" aria-labelledby="redaction-title" aria-describedby={described} onCancel={() => onConfirming(false)} onClose={() => onConfirming(false)}>
      <h2 id="redaction-title">{texts.confirmTitle}</h2>
      <p id="redaction-core" className="redaction-core">{texts.confirmCore}</p>
      {/* What is redacted and in which fill; switching the fill here changes every area and checks again. */}
      {marks.length > 0 && <div className="redaction-look">
        <RedactionMiniature pdf={pdf} pages={pages} marks={shownMarks(run, marks)} shown={confirming} />
        {onFillAll && <FillChoice className="redaction-confirm-fill" value={sharedFill(marks) ?? fill} disabled={busy} onChange={onFillAll} />}
      </div>}
      <p aria-live="polite" className="redaction-progress">{run.phase === 'planning' ? texts.checking(texts.steps[run.step]) : ''}</p>
      <p role="status" className="visually-hidden">{asksForTooltips(run) ? texts.tooltips.waiting : ''}</p>
      {ready && plan.length > 0 && <ul id="redaction-plan" className="redaction-plan">{plan.map(line => say(line)).map(line => <li key={line}>{line}</li>)}</ul>}
      {ready && impact.length > 0 && <ul id="redaction-impact" className="redaction-impact">{impact.map(line => say(line)).map(line => <li key={line}>{line}</li>)}</ul>}
      {ready && run.result.tooltips && onTooltips && <TooltipQuestion tooltips={run.result.tooltips} value={run.tooltips} disabled={busy} onChange={onTooltips} />}
      {failed && <><p id="redaction-failed" role="alert" className="redaction-failed"><Icon name="warning" size={18} /><span>{failed.text}</span></p><MoreAbout help="schwaerzen">{failed.more}</MoreAbout></>}
      {failed && run.phase === 'failed' && run.residues && onCoverResidues && <p className="redaction-residues">{texts.residuesWhy} <button type="button" onClick={() => { onCoverResidues(); cancel.current?.focus() }}>{texts.residuesFix}</button></p>}
      {cut > 0 && <div id="redaction-cut" className="redaction-cut">
        <Icon name="warning" size={18} />
        <p><strong>{say(cutAreasSentence(cut))}</strong> {words.why}</p>
        <button type="button" onClick={() => { onCoverLines?.(); setCovered({ count: cut, kind: cutKind }); cancel.current?.focus() }}>{words.fix(cut)}</button>
      </div>}
      <p role="status" className="redaction-covered">{covered && !cut ? texts.cut[covered.kind].done(covered.count) : ''}</p>
      <p className="redaction-warning"><Icon name="warning" size={18} /><span><strong>{texts.warning}</strong>{texts.warningPassOn}</span></p>
      <details>
        <summary>{texts.details}<Icon name="chevron-down" size={16} /></summary>
        <ul>
          <li><strong>{texts.removedTitle}</strong>{texts.removed}</li>
          <li><strong>{texts.barsTitle}</strong>{texts.bars}</li>
          <li><strong>{texts.verifyTitle}</strong>{texts.verify}</li>
        </ul>
        <HelpLink topic="schwaerzen" />
      </details>
      <div className="redaction-actions"><button ref={cancel} type="button" onClick={() => onConfirming(false)}>{texts.cancel}</button><button type="button" className="redaction-final" disabled={!ready || asksForTooltips(run)} aria-describedby={asksForTooltips(run) ? 'redaction-tooltips' : undefined} onClick={onApply}>{texts.final}</button></div>
    </dialog>
  </section>
}

/** „Text finden“: the search, „Sensible Daten finden“ and „Wörter schwärzen“ as a short list under one button (a group, not a menu:
 *  the select inside takes the arrow keys). Opening moves the focus to its first choice; Esc, a press outside and a focus leaving the list close it. */
function FindPop({ busy, onFindWords, onFindSensitive, wordKeep, onWordKeep }: { busy: boolean
  onFindWords?: () => void; onFindSensitive?: () => void; wordKeep: WordKeep; onWordKeep?: (keep: WordKeep) => void }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null), wrap = useRef<HTMLDivElement>(null)
  const popover = usePopoverPlace(open)
  const dismiss = useCallback(() => setOpen(false), [])
  useDismiss(open, wrap, dismiss)
  const id = useId()
  const texts = t.app.sensitive
  const close = (focusTrigger: boolean) => { setOpen(false); if (focusTrigger) trigger.current?.focus() }
  const choose = (action?: () => void) => () => { setOpen(false); action?.() }
  useEffect(() => { if (open) popover.current?.querySelector<HTMLElement>('button, select')?.focus() }, [open, popover])
  return <div ref={wrap} className="group-pop redaction-find"
    onKeyDown={event => { if (open && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true) } }}>
    <button ref={trigger} type="button" className="redaction-find-toggle" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={texts.findGroup} data-tip={texts.findGroup}
      disabled={busy} onClick={() => setOpen(!open)}>
      <Icon name="search" size={18} /><span className="redaction-long" aria-hidden="true">{texts.findToggle}</span>
    </button>
    {open && <div ref={popover} id={id} className="group-popover redaction-find-popover" role="group" aria-label={texts.findGroup}
      onBlur={event => {
        const next = event.relatedTarget
        if (next instanceof Node && !event.currentTarget.parentElement?.contains(next)) setOpen(false)
      }}>
      {onFindWords && <button type="button" className="group-choice redaction-find-words" onClick={choose(onFindWords)}>{texts.findWords}</button>}
      {onFindSensitive && <button type="button" className="group-choice redaction-find-sensitive" onClick={choose(onFindSensitive)}>{texts.open}</button>}
      {onWordKeep && <WordKeepChoice value={wordKeep} onChange={onWordKeep} />}
    </div>}
  </div>
}
