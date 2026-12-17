import { useEffect, useMemo, useRef, useState } from 'react'
import { parsePageRange, type MeasureText } from '../core/pageLabels'
import { createLabelMeasure } from '../core/pdf/labelMetrics'
import { pageSize } from '../core/pages'
import type { EditorStore } from '../core/editorStore'
import type { PdfHandle } from '../core/pdf/loadPdf'
import { currentWatermark, planWatermarks, watermarkCommand, watermarkOverlays, watermarkText, WATERMARK_FONT_SIZE, type PlannedWatermark, type WatermarkConfig } from '../core/watermark'
import { errorText, getLocale, intlLocale, t } from '../i18n'
import { useModalDialog } from './useModalDialog'
import { FONT_CSS } from './fontStacks'

const PREVIEW_HEIGHT = 340
const today = () => new Intl.DateTimeFormat(intlLocale(getLocale()), { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date())

/** Setting, changing and removing the watermark (T39.8): each is one undo step; the dialog opens with the watermark on the foil. */
export function WatermarkDialog({ pdf, store, startPage, onClose }: { pdf: PdfHandle; store: EditorStore; startPage: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  // The dialog is modal, so the document cannot change while it is open.
  const [pages] = useState(() => store.state.pages ?? [])
  const [existing] = useState(() => currentWatermark(store.state.overlays))
  const [config, setConfig] = useState<WatermarkConfig>(() => existing ?? { text: t.pages.watermark.template, withDate: false, range: '', angle: 45, fontSize: 48, color: '#808080', opacity: 0.3 })
  const [measure, setMeasure] = useState<MeasureText | null>(null)
  const [date] = useState(today)
  const [previewIndex, setPreviewIndex] = useState<number | null>(null)

  useModalDialog(dialog)
  useEffect(() => { void createLabelMeasure().then(value => setMeasure(() => value)) }, [])

  const text = watermarkText(config, date)
  const plan = useMemo(() => {
    if (!measure) return { marks: [] as PlannedWatermark[], problem: null }
    try { return { marks: planWatermarks(pages, config, text, measure), problem: null } }
    catch (error) { return { marks: [] as PlannedWatermark[], problem: error as unknown } }
  }, [pages, config, text, measure])

  // The preview starts on the page that was in view, when it carries the watermark.
  const shownIndex = previewIndex ?? Math.max(0, plan.marks.findIndex(mark => mark.pageIndex === startPage))
  const mark = plan.marks[Math.min(shownIndex, plan.marks.length - 1)]
  const page = mark ? pages[mark.pageIndex] : undefined
  const size = page ? pageSize(page) : undefined
  const scale = size ? Math.min(PREVIEW_HEIGHT / size.height, 300 / size.width) : 1

  useEffect(() => {
    if (!mark || !canvas.current) return
    const controller = new AbortController()
    void pdf.renderPage(mark.pageIndex + 1, canvas.current, scale, controller.signal).catch(() => undefined)
    return () => controller.abort()
  }, [pdf, mark?.pageIndex, scale]) // eslint-disable-line react-hooks/exhaustive-deps -- the page, not the line on it

  const apply = () => {
    if (!plan.marks.length || plan.problem) return
    store.dispatch(watermarkCommand(store.state.overlays, watermarkOverlays(plan.marks, config, text)))
    onClose()
  }
  const remove = () => {
    store.dispatch(watermarkCommand(store.state.overlays, null))
    onClose()
  }
  const update = (changes: Partial<WatermarkConfig>) => {
    setConfig(value => ({ ...value, ...changes }))
    if ('range' in changes) setPreviewIndex(null)
  }
  let rangeError = ''
  try { parsePageRange(config.range, pages.length) } catch (error) { rangeError = errorText(error, '') }
  // Said at drawing time, so a change of language reaches it.
  const problem = rangeError || (plan.problem ? errorText(plan.problem, t.pages.labels.invalid) : '')
  const words = t.pages.watermark

  return (
    <dialog ref={dialog} className="password-dialog page-labels-dialog watermark-dialog" aria-labelledby="watermark-title" onCancel={event => { event.preventDefault(); onClose() }}>
      <form onSubmit={event => { event.preventDefault(); apply() }}>
        <h2 id="watermark-title">{words.title}</h2>
        <div className="page-labels-layout">
          <div className="page-labels-fields">
            <label>{words.text}
              <input autoFocus type="text" value={config.text} onChange={event => update({ text: event.target.value })} />
            </label>
            <label className="watermark-date">
              <input type="checkbox" checked={config.withDate} onChange={event => update({ withDate: event.target.checked })} />
              <span>{words.withDate(date)}</span>
            </label>
            <label>{words.pages}
              <input type="text" value={config.range} placeholder={t.pages.labels.allPages(pages.length)} onChange={event => update({ range: event.target.value })} />
            </label>
            <div className="page-labels-row watermark-row">
              <label>{words.angle}
                <input type="number" min={-90} max={90} step={5} value={config.angle} aria-describedby="watermark-angle-help" onChange={event => update({ angle: Number(event.target.value) })} />
              </label>
              <label>{words.size}
                <input type="number" min={WATERMARK_FONT_SIZE.min} max={WATERMARK_FONT_SIZE.max} value={config.fontSize} onChange={event => update({ fontSize: Number(event.target.value) })} />
              </label>
            </div>
            <small id="watermark-angle-help">{words.angleHelp}</small>
            <div className="page-labels-row watermark-row">
              <label>{words.color}
                <input type="color" value={config.color} onChange={event => update({ color: event.target.value })} />
              </label>
              <label>{words.opacity}
                <input type="number" min={5} max={100} step={5} value={Math.round(config.opacity * 100)} onChange={event => update({ opacity: Number(event.target.value) / 100 })} />
              </label>
            </div>
          </div>
          <div className="page-labels-preview" aria-label={t.pages.labels.preview}>
            {page && size && mark && <>
              <div className="page-labels-sheet" style={{ width: size.width * scale, height: size.height * scale }}>
                <canvas ref={canvas} />
                <svg className="watermark-preview" viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true">
                  <text data-testid="watermark-preview" x={mark.x} y={size.height - mark.y} transform={`rotate(${mark.rotation} ${mark.x} ${size.height - mark.y})`}
                    fontFamily={FONT_CSS.helvetica} fontWeight="bold" fontSize={config.fontSize} fill={config.color} fillOpacity={config.opacity} style={{ whiteSpace: 'pre' }}>{text}</text>
                </svg>
              </div>
              <div className="page-labels-pager">
                <button type="button" aria-label={t.pages.labels.previous} disabled={shownIndex === 0} onClick={() => setPreviewIndex(shownIndex - 1)}>‹</button>
                <span>{t.pages.labels.previewPage(mark.pageIndex + 1, Math.round(size.width), Math.round(size.height))}</span>
                <button type="button" aria-label={t.pages.labels.next} disabled={shownIndex >= plan.marks.length - 1} onClick={() => setPreviewIndex(shownIndex + 1)}>›</button>
              </div>
            </>}
          </div>
        </div>
        {problem && <p role="alert" className="export-error">{problem}</p>}
        <p className="export-detail">{words.note}</p>
        <p className="export-detail">{words.removable}</p>
        <div className="password-actions">
          {existing && <button type="button" className="watermark-remove" onClick={remove}>{words.remove}</button>}
          <button type="button" onClick={onClose}>{t.common.cancel}</button>
          <button type="submit" className="export-primary" disabled={!plan.marks.length || !!problem}>
            {plan.marks.length ? (existing ? words.changeOn : words.applyOn)(plan.marks.length) : words.apply}
          </button>
        </div>
      </form>
    </dialog>
  )
}
