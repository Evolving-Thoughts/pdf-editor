import { useEffect, useRef, useState } from 'react'
import { createOcrEngine, OCR_LANGUAGES, OCR_PAGE_TIMEOUT_MS, UNCERTAIN_CONFIDENCE, withTimeout, type OcrEngine, type OcrRecognition } from '../core/ocr/recognize'
import { parsePageRange } from '../core/pageLabels'
import { setPageOcr, type DocumentPage, type OcrSourceWord } from '../core/pages'
import { toSourceWords } from '../core/ocr/ocrLayer'
import type { EditorStore } from '../core/editorStore'
import type { PdfHandle } from '../core/pdf/loadPdf'
import { textOf } from '../core/textCache'
import { errorText, say, t } from '../i18n'
import { useModalDialog } from './useModalDialog'

interface PageResult extends OcrRecognition {
  page: DocumentPage
  pageIndex: number
  imageUrl: string
  keep: boolean
}
type Phase = 'setup' | 'running' | 'review'
/** The review shows the page this large along its long side: enough to compare, a fraction of the 300-dpi picture (Codex 11). */
const PREVIEW_LONG_SIDE = 1200

/** A small JPEG of the recognized picture; the full one is let go after recognition. */
async function previewOf(image: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(image)
  const canvas = document.createElement('canvas')
  try {
    const scale = Math.min(1, PREVIEW_LONG_SIDE / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) return image
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob ?? image), 'image/jpeg', 0.8))
  } finally {
    bitmap.close()
    canvas.width = 0
    canvas.height = 0
  }
}
/** One run: cancelling aborts its download and ends its engine, also one still starting (Codex 5). */
interface OcrRun { engine?: OcrEngine; stopped: boolean; controller: AbortController }

/** Recognition starts only from the button here, per chosen page, never on opening. */
export function OcrDialog({ pdf, store, initialPage, initialRange, onClose }: { pdf: PdfHandle; store: EditorStore; initialPage: number; initialRange?: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const session = useRef<OcrRun | null>(null)
  const results = useRef<PageResult[]>([])
  const [phase, setPhase] = useState<Phase>('setup')
  const [range, setRange] = useState(initialRange ?? String(initialPage + 1))
  const [language, setLanguage] = useState(0)
  const [progress, setProgress] = useState({ label: '', share: 0 })
  const [problem, setProblem] = useState('')
  const [skipped, setSkipped] = useState<number[]>([])
  const [reviewed, setReviewed] = useState<PageResult[]>([])
  const pages = store.state.pages ?? []

  const stop = () => {
    const current = session.current
    session.current = null
    if (current) {
      current.stopped = true
      current.controller.abort()
      void current.engine?.terminate().catch(() => undefined)
    }
  }
  const release = () => { for (const item of results.current) URL.revokeObjectURL(item.imageUrl); results.current = [] }

  useModalDialog(dialog)
  useEffect(() => () => {
    stop()
    release()
  }, [])

  const start = async () => {
    setProblem('')
    setSkipped([])
    let chosen: number[]
    try { chosen = parsePageRange(range, pages.length) } catch (error) {
      setProblem(errorText(error, t.pages.ocr.invalidRange))
      return
    }
    stop()
    const run: OcrRun = { stopped: false, controller: new AbortController() }
    let timedOut = false
    session.current = run
    setPhase('running')
    setProgress({ label: t.pages.ocr.checking, share: 0 })
    try {
      const scans: number[] = [], withText: number[] = []
      for (const index of chosen) {
        const text = await textOf(pdf).text(index)
        if (run.stopped) return
        ;(text.hasText ? withText : scans).push(index)
      }
      setSkipped(withText)
      if (!scans.length) {
        stop()
        setPhase('setup')
        setProblem(t.pages.ocr.nothing)
        return
      }
      setProgress({ label: t.pages.ocr.loading, share: 0 })
      let finished = 0
      run.engine = await createOcrEngine(OCR_LANGUAGES[language].value, `${import.meta.env.BASE_URL}ocr/`, share => {
        if (!run.stopped) setProgress(value => ({ ...value, share: (finished + share) / scans.length }))
      }, { signal: run.controller.signal })
      if (run.stopped) { void run.engine.terminate(); return }
      for (const [position, index] of scans.entries()) {
        finished = position
        setProgress({ label: t.pages.ocr.recognizing(index + 1, position + 1, scans.length), share: position / scans.length })
        const picture = await withTimeout(pdf.renderForOcr(index + 1), OCR_PAGE_TIMEOUT_MS, () => { timedOut = true; stop() })
        if (run.stopped) return
        const recognition = await withTimeout(run.engine.recognize(picture.image, picture.scale), OCR_PAGE_TIMEOUT_MS, () => { timedOut = true; stop() })
        if (run.stopped) return
        const preview = await previewOf(picture.image).catch(() => picture.image)
        if (run.stopped) return
        results.current.push({ ...recognition, page: pages[index], pageIndex: index, imageUrl: URL.createObjectURL(preview), keep: true })
      }
      stop()
      setReviewed([...results.current])
      setPhase('review')
    } catch (error) {
      // A cancelled run ends in a worker error nobody needs to read.
      if (run.stopped && !timedOut) return
      stop()
      release()
      setPhase('setup')
      setProblem(errorText(error, t.pages.ocr.failed))
    }
  }

  const cancel = () => {
    stop()
    release()
    setPhase('setup')
    setReviewed([])
  }
  const apply = () => {
    const chosen = new Map<string, OcrSourceWord[]>()
    for (const item of reviewed) if (item.keep && item.words.length) chosen.set(item.page.id, toSourceWords(item.page, item.words))
    if (chosen.size) store.dispatch(setPageOcr(store.state, chosen))
    onClose()
  }

  return (
    <dialog ref={dialog} className="password-dialog ocr-dialog" aria-labelledby="ocr-title" onCancel={event => { event.preventDefault(); onClose() }}>
      <h2 id="ocr-title">{t.pages.ocr.title}</h2>
      {phase === 'setup' && <>
        <p>{t.pages.ocr.intro}</p>
        <label>{t.pages.ocr.pages}
          <input type="text" value={range} autoFocus onChange={event => setRange(event.target.value)} />
        </label>
        <label>{t.pages.ocr.language}
          <select value={language} onChange={event => setLanguage(Number(event.target.value))}>
            {OCR_LANGUAGES.map((option, index) => <option key={option.label.key} value={index}>{say(option.label)}</option>)}
          </select>
        </label>
        <p className="export-detail">{t.pages.ocr.firstRun}</p>
        {problem && <p role="alert" className="export-error">{problem}</p>}
        <div className="password-actions">
          <button type="button" onClick={onClose}>{t.common.cancel}</button>
          <button type="button" className="export-primary" onClick={() => void start()}>{t.pages.ocr.start}</button>
        </div>
      </>}
      {phase === 'running' && <div className="export-progress">
        <p role="status" aria-live="polite">{progress.label}</p>
        <progress aria-label={t.pages.ocr.progress} value={progress.share} max={1} />
        <div className="password-actions"><button type="button" onClick={cancel}>{t.common.cancel}</button></div>
      </div>}
      {phase === 'review' && <>
        {!!skipped.length && <p className="export-detail">{t.pages.ocr.skipped(skipped.map(index => index + 1).join(', '))}</p>}
        <div className="ocr-review">
          {reviewed.map((item, position) => {
            const uncertain = item.words.filter(word => word.confidence < UNCERTAIN_CONFIDENCE)
            return (
              <section key={item.page.id} aria-label={t.pages.ocr.result(item.pageIndex + 1)}>
                <label className="export-confirm">
                  <input type="checkbox" checked={item.keep} disabled={!item.words.length} onChange={event => setReviewed(list => list.map((entry, index) => index === position ? { ...entry, keep: event.target.checked } : entry))} />
                  <span><strong>{t.pages.ocr.resultPage(item.pageIndex + 1)}</strong>{t.pages.ocr.words(item.words.length, uncertain.length)}</span>
                </label>
                {!item.words.length && <p className="password-warning">{t.pages.ocr.noText}</p>}
                <div className="ocr-compare">
                  <img src={item.imageUrl} alt={t.pages.ocr.scanOf(item.pageIndex + 1)} />
                  <textarea readOnly aria-label={t.pages.ocr.recognized(item.pageIndex + 1)} value={item.text} />
                </div>
                {!!uncertain.length && <p className="export-detail">{t.pages.ocr.uncertain(uncertain.slice(0, 12).map(word => word.text).join(', '), uncertain.length > 12)}</p>}
              </section>
            )
          })}
        </div>
        <p className="export-detail">{t.pages.ocr.check}</p>
        <div className="password-actions">
          <button type="button" onClick={onClose}>{t.pages.ocr.discard}</button>
          <button type="button" className="export-primary" disabled={!reviewed.some(item => item.keep && item.words.length)} onClick={apply}>{t.pages.ocr.apply}</button>
        </div>
      </>}
    </dialog>
  )
}
