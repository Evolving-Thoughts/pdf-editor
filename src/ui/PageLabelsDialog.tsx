import { useEffect, useMemo, useRef, useState } from 'react'
import { LABEL_POSITIONS, labelCollisions, labelOverlays, parsePageRange, planLabels, withoutLabelGroup, type LabelConfig, type MeasureText, type PlannedLabel } from '../core/pageLabels'
import { createLabelMeasure } from '../core/pdf/labelMetrics'
import { swapOverlays } from '../core/commands'
import { pageSize } from '../core/pages'
import type { EditorStore } from '../core/editorStore'
import type { PdfHandle } from '../core/pdf/loadPdf'
import type { SearchFragment } from '../core/search'
import { textOf } from '../core/textCache'
import { errorText, msg, t } from '../i18n'

const CSS_FONT: Record<LabelConfig['font'], string> = { helvetica: 'Helvetica, Arial, sans-serif', times: "'Times New Roman', Times, serif", courier: "'Courier New', Courier, monospace" }
const PREVIEW_HEIGHT = 340

export function PageLabelsDialog({ pdf, store, onClose }: { pdf: PdfHandle; store: EditorStore; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [config, setConfig] = useState<LabelConfig>(() => ({ template: t.pages.labels.template, range: '', start: 1, position: 'bottom-center', margin: 28, font: 'helvetica', fontSize: 10 }))
  const [measure, setMeasure] = useState<MeasureText | null>(null)
  const [previewIndex, setPreviewIndex] = useState(0)
  const [collisions, setCollisions] = useState<{ labels: PlannedLabel[]; pages: number[] } | null>(null)
  const [accepted, setAccepted] = useState(false)
  // The dialog is modal, so the document cannot change while it is open.
  const [pages] = useState(() => store.state.pages ?? [])

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  useEffect(() => { void createLabelMeasure().then(value => setMeasure(() => value)) }, [])

  const plan = useMemo(() => {
    if (!measure) return { labels: [] as PlannedLabel[], problem: null }
    try { return { labels: planLabels(pages, config, measure), problem: null } }
    catch (error) { return { labels: [] as PlannedLabel[], problem: error as unknown } }
  }, [pages, config, measure])

  const label = plan.labels[Math.min(previewIndex, plan.labels.length - 1)]
  const page = label ? pages[label.pageIndex] : undefined
  const size = page ? pageSize(page) : undefined
  const scale = size ? Math.min(PREVIEW_HEIGHT / size.height, 300 / size.width) : 1

  useEffect(() => {
    if (!label || !canvas.current) return
    const controller = new AbortController()
    void pdf.renderPage(label.pageIndex + 1, canvas.current, scale, controller.signal).catch(() => undefined)
    return () => controller.abort()
  }, [pdf, label, scale])

  // Collisions depend on page text, so they are worked out for the whole plan.
  useEffect(() => {
    if (!plan.labels.length) return
    let current = true
    void (async () => {
      const text = new Map<number, SearchFragment[]>()
      for (const item of plan.labels) {
        if (!current) return
        text.set(item.pageIndex, (await textOf(pdf).text(item.pageIndex)).fragments)
      }
      const others = withoutLabelGroup(store.state.overlays, config.position)
      if (current) setCollisions({ labels: plan.labels, pages: labelCollisions(plan.labels, config.fontSize, pages, others, text) })
    })()
    return () => { current = false }
  }, [plan.labels, pdf, store, config.fontSize, config.position, pages])

  const hits = collisions?.labels === plan.labels ? collisions.pages : null
  const checked = !!hits && !plan.problem && !!plan.labels.length
  const apply = () => {
    if (!checked) return
    const before = store.state.overlays
    store.dispatch(swapOverlays(msg('objects.undo.pageLabels'), before, [...withoutLabelGroup(before, config.position), ...labelOverlays(plan.labels, config)]))
    onClose()
  }
  const update = (changes: Partial<LabelConfig>) => {
    setConfig(value => ({ ...value, ...changes }))
    setAccepted(false)
    setPreviewIndex(0)
  }
  let rangeError = ''
  try { parsePageRange(config.range, pages.length) } catch (error) { rangeError = errorText(error, '') }
  // Said at drawing time, so a change of language reaches it.
  const problem = rangeError || (plan.problem ? errorText(plan.problem, t.pages.labels.invalid) : '')

  return (
    <dialog ref={dialog} className="password-dialog page-labels-dialog" aria-labelledby="page-labels-title" onCancel={event => { event.preventDefault(); onClose() }}>
      <form onSubmit={event => { event.preventDefault(); apply() }}>
        <h2 id="page-labels-title">{t.pages.labels.title}</h2>
        <div className="page-labels-layout">
          <div className="page-labels-fields">
            <label>{t.pages.labels.text}
              <input autoFocus type="text" value={config.template} onChange={event => update({ template: event.target.value })} />
              <small>{t.pages.labels.templateHelp}</small>
            </label>
            <label>{t.pages.labels.pages}
              <input type="text" value={config.range} placeholder={t.pages.labels.allPages(pages.length)} onChange={event => update({ range: event.target.value })} />
            </label>
            <label>{t.pages.labels.first}
              <input type="number" min={0} value={config.start} onChange={event => update({ start: Number(event.target.value) })} />
            </label>
            <fieldset className="page-labels-position">
              <legend>{t.pages.labels.position}</legend>
              {LABEL_POSITIONS.map(position => (
                <label key={position} title={t.pages.labels.positions[position]}>
                  <input type="radio" name="label-position" aria-label={t.pages.labels.positions[position]} checked={config.position === position} onChange={() => update({ position })} />
                </label>
              ))}
            </fieldset>
            <div className="page-labels-row">
              <label>{t.pages.labels.font}
                <select value={config.font} onChange={event => update({ font: event.target.value as LabelConfig['font'] })}>
                  <option value="helvetica">Helvetica</option>
                  <option value="times">Times</option>
                  <option value="courier">Courier</option>
                </select>
              </label>
              <label>{t.pages.labels.size}
                <input type="number" min={4} max={72} value={config.fontSize} onChange={event => update({ fontSize: Number(event.target.value) })} />
              </label>
              <label>{t.pages.labels.margin}
                <input type="number" min={0} value={config.margin} onChange={event => update({ margin: Number(event.target.value) })} />
              </label>
            </div>
          </div>
          <div className="page-labels-preview" aria-label={t.pages.labels.preview}>
            {page && size && label && <>
              <div className="page-labels-sheet" style={{ width: size.width * scale, height: size.height * scale }}>
                <canvas ref={canvas} />
                <span data-testid="label-preview" style={{ left: label.x * scale, bottom: label.y * scale, fontSize: config.fontSize * scale, fontFamily: CSS_FONT[config.font] }}>{label.text}</span>
              </div>
              <div className="page-labels-pager">
                <button type="button" aria-label={t.pages.labels.previous} disabled={previewIndex === 0} onClick={() => setPreviewIndex(value => value - 1)}>‹</button>
                <span>{t.pages.labels.previewPage(label.pageIndex + 1, Math.round(size.width), Math.round(size.height))}</span>
                <button type="button" aria-label={t.pages.labels.next} disabled={previewIndex >= plan.labels.length - 1} onClick={() => setPreviewIndex(value => value + 1)}>›</button>
              </div>
            </>}
          </div>
        </div>
        {problem && <p role="alert" className="export-error">{problem}</p>}
        {!!hits?.length && <label className="export-confirm">
          <input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />
          <span>{t.pages.labels.covers(hits.length, hits.slice(0, 8).map(index => index + 1).join(', '), hits.length > 8)}</span>
        </label>}
        <p className="export-detail">{t.pages.labels.note}</p>
        <div className="password-actions">
          <button type="button" onClick={onClose}>{t.common.cancel}</button>
          <button type="submit" className="export-primary" disabled={!checked || (!!hits?.length && !accepted)}>{plan.labels.length ? t.pages.labels.applyOn(plan.labels.length) : t.pages.labels.apply}</button>
        </div>
      </form>
    </dialog>
  )
}
