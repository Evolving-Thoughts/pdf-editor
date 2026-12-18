import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { type TableRegion, type TableWord } from '../core/tables/extract'
import { changeLines, changeLocale, changePage, chooseRegion, deleteRow, editCell, mergeWithNext, restoreCorrections, setColumnType, startReview, wordsLoaded } from '../core/tables/tableReview'
import type { NumberLocale } from '../core/tables/values'
import { buildOds, buildXlsx } from '../core/tables/workbook'
import { downloadFile } from '../core/pdf/downloadPdf'
import { pageSize, type DocumentPage } from '../core/pages'
import type { PdfHandle } from '../core/pdf/loadPdf'
import { Icon } from './Icon'
import { textOf } from '../core/textCache'
import { MessageError, say, sayText, t, type Msg, type Text } from '../i18n'

const STAGE_WIDTH = 460
const MIN_DRAG = 6
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const ODS_TYPE = 'application/vnd.oasis.opendocument.spreadsheet'

type TablePanelProps = { pdf: PdfHandle; pages: DocumentPage[]; fileName: string; initialPage: number; blocked: () => Msg | null; onClose: () => void }

const revisions = new WeakMap<object, number>()
let lastRevision = 0
const revisionOf = (value: object) => {
  let revision = revisions.get(value)
  if (revision === undefined) revisions.set(value, revision = ++lastRevision)
  return revision
}

/** A review belongs to one state of the document: a new PDF or page list (undo, redo, rebuilt pages) starts it over, so
 *  words, rows, corrections and the confirmation read from an earlier state, unredacted text included, never outlive it. */
export function TablePanel(props: TablePanelProps) {
  if (!props.pages.length) return null
  return <TableReviewPanel key={`${revisionOf(props.pdf)}-${revisionOf(props.pages)}`} {...props} />
}

/** Reviewing happens on this copy; the PDF and the editor state are never touched. `blocked`: why nothing may leave the browser
 *  now, the export's own reason (pending redactions after an undo, pages being rebuilt), checked again when saving (Codex review 3). */
function TableReviewPanel({ pdf, pages, fileName, initialPage, blocked, onClose }: TablePanelProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const gesture = useRef<{ x: number; y: number; moved: boolean; line?: number } | null>(null)
  const [words, setWords] = useState<{ pageIndex: number; words: TableWord[] } | null>(null)
  const [draft, setDraft] = useState<TableRegion | null>(null)
  // Follows a dragged column line; only a finished drag reaches the review.
  const [dragged, setDragged] = useState<number[] | null>(null)
  const [review, setReview] = useState(() => startReview(Math.max(0, Math.min(initialPage, pages.length - 1))))
  const { pageIndex, region, locale, rows, problem, reviewed, replaced } = review
  const lines = dragged ?? review.lines

  const showProblem = (text: Text) => setReview(state => ({ ...state, problem: text }))
  const size = pageSize(pages[pageIndex])
  const scale = Math.min(1.2, STAGE_WIDTH / size.width)

  useEffect(() => {
    const controller = new AbortController()
    if (canvas.current) void pdf.renderPage(pageIndex + 1, canvas.current, scale, controller.signal).catch(() => undefined)
    return () => controller.abort()
  }, [pdf, pageIndex, scale])

  useEffect(() => {
    let current = true
    void textOf(pdf).text(pageIndex).then(text => {
      if (!current) return
      const loaded = text.words
      setWords({ pageIndex, words: loaded })
      setReview(state => wordsLoaded(state, loaded))
    }).catch(() => { if (current) showProblem(t.pages.table.readFailed) })
    return () => { current = false }
  }, [pdf, pageIndex])

  const pageWords = useMemo(() => (words?.pageIndex === pageIndex ? words.words : null), [words, pageIndex])

  const updateLines = (next: number[]) => setReview(state => changeLines(state, pageWords, next))

  const point = (event: ReactPointerEvent) => {
    const box = stage.current!.getBoundingClientRect()
    return { x: Math.max(0, Math.min(size.width, (event.clientX - box.left) / scale)), y: Math.max(0, Math.min(size.height, (event.clientY - box.top) / scale)) }
  }
  const areaBetween = (a: { x: number; y: number }, b: { x: number; y: number }): TableRegion =>
    ({ left: Math.min(a.x, b.x), right: Math.max(a.x, b.x), top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y) })

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const line = (event.target as HTMLElement).dataset.line
    gesture.current = { ...point(event), moved: false, line: line === undefined ? undefined : Number(line) }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = gesture.current
    if (!start) return
    const here = point(event)
    start.moved ||= Math.hypot(here.x - start.x, here.y - start.y) * scale > MIN_DRAG
    if (!start.moved) return
    if (start.line !== undefined) setDragged(lines.map((value, index) => index === start.line ? here.x : value))
    else setDraft(areaBetween(start, here))
  }
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = gesture.current
    gesture.current = null
    setDraft(null)
    setDragged(null)
    if (!start) return
    const here = point(event)
    if (start.line !== undefined) {
      if (start.moved) updateLines(lines.map((value, index) => index === start.line ? here.x : value))
    } else if (start.moved) setReview(state => chooseRegion(state, pageWords, areaBetween(start, here)))
    else if (region && here.x > region.left && here.x < region.right && here.y > region.top && here.y < region.bottom) updateLines([...lines, here.x])
  }

  const save = (format: 'xlsx' | 'ods') => {
    const reason = blocked()
    if (reason) { showProblem(reason); return }
    try {
      const bytes = format === 'xlsx' ? buildXlsx(rows, locale) : buildOds(rows, locale)
      downloadFile(bytes, t.pages.table.fileName(fileName.replace(/\.pdf$/i, ''), format), format === 'xlsx' ? XLSX_TYPE : ODS_TYPE)
    } catch (error) {
      showProblem(error instanceof MessageError ? error.msg : t.pages.table.exportFailed)
    }
  }

  const blockedNow = blocked()
  const uncertain = rows.flat().filter(cell => cell.note).length
  const recognized = !!pages[pageIndex].ocr?.length
  const shownRegion = draft ?? region
  const columns = rows[0]?.length ?? 0

  return (
    <section className="table-panel" aria-label={t.pages.table.label}>
      <div className="table-source">
        <div className="table-source-bar">
          <button type="button" aria-label={t.pages.table.previous} disabled={pageIndex === 0} onClick={() => setReview(state => changePage(state, pageIndex - 1))}>‹</button>
          <span>{t.pages.table.pageOf(pageIndex + 1, pages.length)}</span>
          <button type="button" aria-label={t.pages.table.next} disabled={pageIndex === pages.length - 1} onClick={() => setReview(state => changePage(state, pageIndex + 1))}>›</button>
          <button type="button" disabled={!pageWords} onClick={() => setReview(state => chooseRegion(state, pageWords, { left: 0, right: size.width, top: 0, bottom: size.height }))}>{t.pages.table.wholePage}</button>
        </div>
        <div ref={stage} className="table-stage" style={{ width: size.width * scale, height: size.height * scale }} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { gesture.current = null; setDraft(null); setDragged(null) }}>
          <canvas ref={canvas} />
          {shownRegion && <div className="table-region" style={{ left: shownRegion.left * scale, top: shownRegion.top * scale, width: (shownRegion.right - shownRegion.left) * scale, height: (shownRegion.bottom - shownRegion.top) * scale }} />}
          {region && !draft && lines.map((line, index) => (
            <button
              key={index}
              type="button"
              className="table-line"
              data-line={index}
              aria-label={t.pages.table.boundary(index + 1)}
              style={{ left: line * scale, top: region.top * scale, height: (region.bottom - region.top) * scale }}
              onKeyDown={event => {
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                  event.preventDefault()
                  updateLines(lines.map((value, position) => position === index ? value + (event.key === 'ArrowLeft' ? -2 : 2) : value))
                } else if (event.key === 'Delete' || event.key === 'Backspace') {
                  event.preventDefault()
                  updateLines(lines.filter((_, position) => position !== index))
                }
              }}
            />
          ))}
        </div>
        <p className="table-hint">{t.pages.table.hint}</p>
      </div>
      <div className="table-review">
        <div className="table-review-bar">
          <h2>{t.pages.table.title}</h2>
          <label>{t.pages.table.numberFormat}
            <select value={locale} onChange={event => { const next = event.target.value as NumberLocale; setReview(state => changeLocale(state, next)) }}>
              <option value="de">{t.pages.table.german}</option>
              <option value="en">{t.pages.table.english}</option>
            </select>
          </label>
          <button type="button" onClick={onClose}>{t.pages.table.close}</button>
        </div>
        {problem && <p role="alert" className="export-error">{sayText(problem)}</p>}
        {replaced && <p role="status" className="password-warning">{t.pages.table.replaced} <button type="button" onClick={() => setReview(restoreCorrections)}>{t.pages.table.restore}</button></p>}
        {!rows.length && !problem && <p className="table-hint">{pageWords && !pageWords.length ? t.pages.table.noTextLayer : t.pages.table.noRegion}</p>}
        {!!rows.length && <>
          {recognized && <p className="password-warning">{t.pages.table.scan}</p>}
          <p className="table-hint">{t.pages.table.summary(rows.length, columns, uncertain)}</p>
          <div className="table-grid-wrap">
            <table className="table-grid">
              <thead>
                <tr>
                  <th aria-label={t.pages.table.rowActions} />
                  {Array.from({ length: columns }, (_, index) => (
                    <th key={index}>
                      <select aria-label={t.pages.table.columnAs(index + 1)} defaultValue="" onChange={event => { const value = event.target.value as 'number' | 'text' | ''; if (value) setReview(state => setColumnType(state, index, value)); event.target.value = '' }}>
                        <option value="">{t.pages.table.column(index + 1)}</option>
                        <option value="number">{t.pages.table.allNumber}</option>
                        <option value="text">{t.pages.table.allText}</option>
                      </select>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    <td className="table-row-actions">
                      <button type="button" aria-label={t.pages.table.deleteRow(rowIndex + 1)} onClick={() => setReview(state => deleteRow(state, rowIndex))}><Icon name="close" size={16} /></button>
                      <button type="button" aria-label={t.pages.table.mergeRow(rowIndex + 1)} disabled={rowIndex === rows.length - 1} onClick={() => setReview(state => mergeWithNext(state, rowIndex))}>↓</button>
                    </td>
                    {row.map((cell, columnIndex) => (
                      <td key={columnIndex} className={`${cell.note ? 'table-cell-note' : ''}${cell.type === 'number' ? ' table-cell-number' : ''}`}>
                        <input aria-label={t.pages.table.cell(rowIndex + 1, columnIndex + 1)} title={cell.note && say(cell.note)} value={cell.text} onChange={event => { const { value } = event.target; setReview(state => editCell(state, rowIndex, columnIndex, value)) }} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label className="export-confirm">
            <input type="checkbox" checked={reviewed} onChange={event => { const { checked } = event.target; setReview(state => ({ ...state, reviewed: checked })) }} />
            <span>{t.pages.table.confirm}</span>
          </label>
          {blockedNow && <p role="status" className="password-warning">{say(blockedNow)}</p>}
          <div className="table-export">
            <button type="button" className="export-primary" disabled={!reviewed || !!blockedNow} onClick={() => save('xlsx')}>{t.pages.table.saveXlsx}</button>
            <button type="button" className="export-primary" disabled={!reviewed || !!blockedNow} onClick={() => save('ods')}>{t.pages.table.saveOds}</button>
          </div>
        </>}
      </div>
    </section>
  )
}
