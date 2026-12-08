import { Fragment, useEffect, useReducer, useRef, useState } from 'react'
import { COMPRESSION_PRESETS, type CompressionPreset } from '../core/pdf/compressPdf'
import type { ExportProgress, ExportResult, ExportSize } from '../core/pdf/exportPipeline'
import { exportStep, START, working, type PreparedExport } from '../core/exportFlow'
import { checkExportName, suggestExportName, type ExportChange } from '../core/exportName'
import { nameNotice, type NameCheck } from './exportNameNotice'
import { Icon } from './Icon'
import { MoreAbout } from './MoreAbout'
import { plainProblem } from '../core/plainProblem'
import { appliedCheckLines, redactionCheckLines, type RedactionCheck } from '../core/redactionImpact'
import { CHECK_INCOMPLETE, rejection, type Assessment, type PreflightReport, type TextIssue } from '../core/pdf/preflight'
import { getLocale } from '../i18n'
export type { PreparedExport }
type SizeMode = ExportSize['mode']
/** The file size chosen, in the line under „Weitere Einstellungen“. */
const SIZE_SUMMARY: Record<SizeMode, string> = { none: 'Nicht optimiert', structure: 'Ohne Qualitätsverlust verkleinert', images: 'Bilder verkleinert' }
function formatSize(bytes: number) {
  const unit = bytes >= 1024 * 1024 ? 'MiB' : 'KiB'
  return `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(bytes / (unit === 'MiB' ? 1024 * 1024 : 1024))} ${unit}`
}
const VISIBLE_TEXT_ISSUES = 5
const NAME_NOTE: Record<ExportChange, string> = {
  redacted: 'Der Name zeigt, dass diese Fassung geschwärzt ist.',
  edited: 'Der Name unterscheidet die Fassung vom Original.',
  unchanged: 'Ohne Bearbeitungen behält die Datei den Namen des Originals.',
}
/** Phones keep the keyboard closed until a field is chosen; with a keyboard the dialog starts at its first field. */
const TOUCH_LAYOUT = '(pointer: coarse), (max-width: 640px)'
/** What the finished export is, next to the original that stays as it was. */
function difference(change: ExportChange, original: string) {
  if (change === 'redacted') return `Das Original „${original}“ bleibt unverändert und enthält die geschwärzten Inhalte noch. Gib nur die neue Datei weiter.`
  if (change === 'edited') return `Das Original „${original}“ bleibt unverändert, deine Änderungen stehen nur in der neuen Datei.`
  return `Das Original „${original}“ bleibt unverändert.`
}

export function ExportDialog({
  originalName,
  change,
  summary,
  notExported = '',
  confidential = false,
  redaction = null,
  onRepairRedaction,
  onCancel,
  onCheck,
  onJump,
  onPrepare,
  onDownload,
}: {
  /** The opened file's name; the export is named after it. */
  originalName: string
  /** What the export holds compared to the opened file: decides the suggested name. */
  change: ExportChange
  /** What the foil writes into the file, e.g. „1 Feld ausgefüllt · 1 Kommentar“; empty when nothing. */
  summary: string
  /** Open changes of „Text ändern“ that are not in the file, in one sentence; empty when none. */
  notExported?: string
  /** Pages are redacted: the original and local drafts still hold what was removed. */
  confidential?: boolean
  /** What is known about the redaction: areas that cut text when applied. Null without redacted pages. */
  redaction?: RedactionCheck | null
  /** Undoes the redaction just applied and covers the cut words in full; absent when other steps came after it. */
  onRepairRedaction?: () => void
  onCancel: () => void
  onCheck: (signal: AbortSignal) => Promise<PreflightReport>
  onJump: (issue: TextIssue) => void
  onPrepare: (
    size: ExportSize,
    signal: AbortSignal,
    onProgress: (progress: ExportProgress) => void,
  ) => Promise<ExportResult>
  onDownload: (
    bytes: Uint8Array,
    name: string,
    password: string | undefined,
    signal: AbortSignal,
  ) => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const operation = useRef<AbortController | null>(null)
  const actionRef = useRef<HTMLButtonElement>(null)
  const doneRef = useRef<HTMLButtonElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  // Fresh component on every open: neither preference nor password enters drafts.
  const [sizeMode, setSizeMode] = useState<SizeMode>('none'),
    [protect, setProtect] = useState(false),
    [moreOpen, setMoreOpen] = useState(false)
  const [preset, setPreset] = useState<CompressionPreset>('balanced')
  // Plain text: the suggestion cannot change while the modal dialog is open.
  const suggestion = suggestExportName(originalName, change, getLocale())
  const [nameInput, setNameInput] = useState(suggestion)
  // What the last clean-up changed, said under the field until the name is typed again; while typing, what will change.
  const [nameSettled, setNameSettled] = useState<NameCheck | null>(null)
  const settleName = (input: string) => {
    const checked = checkExportName(input, suggestion)
    setNameInput(checked.name)
    setNameSettled({ kind: 'settled', checked })
    return checked.name
  }
  const notice = nameNotice(nameSettled ?? { kind: 'typing', checked: checkExportName(nameInput, suggestion) })
  const [password, setPassword] = useState(''),
    [confirmation, setConfirmation] = useState('')
  // One explicit state for the work (exportFlow.ts); the check below runs beside it.
  const [step, send] = useReducer(exportStep, START)
  const busy = working(step)
  const prepared = step.kind === 'prepared' ? step.result : step.kind === 'saving' ? step.from : null
  const error = step.kind === 'settings' || step.kind === 'prepared' ? step.problem ?? '' : ''
  const problem = error ? plainProblem(error, 'Es wurde keine Datei gespeichert.') : null
  const progress = step.kind === 'preparing' || step.kind === 'saving' ? step.progress : ''
  const progressShare = step.kind === 'preparing' ? step.share : null
  // Absent while the check runs; the export stays locked until it reports.
  const [report, setReport] = useState<PreflightReport | null>(null)
  const [confirmed, setConfirmed] = useState<ReadonlySet<Assessment['kind']>>(new Set())
  const [textConfirmed, setTextConfirmed] = useState(false)
  const [cutConfirmed, setCutConfirmed] = useState(false)
  const [residueConfirmed, setResidueConfirmed] = useState(false)
  const redactionLines = redaction ? redactionCheckLines(redaction) : null
  useEffect(() => {
    const controller = new AbortController()
    void onCheck(controller.signal).then(result => { if (!controller.signal.aborted) setReport(result) }).catch(() => {
      if (!controller.signal.aborted) setReport({ rebuilt: true, textIssues: [], xmpDropped: false, assessments: [{ kind: 'signature', state: 'unknown', decision: 'confirm', message: CHECK_INCOMPLETE }] })
    })
    return () => controller.abort()
  }, [onCheck])
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    // With a keyboard the name and the check come first, in reading order; on phones the first size choice, so no keyboard pops up.
    const name = nameRef.current
    if (name && !window.matchMedia(TOUCH_LAYOUT).matches) {
      name.focus()
      name.setSelectionRange(name.value.length, name.value.length)
    } else element?.querySelector<HTMLElement>('input[name="export-size"]')?.focus()
    // A narrow field shows the end of the name: what changed („-geschwärzt.pdf“), not the known start.
    if (name) name.scrollLeft = name.scrollWidth
    return () => {
      operation.current?.abort()
      element?.close()
    }
  }, [])
  useEffect(() => {
    if (step.kind === 'prepared') actionRef.current?.focus()
    if (step.kind === 'done') doneRef.current?.focus()
  }, [step.kind])
  const close = () => {
    operation.current?.abort()
    setPassword('')
    setConfirmation('')
    onCancel()
  }
  const passwordProblem = () =>
    !protect ? null : !password.length ? 'Bitte ein Export-Passwort eingeben.' : password !== confirmation ? 'Die Passwörter stimmen nicht überein.' : null
  const saving = protect ? 'PDF wird verschlüsselt …' : 'PDF wird gespeichert …'
  /** The file is out: the password has no further use here. */
  const finished = (name: string) => {
    setPassword('')
    setConfirmation('')
    send({ type: 'saved', name })
  }
  /** Runs one piece of work; a closed dialog (aborted) reports nothing. */
  const run = async (work: (signal: AbortSignal) => Promise<void>) => {
    if (operation.current) return
    const controller = new AbortController()
    operation.current = controller
    try {
      await work(controller.signal)
    } catch (problem) {
      if (!controller.signal.aborted)
        send({ type: 'fail', problem: problem instanceof Error ? problem.message : 'Der Export ist fehlgeschlagen. Es wurde keine Datei gespeichert.' })
    } finally {
      if (operation.current === controller) operation.current = null
    }
  }
  const prepare = (withoutCompression = false) => {
    const refused = passwordProblem()
    if (refused) { send({ type: 'refuse', problem: refused }); return }
    if (operation.current) return
    send({ type: 'prepare' })
    const name = settleName(nameInput)
    void run(async (signal) => {
      const result: PreparedExport = { name, ...await onPrepare(
        withoutCompression || sizeMode === 'none' ? { mode: 'none' } : sizeMode === 'structure' ? { mode: 'structure' } : { mode: 'images', preset },
        signal,
        (stage) => {
          if (signal.aborted) return
          send({
            type: 'progress',
            share: stage.stage === 'images' && stage.total ? stage.done / stage.total : null,
            progress: stage.stage === 'images' ? `Bilder verkleinern: ${stage.done} / ${stage.total}`
              : stage.stage === 'structure' ? 'Datei wird aufgeräumt …' : 'PDF wird vorbereitet …',
          })
        },
      ) }
      if (signal.aborted) return
      if (sizeMode !== 'none' && !withoutCompression) { send({ type: 'ready', result }); return }
      send({ type: 'save', progress: saving })
      await onDownload(result.original, result.name, protect ? password : undefined, signal)
      if (!signal.aborted) finished(result.name)
    })
  }
  const output = prepared?.optimization?.bytes ?? prepared?.compression?.bytes ?? prepared?.original
  const save = (original = false) => {
    if (step.kind !== 'prepared' || !output || operation.current) return
    const refused = passwordProblem()
    if (refused) { send({ type: 'refuse', problem: refused }); return }
    const file = step.result
    send({ type: 'save', progress: saving })
    void run(async (signal) => {
      await onDownload(original ? file.original : output, file.name, protect ? password : undefined, signal)
      if (!signal.aborted) finished(file.name)
    })
  }
  const rejected = report ? rejection(report) : undefined
  const clean = !!report && !report.xmpDropped && report.assessments.every(item => item.decision === 'ok') && !report.textIssues.length
  const open = report?.assessments.filter(item => item.decision === 'confirm' && !confirmed.has(item.kind)) ?? []
  const textOpen = !!report?.textIssues.length && !textConfirmed
  const cutOpen = !!redactionLines?.cut && !cutConfirmed
  const applied = appliedCheckLines(report?.redaction)
  const residueOpen = !!applied.residue && !residueConfirmed
  const checkPending = !report || !!rejected || open.length > 0 || textOpen || cutOpen || residueOpen
  const stats = prepared?.compression
  const saved = prepared && output ? prepared.original.length - output.length : 0
  const outcomeNote = saved > 0
    ? `${Math.round((saved / prepared!.original.length) * 100)} % kleiner · ${prepared?.optimization ? 'ohne Qualitätsverlust' : COMPRESSION_PRESETS[preset].label}`
    : prepared?.optimization?.outcome === 'not-verified'
      ? 'Die Optimierung ließ sich nicht sicher bestätigen. Die unveränderte Ausgabe wird verwendet.'
      : 'Keine Ersparnis. Die unveränderte Ausgabe wird verwendet.'
  const download = 'PDF herunterladen'
  const fallback = prepared ? saved > 0 : step.kind === 'settings' && step.fallback && sizeMode !== 'none'
  return (
    <dialog
      ref={dialog}
      className="password-dialog export-dialog"
      aria-labelledby="export-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      {step.kind === 'done' ? (
        <div className="export-done" data-change={change}>
          <ExportSeal change={change} />
          <div role="status">
            <h2 id="export-title">Fertig – gespeichert als <span className="export-done-name">{step.name}</span></h2>
            <p className="export-core">{difference(change, originalName)}</p>
          </div>
          <p className="export-detail export-done-file"><Icon name="file" size={16} /><span>Dort, wo dein Browser Downloads ablegt{protect ? ', mit Passwort geschützt' : ''}. Nichts wurde hochgeladen.</span></p>
          <div className="password-actions">
            <button ref={doneRef} type="button" className="export-primary" onClick={close}>Schließen</button>
          </div>
        </div>
      ) : <form
        onSubmit={(event) => {
          event.preventDefault()
          if (prepared) save()
          else prepare()
        }}
      >
        <h2 id="export-title">
          {prepared ? 'Export vorbereitet' : 'Änderungen ins PDF schreiben'}
        </h2>
        <p className="export-core">Deine Änderungen werden fest in eine neue PDF geschrieben. Dein Original und der Entwurf bleiben unverändert.</p>
        {!prepared && (
          <p className="export-summary"><strong>Im Export:</strong> {summary ? summary.split(' · ').map((part, index) => <Fragment key={part}>{index > 0 && ' · '}<span>{part}</span></Fragment>) : 'keine Bearbeitungen auf der Folie'}</p>
        )}
        {!prepared && notExported && <p className="export-open"><Icon name="info" size={18} /><span>{notExported}</span></p>}
        {confidential && <p className="export-confidential"><Icon name="warning" size={18} /><span><strong>Originaldatei und lokale Entwürfe enthalten weiter die geschwärzten Inhalte.</strong> Gib nur dieses geprüfte Export-PDF weiter.</span></p>}
        {!prepared && (
          <div className="export-name">
            <label htmlFor="export-name">Dateiname</label>
            <input
              ref={nameRef}
              id="export-name"
              type="text"
              value={nameInput}
              disabled={busy}
              autoComplete="off"
              spellCheck={false}
              aria-describedby="export-name-note export-name-fix"
              onChange={event => { setNameInput(event.target.value); setNameSettled(null) }}
              onBlur={() => settleName(nameInput)}
            />
            <small id="export-name-note">{NAME_NOTE[change]}</small>
            <small id="export-name-fix" className="export-name-fix" aria-live="polite">{notice}</small>
          </div>
        )}
        {!prepared && (
          <section className="export-check" aria-label="Prüfung vor dem Export">
            {!report && <p role="status">Dokument wird geprüft …</p>}
            {report?.assessments.filter(item => item.decision === 'reject').map(item => <Fragment key={item.kind}><p role="alert" className="export-error">{item.message}</p><MoreAbout help="exportieren">{item.more}</MoreAbout></Fragment>)}
            {report?.assessments.filter(item => item.decision === 'confirm').map(item => (<Fragment key={item.kind}>
              <label className="export-confirm">
                <input type="checkbox" disabled={busy} checked={confirmed.has(item.kind)} onChange={event => setConfirmed(current => {
                  const next = new Set(current)
                  if (event.target.checked) next.add(item.kind)
                  else next.delete(item.kind)
                  return next
                })} />
                <span>{item.message}</span>
              </label>
              <MoreAbout help="exportieren">{item.more}</MoreAbout>
            </Fragment>))}
            {!!report?.textIssues.length && <div className="export-text-issues">
              <p><strong>Nicht darstellbare Zeichen</strong></p>
              <ul>
                {report.textIssues.slice(0, VISIBLE_TEXT_ISSUES).map(issue => (
                  <li key={issue.overlayId}>
                    <span>Seite {issue.pageIndex + 1}: {issue.characters.map(character => `„${character}“`).join(', ')} fehlt in {issue.font} · {issue.excerpt}</span>
                    <button type="button" disabled={busy} onClick={() => onJump(issue)}>Zur Stelle</button>
                  </li>
                ))}
              </ul>
              {report.textIssues.length > VISIBLE_TEXT_ISSUES && <p className="export-detail">und {report.textIssues.length - VISIBLE_TEXT_ISSUES} weitere Textfelder.</p>}
              <label className="export-confirm">
                <input type="checkbox" disabled={busy} checked={textConfirmed} onChange={event => setTextConfirmed(event.target.checked)} />
                <span>Diese Zeichen im Export durch „?“ ersetzen. In Symbolfeldern werden sie weggelassen.</span>
              </label>
            </div>}
            {report && redactionLines?.cut && <div className="export-cut">
              <p><strong>{redactionLines.cut}</strong> Reste davon können lesbar bleiben.</p>
              {onRepairRedaction
                ? <button type="button" className="export-repair" disabled={busy} onClick={onRepairRedaction}>Schwärzen rückgängig machen und Text ganz abdecken</button>
                : <p>Rückgängig führt zurück vor das Schwärzen, dort „Wort ganz abdecken“.</p>}
              <label className="export-confirm">
                <input type="checkbox" disabled={busy} checked={cutConfirmed} onChange={event => setCutConfirmed(event.target.checked)} />
                <span>Trotzdem so exportieren</span>
              </label>
            </div>}
            {report && applied.residue && <div className="export-cut">
              <p><strong>{applied.residue}</strong> Das kann eine spätere Änderung sein, etwa ein geänderter Text.</p>
              <label className="export-confirm">
                <input type="checkbox" disabled={busy} checked={residueConfirmed} onChange={event => setResidueConfirmed(event.target.checked)} />
                <span>Trotzdem so exportieren</span>
              </label>
            </div>}
            {report && redactionLines && <p className="export-redaction-checked"><Icon name="info" size={18} /><span>{[applied.raster, applied.checked, redactionLines.checked].filter(Boolean).join(' ')}</span></p>}
            {report?.xmpDropped && <><p className="password-warning">Weitere Angaben zur Datei, etwa Programm oder Stichwörter, fallen beim Export ganz weg, nicht nur die Felder, die du geändert hast.</p>
              <MoreAbout help="exportieren">Diese Angaben stehen als XMP-Paket in der Datei. Bei dieser Datei lässt es sich nicht feldweise ändern, deshalb entfällt es komplett.</MoreAbout></>}
            {report && <details className="export-detail export-checked">
              <summary>
                {clean && !redaction && <><Icon name="check" size={18} className="export-checked-ok" />Geprüft: keine Probleme gefunden</>}
                <em>Was wurde geprüft?</em><Icon name="chevron-down" size={16} />
              </summary>
              <ul>
                {report.assessments.filter(item => item.decision === 'ok').map(item => <li key={item.kind}>{item.message}</li>)}
                <li>Eingetragener Text: ob jedes Zeichen in der gewählten Schrift darstellbar ist.</li>
                {redaction && <li>Schwärzung: ob ein Bereich beim Anwenden ein erkanntes Wort anschnitt, also Text nur teilweise bedeckte oder in einem Wort endete. Text in Bildern und Scans erkennt diese Prüfung nicht.</li>}
                {report.redaction && <li>Schwärzung: Gegenprüfung der fertigen Seiten, ob unter den geschwärzten Bereichen noch Text, Bilder, Formen oder Anmerkungen liegen.</li>}
              </ul>
              <p>Diese Prüfung ist keine Sicherheits- oder Konformitätsbestätigung.</p>
            </details>}
          </section>
        )}
        {!prepared ? (
          <fieldset disabled={busy}>
            {/* At most three decisions at once (T26.13): the name and the download; size and password wait here. */}
            <button type="button" className="export-more-toggle" aria-expanded={moreOpen} aria-controls="export-more" onClick={() => setMoreOpen(value => !value)}>
              <span><strong>Weitere Einstellungen</strong><small>{SIZE_SUMMARY[sizeMode]} · {protect ? 'mit Passwort' : 'ohne Passwort'}</small></span>
              <Icon name="chevron-down" size={16} />
            </button>
            <div id="export-more" className="export-more" hidden={!moreOpen}>
            <div role="radiogroup" aria-labelledby="export-size-label" className="export-size">
              <p id="export-size-label">Dateigröße</p>
              {([
                ['none', 'Nicht optimieren', 'Die Datei wird so geschrieben, wie sie ist.'],
                ['structure', 'Ohne Qualitätsverlust verkleinern', 'Räumt die Datei innen auf. Text, Bilder und Grafiken bleiben genau gleich. Wie viel das spart, hängt vom PDF ab, manchmal nichts.'],
                ['images', 'Bilder verkleinern', 'Kleinere Datei, Bilder können unschärfer werden. Betrifft vor allem eingescannte und geschwärzte Seiten, die als Bild gespeichert sind.'],
              ] as const).map(([value, title, detail]) => (
                <label key={value} className="export-toggle export-option">
                  <input
                    type="radio"
                    name="export-size"
                    checked={sizeMode === value}
                    onChange={() => {
                      setSizeMode(value)
                      send({ type: 'edit' })
                    }}
                  />
                  <span>
                    <strong>{title}</strong>
                    <small>{detail}</small>
                  </span>
                </label>
              ))}
            </div>
            {sizeMode === 'images' && (
              <div className="export-quality">
                <label htmlFor="export-quality">Bildqualität</label>
                <select
                  id="export-quality"
                  value={preset}
                  onChange={(event) =>
                    setPreset(event.target.value as CompressionPreset)
                  }
                >
                  {Object.entries(COMPRESSION_PRESETS).map(([key, value]) => (
                    <option key={key} value={key}>
                      {value.label}
                    </option>
                  ))}
                </select>
                <small>
                  {`Bilder werden an der längsten Seite auf höchstens ${COMPRESSION_PRESETS[preset].maxEdge} Pixel verkleinert. Kleinere Bilder bleiben, wie sie sind.`}
                </small>
                <p className="password-warning">
                  Bilder können unschärfer werden. Prüfe kleine Schrift und
                  Details. Text, Linien und Formularfelder bleiben scharf, sie
                  werden nicht in Bilder umgewandelt. Transparente oder nicht
                  unterstützte Bildarten bleiben unverändert.
                </p>
              </div>
            )}
            <div className="export-protection">
              <label className="export-toggle export-lock">
                <input
                  type="checkbox"
                  checked={protect}
                  onChange={(event) => {
                    setProtect(event.target.checked)
                    setPassword('')
                    setConfirmation('')
                    send({ type: 'edit' })
                  }}
                />
                <Icon name="lock" className="export-lock-icon" />
                <span>
                  <strong>Mit Passwort schützen</strong>
                  <small>Starke Verschlüsselung (AES-256), mit jeder Dateigröße kombinierbar.</small>
                </span>
                <i className="switch-track" aria-hidden="true" />
              </label>
              {protect && (
                <>
                  <p className="password-warning">
                    Zum Öffnen wird dieses Passwort benötigt. Bitte sicher
                    aufbewahren – wir speichern es nicht. Die lokale
                    Arbeitskopie und automatische Entwürfe bleiben
                    unverschlüsselt.
                  </p>
                  <label>
                    Export-Passwort
                    <input
                      autoComplete="new-password"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </label>
                  <label>
                    Passwort wiederholen
                    <input
                      autoComplete="new-password"
                      type="password"
                      value={confirmation}
                      onChange={(event) => setConfirmation(event.target.value)}
                    />
                  </label>
                </>
              )}
            </div>
            </div>
          </fieldset>
        ) : (
          <section aria-label="Exportgröße">
            <p className="export-detail">
              {prepared.name} ·{' '}
              {protect ? 'Mit Passwortschutz' : 'Ohne Passwortschutz'}
            </p>
            <dl className="export-sizes">
              <div>
                <dt>Ohne Optimierung</dt>
                <dd>{formatSize(prepared.original.length)}</dd>
              </div>
              <div>
                <dt>Gewählte Ausgabe</dt>
                <dd>{formatSize(output?.length ?? prepared.original.length)}</dd>
              </div>
            </dl>
            <p className="password-warning">{outcomeNote}</p>
            {stats && (
              <p className="export-detail">
                {stats.optimizedImages} Bilder verkleinert ·{' '}
                {stats.unchangedImages} unverändert
                {stats.failedImages
                  ? ` · ${stats.failedImages} konnten nicht verkleinert werden und bleiben unverändert`
                  : ''}
                .
              </p>
            )}
            <p className="export-detail">
              Tatsächliche Dateigrößen vor einem optionalen Passwortschutz.
              Bitte Lesbarkeit und Schwärzungen im gespeicherten PDF prüfen.
            </p>
          </section>
        )}
        {problem && (<>
          <p role="alert" className="export-error">
            {problem.text}
          </p>
          <MoreAbout help="exportieren">{problem.more}</MoreAbout>
        </>)}
        {busy && (
          <div className="export-progress">
            <p role="status" aria-live="polite">{progress}</p>
            <progress aria-label="Exportfortschritt" {...(progressShare === null ? {} : { value: progressShare, max: 1 })} />
            <p className="export-detail">Die Bearbeitung wartet, bis der Export fertig ist. „Abbrechen“ beendet ihn sofort.</p>
          </div>
        )}
        <div className="password-actions">
          <button type="button" onClick={close}>
            Abbrechen
          </button>
          {prepared && (
            <button type="button" disabled={busy} onClick={() => send({ type: 'back' })}>
              Einstellungen
            </button>
          )}
          <button
            ref={actionRef}
            type="submit"
            disabled={busy || (!prepared && checkPending)}
            className="export-primary"
          >
            {prepared || sizeMode === 'none' ? <><Icon name="download" size={18} />{download}</> : 'Export vorbereiten'}
          </button>
        </div>
        {fallback && (
          <button
            className="export-fallback"
            type="button"
            disabled={busy || (!prepared && checkPending)}
            onClick={() => (prepared ? save(true) : prepare(true))}
          >
            Stattdessen ohne Optimierung exportieren
          </button>
        )}
      </form>}
    </dialog>
  )
}

/** The foil settles onto the page and is written into it: the edits stay, the foil's edge is gone. */
function ExportSeal({ change }: { change: ExportChange }) {
  const lines = [[14, 30], [22, 22], [30, 28], [38, 18], [50, 30], [58, 24]] as const
  return (
    <svg className="export-seal" viewBox="0 0 64 80" width="64" height="80" aria-hidden="true" focusable="false">
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <rect className="seal-sheet" x="8" y="6" width="48" height="68" rx="2" />
        <path className="seal-text" d={lines.map(([y, w]) => `M16 ${y}h${w}`).join('')} />
        <g className="seal-foil">
          <rect className="seal-foil-sheet" x="4" y="2" width="56" height="76" rx="3" />
          {change === 'redacted' ? (
            <path className="seal-redaction" d="M15 22h24M15 38h20" />
          ) : change === 'edited' ? (
            <path className="seal-written" d="M16 30h28M18 66c2-4 3-7 4-7s-1 7 1 7 2-4 4-4 0 3 2 3 2-2 3-2" />
          ) : null}
        </g>
      </g>
    </svg>
  )
}
