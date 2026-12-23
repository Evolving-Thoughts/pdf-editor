import { Fragment, useEffect, useReducer, useRef, useState } from 'react'
import { COMPRESSION_PRESETS, type CompressionPreset } from '../core/pdf/compressPdf'
import type { ExportChoices, ExportProgress, ExportResult, ExportSize } from '../core/pdf/exportPipeline'
import { checkWithChoices, choiceLines, hasForms } from '../core/exportChoices'
import { MB, parseTargetMb, TARGET_SUGGESTIONS_MB } from '../core/pdf/targetSize'
import { exportStep, requestStart, START, working, type PreparedExport } from '../core/exportFlow'
import { DeliveryHold, type Delivery, type DeliveryOutcome, type ExportFile } from '../core/exportDelivery'
import { IMAGE_DPI, parsePageList, type ImageNames, type PageImageFormat, type PageImageOptions, type PageImagesProgress } from '../core/pageImages'
import { checkExportName, suggestExportName, type ExportChange } from '../core/exportName'
import { nameNotice, type NameCheck } from './exportNameNotice'
import { Icon } from './Icon'
import { MoreAbout } from './MoreAbout'
import { plainProblem } from '../core/plainProblem'
import { appliedCheckLines, redactionCheckLines, type RedactionCheck } from '../core/redactionImpact'
import type { PreflightReport, TextIssue } from '../core/pdf/preflight'
import { exportBlocked, exportClearance, failedCheck, type ClearancePoint } from '../core/exportClearance'
import { getLocale, intlLocale, MessageError, msg, say, sayText, t, type Text } from '../i18n'
import { useModalDialog } from './useModalDialog'
import { TOUCH_OR_PHONE_QUERY } from './breakpoints'
export type { PreparedExport }
type SizeMode = ExportSize['mode']
/** Decimal units, as portals state their upload limits: the target and the result read in the same unit (T39.6). */
function formatSize(bytes: number) {
  const mega = bytes >= MB / 10
  return `${new Intl.NumberFormat(intlLocale(getLocale()), { maximumFractionDigits: mega ? 2 : 0 }).format(bytes / (mega ? MB : 1000))} ${mega ? 'MB' : 'kB'}`
}
type TargetChoice = (typeof TARGET_SUGGESTIONS_MB)[number] | 'custom'
const VISIBLE_TEXT_ISSUES = 5
/** What the finished export is, next to the original that stays as it was. */
const difference = (change: ExportChange, original: string) => t.exporting.done[change](original)
/** A caught failure as the dialog keeps it: a core text by key, an engine or library sentence as it came. */
const failure = (problem: unknown): Text =>
  problem instanceof MessageError ? problem.msg : problem instanceof Error ? problem.message : msg('export.failed')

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
  onImages,
  pageCount,
  onDeliver,
  canShare = false,
  canPrint = false,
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
    choices: ExportChoices,
    signal: AbortSignal,
    onProgress: (progress: ExportProgress) => void,
  ) => Promise<ExportResult>
  /** Encrypts if asked and hands the file over: to the browser's downloads or its share sheet (T39.7). */
  onDeliver: (
    file: ExportFile,
    password: string | undefined,
    way: Delivery,
    signal: AbortSignal,
    hold?: DeliveryHold,
  ) => Promise<DeliveryOutcome>
  /** Pages as pictures (T39.11), behind the same clearance as the PDF. */
  onImages: (options: PageImageOptions, names: ImageNames, signal: AbortSignal, onProgress: (progress: PageImagesProgress) => void) => Promise<ExportFile>
  /** Pages of the document, for „Alle Seiten (n)“ and checking typed page numbers. */
  pageCount: number
  /** The browser can share PDF files: „Teilen …“ stands next to „PDF herunterladen“. */
  canShare?: boolean
  /** The browser can print a PDF from the page: „Drucken …“ stands there too. */
  canPrint?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const operation = useRef<AbortController | null>(null)
  const actionRef = useRef<HTMLButtonElement>(null)
  const doneRef = useRef<HTMLButtonElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  // The encrypted file of a refused or closed share sheet, so one more press shares it at once (Codex 9, Gemini 3).
  const [hold] = useState(() => new DeliveryHold())
  // Fresh component on every open: neither preference nor password enters drafts.
  const [sizeMode, setSizeMode] = useState<SizeMode>('none'),
    [protect, setProtect] = useState(false),
    [moreOpen, setMoreOpen] = useState(false)
  const [preset, setPreset] = useState<CompressionPreset>('balanced')
  const [outputKind, setOutputKind] = useState<'pdf' | 'images'>('pdf'),
    [imagePages, setImagePages] = useState<'all' | 'chosen'>('all'),
    [pageList, setPageList] = useState(''),
    [imageFormat, setImageFormat] = useState<PageImageFormat>('png'),
    [dpi, setDpi] = useState<number>(150),
    [withFoil, setWithFoil] = useState(true)
  const pictures = outputKind === 'images'
  /** The chosen pages, 0-based; null while the typed list is no list of this document's pages. */
  const chosenPages = imagePages === 'all' ? [] : parsePageList(pageList, pageCount)
  const [targetChoice, setTargetChoice] = useState<TargetChoice>(2),
    [customTarget, setCustomTarget] = useState(''),
    [customLeft, setCustomLeft] = useState(false)
  /** The target in bytes, or null while the own value is no usable number. */
  const targetBytes = targetChoice === 'custom' ? parseTargetMb(customTarget) : targetChoice * MB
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
  const problem = error ? plainProblem(error, t.exporting.dialog.noFileSaved) : null
  const progress = step.kind === 'preparing' || step.kind === 'saving' ? sayText(step.progress) : ''
  const progressShare = step.kind === 'preparing' ? step.share : null
  // Absent while the check runs; the export stays locked until it reports.
  const [checkedReport, setReport] = useState<PreflightReport | null>(null)
  // T39.9: dialog-local like size and password; they change every output of this export.
  const [reduce, setReduce] = useState(false),
    [cleanInfo, setCleanInfo] = useState(false)
  const choices = { reduceForms: reduce && hasForms(checkedReport) && !pictures, cleanMetadata: cleanInfo && !pictures, password: protect && !pictures }
  /** The check as the person reads it with the clean-up choices (reduced forms named as such). */
  const report = checkedReport && checkWithChoices(checkedReport, choices)
  // The points confirmed so far; what is open and whether the export waits is the core's decision (T33.6).
  const [confirmed, setConfirmed] = useState<ReadonlySet<ClearancePoint>>(new Set())
  const confirm = (point: ClearancePoint, yes: boolean) => setConfirmed(current => {
    const next = new Set(current)
    if (yes) next.add(point)
    else next.delete(point)
    return next
  })
  const redactionLines = redaction ? redactionCheckLines(redaction) : null
  useEffect(() => {
    const controller = new AbortController()
    void onCheck(controller.signal).then(result => { if (!controller.signal.aborted) setReport(result) }).catch((problem: unknown) => {
      if (!controller.signal.aborted) setReport(failedCheck(problem))
    })
    return () => controller.abort()
  }, [onCheck])
  useModalDialog(dialog, {
    first: element => {
      // With a keyboard the name and the check come first, in reading order; on phones the first size choice, so no keyboard pops up.
      const name = nameRef.current
      if (name && !window.matchMedia(TOUCH_OR_PHONE_QUERY).matches) {
        name.focus()
        name.setSelectionRange(name.value.length, name.value.length)
      } else element.querySelector<HTMLElement>('input[name="export-size"]')?.focus()
      // A narrow field shows the end of the name: what changed („-geschwärzt.pdf“), not the known start.
      if (name) name.scrollLeft = name.scrollWidth
    },
  })
  useEffect(() => () => { operation.current?.abort(); hold.release() }, [hold])
  useEffect(() => {
    if (step.kind === 'prepared') actionRef.current?.focus()
    if (step.kind === 'done') doneRef.current?.focus()
  }, [step.kind])
  const close = () => {
    operation.current?.abort()
    hold.release()
    setPassword('')
    setConfirmation('')
    onCancel()
  }
  const passwordProblem = () =>
    !protect || pictures ? null : !password.length ? t.exporting.more.passwordMissing : password !== confirmation ? t.exporting.more.passwordMismatch : null
  const saving = protect ? t.exporting.dialog.encrypting : t.exporting.dialog.saving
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
        send({ type: 'fail', problem: failure(problem) })
    } finally {
      if (operation.current === controller) operation.current = null
    }
  }
  const clearance = exportClearance(report, redaction, confirmed)
  const checkPending = exportBlocked(clearance)
  const output = prepared?.target?.bytes ?? prepared?.optimization?.bytes ?? prepared?.compression?.bytes ?? prepared?.original
  /** Hands the file over; a closed share sheet keeps it ready here instead of failing. */
  const deliver = async (file: PreparedExport, bytes: Uint8Array, way: Delivery, signal: AbortSignal) => {
    const outcome = await onDeliver({ bytes, name: file.name, type: 'application/pdf' }, protect ? password : undefined, way, signal, hold)
    if (signal.aborted) return
    if (outcome === 'delivered') finished(file.name)
    else send({ type: 'held', result: file, notice: outcome === 'needs-gesture' ? t.exporting.share.again : null })
  }
  /** Pages as pictures: prepared and downloaded in one go, never with a password (a picture has none). */
  const savePictures = (signal: AbortSignal) => {
    const base = settleName(nameInput).replace(/\.pdf$/i, '')
    const names: ImageNames = { page: (page, extension) => t.exporting.images.pageName(base, page, extension), zip: t.exporting.images.zipName(base) }
    return (async () => {
      const file = await onImages({ pages: chosenPages ?? [], format: imageFormat, dpi, foil: withFoil }, names, signal, ({ done, total }) => {
        if (!signal.aborted) send({ type: 'progress', share: total ? done / total : null, progress: t.exporting.images.rendering(Math.min(done + 1, total), total) })
      })
      if (signal.aborted) return
      send({ type: 'save', progress: t.exporting.dialog.saving, way: 'download' })
      const outcome = await onDeliver(file, undefined, 'download', signal)
      if (!signal.aborted && outcome === 'delivered') finished(file.name)
    })()
  }
  /** Every way out starts here (T35.3, T39.7): download, share, Enter and „ohne Optimierung“ pass the same gate. */
  const start = (way: Delivery, plain = false) => {
    // The buttons are locked meanwhile; Enter in a field or a late click must not get past the check either.
    const decision = requestStart(step, {
      blocked: checkPending,
      way,
      refusal: (step.kind === 'settings' && pictures && chosenPages === null ? t.exporting.images.invalid : null)
        ?? (step.kind === 'settings' && !pictures && sizeMode === 'target' && !plain && targetBytes === null ? t.exporting.more.target.invalid : null) ?? (way === 'print' ? null : passwordProblem()),
    })
    if (!decision || operation.current) return
    if ('refuse' in decision) { send({ type: 'refuse', problem: decision.refuse }); return }
    const progressText = way === 'share' ? t.exporting.share.opening : way === 'print' ? t.exporting.print.opening : saving
    if (decision.start === 'save') {
      if (step.kind !== 'prepared' || !output) return
      const file = step.result
      send({ type: 'save', progress: progressText, way })
      void run(signal => deliver(file, plain ? file.original : output, way, signal))
      return
    }
    send({ type: 'prepare', way })
    if (pictures) { void run(savePictures); return }
    const name = settleName(nameInput)
    void run(async (signal) => {
      const size: ExportSize = plain || sizeMode === 'none' ? { mode: 'none' } : sizeMode === 'structure' ? { mode: 'structure' }
        : sizeMode === 'target' ? { mode: 'target', bytes: targetBytes! } : { mode: 'images', preset }
      const result: PreparedExport = { name, ...await onPrepare(
        { size, reduceForms: choices.reduceForms, cleanMetadata: choices.cleanMetadata },
        signal,
        (stage) => {
          if (signal.aborted) return
          send({
            type: 'progress',
            share: (stage.stage === 'images' || stage.stage === 'target') && stage.total ? stage.done / stage.total : null,
            progress: stage.stage === 'images' ? t.exporting.dialog.images(stage.done, stage.total)
              : stage.stage === 'target' ? t.exporting.dialog.targetAttempt(stage.attempt, stage.done, stage.total)
              : stage.stage === 'structure' ? t.exporting.dialog.tidying
              : stage.stage === 'cleanup' ? t.exporting.dialog.cleaning : msg('export.preparing'),
          })
        },
      ) }
      if (signal.aborted) return
      if (sizeMode !== 'none' && !plain) { send({ type: 'ready', result }); return }
      send({ type: 'save', progress: progressText, way })
      await deliver(result, result.original, way, signal)
    })
  }
  const checked = clearance.kind === 'checked' ? clearance : null
  /** A file prepared to be made smaller; a plain one that waits after a closed share sheet has no sizes to compare. */
  const sized = !!(prepared && (prepared.compression || prepared.optimization || prepared.target))
  const clean = !!checked?.clean
  const applied = appliedCheckLines(report?.redaction)
  const stats = prepared?.compression
  const saved = prepared && output ? prepared.original.length - output.length : 0
  const target = prepared?.target
  const outcomeNote = target
    ? target.kind === 'already' ? t.exporting.outcome.target.already(formatSize(target.target))
      : target.kind === 'fits' ? t.exporting.outcome.target.fits(formatSize(target.target), target.level.maxEdge)
        : `${t.exporting.outcome.target.unreachable(formatSize(target.target), formatSize(target.bytes.length))} ${t.exporting.outcome.target[target.reason]} ${t.exporting.outcome.target.saveAnyway}`
    : saved > 0
    ? t.exporting.outcome.smaller(Math.round((saved / prepared!.original.length) * 100), prepared?.optimization ? t.exporting.outcome.lossless : t.exporting.presets[preset])
    : prepared?.optimization?.outcome === 'not-verified'
      ? t.exporting.outcome.notVerified
      : t.exporting.outcome.noSaving
  const download = t.exporting.dialog.download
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
            <h2 id="export-title">{step.way === 'print' ? t.exporting.print.done : <>{t.exporting.done.title}<span className="export-done-name">{step.name}</span></>}</h2>
            <p className="export-core">{step.way === 'print' ? t.exporting.print.after : difference(change, originalName)}</p>
          </div>
          {report?.navigationDropped && <p className="export-detail export-done-navigation">{t.exporting.done.navigation(report.navigationDropped.outline, report.navigationDropped.links)}</p>}
          {step.way !== 'print' && <p className="export-detail export-done-file"><Icon name="file" size={16} /><span>{t.exporting.done.where(protect && !pictures, step.way === 'share')}</span></p>}
          <div className="password-actions">
            <button ref={doneRef} type="button" className="export-primary" onClick={close}>{t.exporting.done.close}</button>
          </div>
        </div>
      ) : <form
        onSubmit={(event) => {
          event.preventDefault()
          start('download')
        }}
      >
        <h2 id="export-title">
          {prepared ? t.exporting.dialog.titlePrepared : t.exporting.dialog.titleSettings}
        </h2>
        <p className="export-core">{t.exporting.dialog.core}</p>
        {!prepared && (
          <p className="export-summary"><strong>{t.exporting.dialog.inExport}</strong> {summary ? summary.split(' · ').map((part, index) => <Fragment key={part}>{index > 0 && ' · '}<span>{part}</span></Fragment>) : t.exporting.dialog.nothingOnFoil}</p>
        )}
        {!prepared && notExported && <p className="export-open"><Icon name="info" size={18} /><span>{notExported}</span></p>}
        {confidential && <p className="export-confidential"><Icon name="warning" size={18} /><span><strong>{t.exporting.dialog.confidential}</strong>{t.exporting.dialog.confidentialPassOn}</span></p>}
        {!prepared && (
          <div className="export-name">
            <label htmlFor="export-name">{t.exporting.name.label}</label>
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
            <small id="export-name-note">{t.exporting.name.note[change]}</small>
            <small id="export-name-fix" className="export-name-fix" aria-live="polite">{notice}</small>
          </div>
        )}
        {!prepared && (
          <section className="export-check" aria-label={t.exporting.check.label}>
            {!report && <p role="status">{t.exporting.check.running}</p>}
            {report?.assessments.filter(item => item.decision === 'reject').map(item => <Fragment key={item.kind}><p role="alert" className="export-error">{say(item.message)}</p><MoreAbout help="exportieren">{item.more && say(item.more)}</MoreAbout></Fragment>)}
            {report?.assessments.filter(item => item.decision === 'confirm').map(item => (<Fragment key={item.kind}>
              <label className="export-confirm">
                <input type="checkbox" disabled={busy} checked={confirmed.has(`structure:${item.kind}`)} onChange={event => confirm(`structure:${item.kind}`, event.target.checked)} />
                <span>{say(item.message)}</span>
              </label>
              <MoreAbout help="exportieren">{item.more && say(item.more)}</MoreAbout>
            </Fragment>))}
            {!!report?.textIssues.length && <div className="export-text-issues">
              <p><strong>{t.exporting.check.unrenderable}</strong></p>
              <ul>
                {report.textIssues.slice(0, VISIBLE_TEXT_ISSUES).map(issue => (
                  <li key={issue.overlayId}>
                    <span>{t.exporting.check.issue(issue.pageIndex + 1, issue.characters, issue.font, issue.excerpt)}</span>
                    <button type="button" disabled={busy} onClick={() => onJump(issue)}>{t.exporting.check.jump}</button>
                  </li>
                ))}
              </ul>
              {report.textIssues.length > VISIBLE_TEXT_ISSUES && <p className="export-detail">{t.exporting.check.moreIssues(report.textIssues.length - VISIBLE_TEXT_ISSUES)}</p>}
              <label className="export-confirm">
                <input type="checkbox" disabled={busy} checked={confirmed.has('text')} onChange={event => confirm('text', event.target.checked)} />
                <span>{t.exporting.check.replaceCharacters}</span>
              </label>
            </div>}
            {checked?.cut && <div className="export-cut">
              <p><strong>{say(checked.cut)}</strong>{t.exporting.check.cutRest}</p>
              {onRepairRedaction
                ? <button type="button" className="export-repair" disabled={busy} onClick={onRepairRedaction}>{t.exporting.check.repair}</button>
                : <p>{t.exporting.check.repairByUndo}</p>}
              <label className="export-confirm">
                <input type="checkbox" disabled={busy} checked={confirmed.has('cut')} onChange={event => confirm('cut', event.target.checked)} />
                <span>{t.exporting.check.exportAnyway}</span>
              </label>
            </div>}
            {checked?.residue && <div className="export-cut">
              <p><strong>{say(checked.residue)}</strong>{t.exporting.check.residueWhy}</p>
              <label className="export-confirm">
                <input type="checkbox" disabled={busy} checked={confirmed.has('residue')} onChange={event => confirm('residue', event.target.checked)} />
                <span>{t.exporting.check.exportAnyway}</span>
              </label>
            </div>}
            {report && redactionLines && <p className="export-redaction-checked"><Icon name="info" size={18} /><span>{[...(applied.raster ? [applied.raster] : []), ...applied.checked, ...redactionLines.checked].map(line => say(line)).join(' ')}</span></p>}
            {report && choiceLines(report, choices).map(line => <p key={line.key} className="export-redaction-checked export-choice-line"><Icon name="info" size={18} /><span>{say(line)}</span></p>)}
            {report?.xmpDropped && <><p className="password-warning">{t.exporting.check.xmp}</p>
              <MoreAbout help="exportieren">{t.exporting.check.xmpMore}</MoreAbout></>}
            {report && <details className="export-detail export-checked">
              <summary>
                {clean && !redaction && <><Icon name="check" size={18} className="export-checked-ok" />{t.exporting.check.clean}</>}
                <em>{t.exporting.check.what}</em><Icon name="chevron-down" size={16} />
              </summary>
              <ul>
                {report.assessments.filter(item => item.decision === 'ok').map(item => <li key={item.kind}>{say(item.message)}</li>)}
                <li>{t.exporting.check.text}</li>
                {redaction && <li>{t.exporting.check.cut}</li>}
                {report.redaction && <li>{t.exporting.check.verify}</li>}
              </ul>
              <p>{t.exporting.check.notCertified}</p>
            </details>}
          </section>
        )}
        {!prepared ? (
          <fieldset disabled={busy}>
            {/* At most three decisions at once (T26.13): the name and the download; size and password wait here. */}
            <button type="button" className="export-more-toggle" aria-expanded={moreOpen} aria-controls="export-more" onClick={() => setMoreOpen(value => !value)}>
              <span><strong>{t.exporting.more.toggle}</strong><small>{pictures ? t.exporting.images.summary(imageFormat === 'png' ? 'PNG' : 'JPG', dpi) : <>{sizeMode === 'target' ? t.exporting.more.targetSummary(targetBytes === null ? '…' : formatSize(targetBytes)) : t.exporting.more.sizeSummary[sizeMode]} · {protect ? t.exporting.more.withPassword : t.exporting.more.withoutPassword}{choices.reduceForms ? ` · ${t.exporting.more.reduceSummary}` : ''}{cleanInfo ? ` · ${t.exporting.more.cleanSummary}` : ''}</>}</small></span>
              <Icon name="chevron-down" size={16} />
            </button>
            <div id="export-more" className="export-more" hidden={!moreOpen}>
            <div role="radiogroup" aria-labelledby="export-output-label" className="export-size">
              <p id="export-output-label">{t.exporting.images.output}</p>
              {(['pdf', 'pictures'] as const).map(value => (
                <label key={value} className="export-toggle export-option">
                  <input type="radio" name="export-output" checked={(value === 'pictures') === pictures} onChange={() => { setOutputKind(value === 'pictures' ? 'images' : 'pdf'); send({ type: 'edit' }) }} />
                  <span><strong>{t.exporting.images[value].title}</strong><small>{t.exporting.images[value].detail}</small></span>
                </label>
              ))}
            </div>
            {pictures ? (
              <div className="export-images">
                <fieldset className="export-target">
                  <legend>{t.exporting.images.pages}</legend>
                  <div className="export-target-choices">
                    {(['all', 'chosen'] as const).map(value => (
                      <label key={value} className="export-target-choice">
                        <input type="radio" name="export-image-pages" checked={imagePages === value} onChange={() => { setImagePages(value); send({ type: 'edit' }) }} />
                        <span>{value === 'all' ? t.exporting.images.all(pageCount) : t.exporting.images.chosen}</span>
                      </label>
                    ))}
                  </div>
                  {imagePages === 'chosen' && (
                    <div className="export-target-custom">
                      <label htmlFor="export-image-pages">{t.exporting.images.chosenLabel}</label>
                      <input id="export-image-pages" type="text" inputMode="numeric" enterKeyHint="done" autoComplete="off" spellCheck={false} value={pageList}
                        aria-describedby="export-image-pages-hint" aria-invalid={pageList !== '' && chosenPages === null}
                        onChange={event => { setPageList(event.target.value); send({ type: 'edit' }) }} />
                      <small id="export-image-pages-hint">{t.exporting.images.chosenHint}</small>
                    </div>
                  )}
                </fieldset>
                <fieldset className="export-target">
                  <legend>{t.exporting.images.format}</legend>
                  <div className="export-target-choices">
                    {(['png', 'jpeg'] as const).map(value => (
                      <label key={value} className="export-target-choice" title={t.exporting.images[value].detail}>
                        <input type="radio" name="export-image-format" checked={imageFormat === value} onChange={() => setImageFormat(value)} />
                        <span>{t.exporting.images[value].title}</span>
                      </label>
                    ))}
                  </div>
                  <small className="export-detail">{t.exporting.images[imageFormat].detail}</small>
                </fieldset>
                <fieldset className="export-target">
                  <legend>{t.exporting.images.resolution}</legend>
                  <div className="export-target-choices">
                    {IMAGE_DPI.map(value => (
                      <label key={value} className="export-target-choice">
                        <input type="radio" name="export-image-dpi" checked={dpi === value} onChange={() => setDpi(value)} />
                        <span>{t.exporting.images.dpi(value)}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label className="export-toggle export-option">
                  <input type="checkbox" checked={withFoil} onChange={event => setWithFoil(event.target.checked)} />
                  <span><strong>{t.exporting.images.foil.title}</strong><small>{t.exporting.images.foil.detail}</small></span>
                </label>
              </div>
            ) : <>
            <div role="radiogroup" aria-labelledby="export-size-label" className="export-size">
              <p id="export-size-label">{t.exporting.more.size}</p>
              {(['none', 'structure', 'images', 'target'] as const).map(value => ({ value, ...t.exporting.more.sizes[value] })).map(({ value, title, detail }) => (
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
            {sizeMode === 'target' && (
              <fieldset className="export-target">
                <legend>{t.exporting.more.target.legend}</legend>
                <div className="export-target-choices">
                  {[...TARGET_SUGGESTIONS_MB, 'custom' as const].map(choice => (
                    <label key={choice} className="export-target-choice">
                      <input
                        type="radio"
                        name="export-target"
                        checked={targetChoice === choice}
                        onChange={() => { setTargetChoice(choice); send({ type: 'edit' }) }}
                      />
                      <span>{choice === 'custom' ? t.exporting.more.target.custom : formatSize(choice * MB)}</span>
                    </label>
                  ))}
                </div>
                {targetChoice === 'custom' && (
                  <div className="export-target-custom">
                    <label htmlFor="export-target-mb">{t.exporting.more.target.customLabel}</label>
                    <input
                      id="export-target-mb"
                      type="text"
                      inputMode="decimal"
                      enterKeyHint="done"
                      autoComplete="off"
                      spellCheck={false}
                      value={customTarget}
                      aria-describedby="export-target-hint"
                      aria-invalid={customLeft && parseTargetMb(customTarget) === null}
                      onChange={event => { setCustomTarget(event.target.value); setCustomLeft(false); send({ type: 'edit' }) }}
                      onBlur={() => setCustomLeft(customTarget !== '')}
                    />
                    <small id="export-target-hint" aria-live="polite">{customLeft && parseTargetMb(customTarget) === null ? t.exporting.more.target.invalid : t.exporting.more.target.customHint}</small>
                  </div>
                )}
                <p className="password-warning">{t.exporting.more.qualityWarning}</p>
              </fieldset>
            )}
            {sizeMode === 'images' && (
              <div className="export-quality">
                <label htmlFor="export-quality">{t.exporting.more.quality}</label>
                <select
                  id="export-quality"
                  value={preset}
                  onChange={(event) =>
                    setPreset(event.target.value as CompressionPreset)
                  }
                >
                  {(Object.keys(COMPRESSION_PRESETS) as CompressionPreset[]).map(key => (
                    <option key={key} value={key}>
                      {t.exporting.presets[key]}
                    </option>
                  ))}
                </select>
                <small>
                  {t.exporting.more.maxEdge(COMPRESSION_PRESETS[preset].maxEdge)}
                </small>
                <p className="password-warning">{t.exporting.more.qualityWarning}</p>
              </div>
            )}
            <div role="group" aria-labelledby="export-cleanup-label" className="export-size export-cleanup">
              <p id="export-cleanup-label">{t.exporting.more.cleanup}</p>
              {hasForms(checkedReport) && (
                <label className="export-toggle export-option">
                  <input type="checkbox" checked={reduce} onChange={event => { setReduce(event.target.checked); send({ type: 'edit' }) }} />
                  <span><strong>{t.exporting.more.reduce.title}</strong><small>{t.exporting.more.reduce.detail}</small></span>
                </label>
              )}
              <label className="export-toggle export-option">
                <input type="checkbox" checked={cleanInfo} onChange={event => { setCleanInfo(event.target.checked); send({ type: 'edit' }) }} />
                <span><strong>{t.exporting.more.clean.title}</strong><small>{t.exporting.more.clean.detail}</small></span>
              </label>
            </div>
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
                  <strong>{t.exporting.more.protect}</strong>
                  <small>{t.exporting.more.protectNote}</small>
                </span>
                <i className="switch-track" aria-hidden="true" />
              </label>
              {protect && (
                <>
                  <p className="password-warning">{t.exporting.more.passwordWarning}</p>
                  <label>
                    {t.exporting.more.password}
                    <input
                      autoComplete="new-password"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </label>
                  <label>
                    {t.exporting.more.repeat}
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
            </>}
            </div>
          </fieldset>
        ) : (
          <section aria-label={t.exporting.outcome.label}>
            <p className="export-detail">
              {prepared.name} ·{' '}
              {protect ? t.exporting.outcome.withProtection : t.exporting.outcome.withoutProtection}
            </p>
            {step.kind === 'prepared' && step.notice && <p className="export-open" role="status"><Icon name="info" size={18} /><span>{sayText(step.notice)}</span></p>}
            {sized && <>
            <dl className="export-sizes">
              <div>
                <dt>{t.exporting.outcome.plain}</dt>
                <dd>{formatSize(prepared.original.length)}</dd>
              </div>
              <div>
                <dt>{t.exporting.outcome.chosen}</dt>
                <dd>{formatSize(output?.length ?? prepared.original.length)}</dd>
              </div>
            </dl>
            <p className="password-warning">{outcomeNote}</p>
            {stats && (
              <p className="export-detail">{t.exporting.outcome.images(stats.optimizedImages, stats.unchangedImages, stats.failedImages)}</p>
            )}
            <p className="export-detail">{t.exporting.outcome.note}</p>
            </>}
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
            <progress aria-label={t.exporting.dialog.progressLabel} {...(progressShare === null ? {} : { value: progressShare, max: 1 })} />
            <p className="export-detail">{t.exporting.dialog.progressNote}</p>
          </div>
        )}
        <div className="password-actions">
          <button type="button" onClick={close}>
            {t.exporting.dialog.cancel}
          </button>
          {prepared && (
            <button type="button" disabled={busy} onClick={() => { hold.release(); send({ type: 'back' }) }}>
              {t.exporting.dialog.settings}
            </button>
          )}
          <button
            ref={actionRef}
            type="submit"
            disabled={busy || (!prepared && checkPending)}
            className="export-primary"
          >
            {pictures && !prepared ? <><Icon name="download" size={18} />{t.exporting.images.save}</> : prepared || sizeMode === 'none' ? <><Icon name="download" size={18} />{download}</> : t.exporting.dialog.prepare}
          </button>
          {canShare && (prepared || (sizeMode === 'none' && !pictures)) && (
            <button
              type="button"
              className="export-share"
              disabled={busy || (!prepared && checkPending)}
              onClick={() => start('share')}
            >
              <Icon name="share" size={18} />{t.exporting.share.button}
            </button>
          )}
          {canPrint && (prepared || (sizeMode === 'none' && !pictures)) && (
            <button
              type="button"
              className="export-share"
              disabled={busy || (!prepared && checkPending)}
              onClick={() => start('print')}
            >
              <Icon name="print" size={18} />{t.exporting.print.button}
            </button>
          )}
        </div>
        {fallback && (
          <button
            className="export-fallback"
            type="button"
            disabled={busy || (!prepared && checkPending)}
            onClick={() => start('download', true)}
          >
            {t.exporting.dialog.plainInstead}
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
