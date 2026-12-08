import { NO_SELECTION } from '../core/selection'
import type { NativeWidget } from '../core/forms'
import { selectPages, type PageSelectionGesture } from '../core/pageSelection'
import { downloadPdf } from '../core/pdf/downloadPdf'
import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import { EditorStore } from '../core/editorStore'
import {
  a4Size,
  commonPreviewScale,
  replacePageDocument,
  cropPage,
  deletePages,
  insertPages,
  insertionPageSize,
  movePage,
  pageSize,
  pagePreviewSize,
  rotatePages,
  type CropMargins, cropFits, dragCropCorner } from '../core/pages'
import type { PendingPageChange } from '../core/locks'
import { importPageFile, preparePages, textPageBytes } from '../core/pdf/pageOperations'
import { extractInWorker, preflightInWorker } from '../core/pdf/exportJob'
import { selectDocument, type DocumentSnapshot } from '../core/pdf/documentOutput'
import { reviewExtraction } from '../core/pdf/preflight'
import { loadPdf, type PdfHandle } from '../core/pdf/loadPdf'
import { normalizeA4 } from '../core/pdf/normalizeA4'
import { PageView } from './PageView'
import { PageThumbnail } from './PageThumbnail'
import { KEY_ORDER, useKeys } from './keyRouter'
import { errorText, t } from '../i18n'
import { say } from '../i18n'

const MM = 72 / 25.4
const zero = (): CropMargins => ({ left: 0, top: 0, right: 0, bottom: 0 })
const SIDES = ['left', 'top', 'right', 'bottom'] as const
const noSelect = () => {}
function RotateIcon({ clockwise }: { clockwise: boolean }) {
  return (
    <svg
      className="tool-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
      style={clockwise ? undefined : { transform: 'scaleX(-1)' }}
    >
      <path d="M20 10a8 8 0 1 0-1 8M20 3v7h-7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
const defaultStyle = { fill: null, strokeColor: '#2455c7', strokeWidth: 3 }

interface Props {
  nativeWidgets?: NativeWidget[]
  pdf: PdfHandle
  store: EditorStore
  original: ArrayBuffer
  busy: boolean
  /** An open crop, A4 preview or delete question that blocks the rest of the app. */
  onPendingChange: (pending: PendingPageChange | null) => void
  /** Page index shown first (the page viewed before opening). */
  initialPage?: number
  onPage?: (index: number) => void
  snapshot: () => DocumentSnapshot
}
export function PagesManager({ nativeWidgets = [], pdf, store, original, snapshot, busy, onPendingChange, initialPage = 0, onPage }: Props) {
  const pages = store.state.pages ?? []
  const first = pages[initialPage] ?? pages[0]
  const [selected, setSelected] = useState(first?.id ?? '')
  const [checkedIds, setCheckedIds] = useState<string[]>(first ? [first.id] : [])
  const anchor = useRef<string | null>(first?.id ?? null)
  const checked = new Set(checkedIds)
  const selection = pages.filter(page => checked.has(page.id)).map(page => page.id)
  const [deletePending, setDeletePending] = useState<{ ids: string[]; version: number } | null>(null)
  const page = pages.find((p) => p.id === selected) ?? pages[0]
  const listRef = useRef<HTMLDivElement>(null)
  const pageIndex = pages.findIndex((p) => p.id === page?.id)
  useEffect(() => { if (pageIndex >= 0) onPage?.(pageIndex) }, [pageIndex, onPage])
  // Open at the page viewed before: show its row in the list.
  useEffect(() => { listRef.current?.querySelector<HTMLElement>('.page-manager-row.previewed')?.scrollIntoView({ block: 'nearest' }) }, [])
  const index = page ? pages.indexOf(page) : -1
  const [crop, setCrop] = useState<{ id: string; margins: CropMargins } | null>(null)
  const [a4Open, setA4Open] = useState(false)
  const [a4Preview, setA4Preview] = useState<{ pdf: PdfHandle; prepared: Awaited<ReturnType<typeof normalizeA4>>; store: EditorStore; version: number } | null>(null)
  const activeCrop = crop?.id === page?.id ? crop : null
  // null: the opening hint, said in the current language.
  const [message, setMessage] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [inserting, setInserting] = useState(false)
  const [source, setSource] = useState('file')
  const [position, setPosition] = useState(0)
  const [file, setFile] = useState<File | null>(null)
  const [text, setText] = useState('')
  const [working, setWorking] = useState(false)
  const [extractCheck, setExtractCheck] = useState<{ ids: string[]; version: number; messages: string[] } | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState({ width: 600, height: 700 })
  const request = useRef(0)
  const dragId = useRef<string | null>(null)
  const size = page ? pageSize(page) : { width: 595, height: 842 }
  // A common scale makes physical dimensions comparable between selections.
  const shownSize = a4Open ? a4Size(size) : size
  const scale = commonPreviewScale(pages.map(p => a4Open ? a4Size(pageSize(p)) : pagePreviewSize(p)), available)
  const frameMargins = activeCrop && cropFits(size, activeCrop.margins) ? activeCrop.margins : zero()
  const locked = busy || working || !!activeCrop || a4Open || !!deletePending || !!extractCheck
  useEffect(() => {
    onPendingChange(activeCrop ? 'crop' : a4Open ? 'a4' : deletePending ? 'delete' : null)
    return () => onPendingChange(null)
  }, [activeCrop, a4Open, deletePending, onPendingChange])
  useEffect(() => () => { void a4Preview?.pdf.destroy().catch(() => {}) }, [a4Preview])
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )
  useEffect(() => {
    if (inserting) dialogRef.current?.showModal()
  }, [inserting])
  useEffect(() => {
    const el = previewRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const r = entries[0].contentRect
      setAvailable({ width: r.width, height: Math.max(1, r.height) })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useKeys('late', KEY_ORDER.panelEscape, e => {
      if (e.key === 'Escape') {
        setCrop(null)
        setDeletePending(null)
        request.current++
        setA4Open(false); setA4Preview(null); setWorking(false)
        setMessage(deletePending ? t.pages.manager.deleteCancelled : a4Open ? t.pages.manager.a4Cancelled : t.pages.manager.cropCancelledKept)
      }
  }, { on: !!activeCrop || a4Open || !!deletePending })
  function run(work: () => void, message: string) {
    try {
      work()
      setProblem(null)
      setMessage(message)
    } catch (e) {
      setProblem(errorText(e, t.pages.manager.failed))
    }
  }
  function choosePage(id: string, gesture: PageSelectionGesture = {}) {
    if (busy || working || deletePending) return
    setSelected(id)
    setCrop(null)
    setProblem(null)
    if (!locked) {
      const next = selectPages(pages.map(p => p.id), selection, anchor.current, id, gesture)
      setCheckedIds(next.ids)
      anchor.current = next.anchor
    }
    setMessage(activeCrop ? t.pages.manager.cropDiscarded : a4Open ? t.pages.manager.a4Preview : gesture.range || gesture.toggle || gesture.checked !== undefined ? t.pages.manager.selectionUpdated : t.pages.manager.pageChosen)
  }
  const pageProps = {
    nativeWidgets,
    pdf,
    store,
    overlays: store.state.overlays,
    tool: 'select' as const,
    symbol: '✓',
    selection: NO_SELECTION,
    onSelection: noSelect,
    onSelect: noSelect,
    onImageDrop: noSelect,
    shapeStyle: defaultStyle,
    markerStyle: defaultStyle,
    readOnly: true,
  }
  async function openA4() {
    if (locked || !pages.length) return
    const token = ++request.current, version = store.getVersion()
    setA4Open(true); setWorking(true); setProblem(null)
    try {
      const prepared = await normalizeA4(snapshot())
      if (request.current !== token) return
      const previewPdf = await loadPdf(t.pages.manager.a4PreviewName, new Uint8Array(prepared.source.bytes))
      if (request.current !== token) { await previewPdf.destroy(); return }
      if (store.getVersion() !== version) { await previewPdf.destroy(); throw new Error(t.pages.manager.changedReopen) }
      const previewStore = new EditorStore()
      previewStore.restore({ overlays: prepared.overlays, pages: prepared.pages, pageSources: [prepared.source] })
      setA4Preview({ pdf: previewPdf, prepared, store: previewStore, version })
      setMessage(t.pages.manager.a4Preview)
    } catch (error) {
      if (request.current === token) {
        setProblem(errorText(error, t.pages.manager.a4Failed))
        setA4Open(false)
      }
    } finally { if (request.current === token) setWorking(false) }
  }
  function cancelA4() {
    request.current++; setA4Open(false); setA4Preview(null); setWorking(false); setProblem(null)
    setMessage(t.pages.manager.a4Cancelled)
  }
  async function insert() {
    if (working) return
    const token = ++request.current,
      before = store.state.pages,
      gap = position
    setWorking(true)
    setProblem(null)
    try {
      if (source === 'file' && !file) throw new Error(t.pages.manager.chooseFile)
      // Match the preceding displayed page; before the first page use that page.
      // Empty documents start at A4. Native attached PDFs retain their own size.
      const sheetSize = insertionPageSize(before ?? [], gap)
      const imported =
        source === 'text'
          ? await preparePages(await textPageBytes(text, sheetSize), t.pages.manager.textPageName)
          : await importPageFile(file!, sheetSize)
      if (request.current !== token) return
      if (store.state.pages !== before)
        throw new Error(t.pages.manager.pagesChanged)
      store.dispatch(insertPages(store.state, gap, imported.pages, imported.source, imported.overlays, original.byteLength))
      setSelected(imported.pages[0].id)
      setCheckedIds([imported.pages[0].id]); anchor.current = imported.pages[0].id
      setInserting(false)
      setFile(null)
      setText('')
      setMessage(t.pages.manager.inserted(imported.pages.length))
    } catch (e) {
      if (request.current === token)
        setProblem(errorText(e, t.pages.manager.insertFailed))
    } finally {
      if (request.current === token) setWorking(false)
    }
  }
  async function extract() {
    if (!selection.length || locked) return
    const ids = [...selection], version = store.getVersion()
    const token = ++request.current
    setWorking(true)
    setProblem(null)
    let messages: string[]
    try {
      const report = await preflightInWorker(selectDocument(snapshot(), ids))
      if (token !== request.current) return
      const review = reviewExtraction(report)
      if (review.rejected) {
        setProblem(say(review.rejected))
        setWorking(false)
        return
      }
      messages = review.confirm.map(item => say(item))
    } catch {
      if (token !== request.current) return
      messages = reviewExtraction(null).confirm.map(item => say(item))
    }
    if (messages.length) {
      setExtractCheck({ ids, version, messages })
      setWorking(false)
    } else await saveExtract(ids, version)
  }
  async function saveExtract(ids: string[], version: number) {
    setExtractCheck(null)
    const token = ++request.current
    setWorking(true)
    setProblem(null)
    try {
      if (store.getVersion() !== version) throw new Error(t.pages.manager.changedChoose)
      const bytes = await extractInWorker(snapshot(), ids)
      if (token !== request.current) return
      downloadPdf(bytes, ids.length === 1 ? t.pages.manager.extractName(pages.findIndex(p => p.id === ids[0]) + 1) : t.pages.manager.extractNameMany(ids.length))
      setMessage(t.pages.manager.extracted(ids.length))
    } catch (e) {
      if (token === request.current)
        setProblem(errorText(e, t.pages.manager.extractFailed))
    } finally {
      if (token === request.current) setWorking(false)
    }
  }
  function cropDrag(event: React.PointerEvent<HTMLButtonElement>, corner: string) {
    if (!activeCrop || !event.isPrimary || event.button !== 0) return
    event.preventDefault()
    const el = event.currentTarget,
      rect = el.closest('.page-preview-paper')!.getBoundingClientRect(),
      initial = { ...frameMargins }
    el.setPointerCapture(event.pointerId)
    const move = (ev: PointerEvent) => {
      const point = { x: ((ev.clientX - rect.left) / rect.width) * size.width, y: ((ev.clientY - rect.top) / rect.height) * size.height }
      setCrop({ id: page!.id, margins: dragCropCorner(initial, size, corner, point) })
    }
    const end = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', end)
      el.removeEventListener('lostpointercapture', end)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
    el.addEventListener('lostpointercapture', end)
  }
  return (
    <section className={`page-manager${activeCrop ? ' cropping' : ''}`} aria-label={t.pages.manager.title}>
      <aside className="page-manager-panel">
        <div className="page-manager-controls">
        <h2>{t.pages.manager.title}</h2>
        {!activeCrop && !a4Open && <div className="page-selection-tools">
          <p className="page-selection-count" role="status">{t.pages.manager.selectionCount(selection.length, pages.length)}</p>
          <button disabled={locked || !pages.length} onClick={() => setCheckedIds(pages.map(page => page.id))}>{t.pages.manager.selectAll}</button>
          <button disabled={locked || !selection.length} onClick={() => setCheckedIds([])}>{t.pages.manager.selectNone}</button>
        </div>}
        {pages.some((p) => p.hasForms) && (
          <details className="page-form-info">
            <summary>{t.pages.manager.formsSummary}</summary>
            <p>{t.pages.manager.formsDetail}</p>
          </details>
        )}
        {extractCheck ? (
          <div className="page-delete-confirm" role="group" aria-label={t.pages.manager.confirmExtract}>
            {extractCheck.messages.map(message => <p key={message}>{message}</p>)}
            <div className="page-manager-actions">
              <button onClick={() => { setExtractCheck(null); setMessage(t.pages.manager.extractCancelled) }}>{t.common.cancel}</button>
              <button onClick={() => void saveExtract(extractCheck.ids, extractCheck.version)}>{t.pages.manager.saveAnyway}</button>
            </div>
          </div>
        ) : deletePending ? (
          <div className="page-delete-confirm">
            <p>{t.pages.manager.deleteQuestion(deletePending.ids.length)}</p>
            <div className="page-manager-actions">
              <button onClick={() => { setDeletePending(null); setMessage(t.pages.manager.deleteCancelled) }}>{t.common.cancel}</button>
              <button onClick={() => run(() => {
                if (store.getVersion() !== deletePending.version) throw new Error(t.pages.manager.changedChoose)
                store.dispatch(deletePages(store.state, deletePending.ids))
                setDeletePending(null)
              }, t.pages.manager.deleted(deletePending.ids.length))}>{t.pages.manager.deleteCount(deletePending.ids.length)}</button>
            </div>
          </div>
        ) : a4Open ? (
          <div className="page-crop-controls">
            <h3>{t.pages.manager.a4Title}</h3>
            <p>{t.pages.manager.a4Keeps}</p>
            <p>{t.pages.manager.a4Portrait}<br />{t.pages.manager.a4Landscape}</p>
            <p>{t.pages.manager.a4Fit}</p>
            <div className="page-manager-actions">
              <button onClick={cancelA4}>{t.common.cancel}</button>
              <button disabled={working || !a4Preview} onClick={() => run(() => {
                if (!a4Preview || store.getVersion() !== a4Preview.version) throw new Error(t.pages.manager.changedReopen)
                store.dispatch(replacePageDocument(store.state, a4Preview.prepared.pages, a4Preview.prepared.source, a4Preview.prepared.overlays))
                setA4Open(false); setA4Preview(null)
              }, t.pages.manager.a4Done)}>{t.pages.manager.a4Apply(pages.length)}</button>
            </div>
            <small>{t.pages.manager.a4Note}</small>
          </div>
        ) : activeCrop ? (
          <div className="page-crop-controls">
            <h3>{t.pages.manager.cropTitle}</h3>
            <p>{t.pages.manager.cropHint}</p>
            <div className="page-crop-fields">
              {SIDES.map(key => (
                <label key={key}>
                  {t.pages.manager.cropField(t.pages.manager.margins[key])}
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={
                      Number.isFinite(activeCrop.margins[key])
                        ? +(activeCrop.margins[key] / MM).toFixed(1)
                        : ''
                    }
                    onChange={(e) =>
                      setCrop({
                        id: page!.id,
                        margins: {
                          ...activeCrop.margins,
                          [key]: e.target.value === '' ? NaN : Number(e.target.value) * MM,
                        },
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <div className="page-manager-actions">
              <button
                onClick={() => {
                  setCrop(null)
                  setProblem(null)
                  setMessage(t.pages.manager.cropCancelled)
                }}
              >
                {t.common.cancel}
              </button>
              <button
                onClick={() =>
                  run(() => {
                    store.dispatch(cropPage(store.state, page!.id, activeCrop.margins))
                    setCrop(null)
                  }, t.pages.manager.cropDone)
                }
              >
                {t.pages.manager.cropApply}
              </button>
            </div>
            <small>{t.pages.manager.cropNote}</small>
          </div>
        ) : (
          <div className="page-manager-actions page-manager-action-grid">
            <button
              disabled={busy || working}
              onClick={() => {
                setPosition(pages.length)
                setFile(null)
                setProblem(null)
                setInserting(true)
              }}
            >
              <Icon name="plus" size={18} className="tool-icon" />{t.pages.manager.insert}
            </button>
            <button
              disabled={!selection.length || locked}
              aria-label={t.pages.manager.rotateLeft(selection.length)}
              data-tip={t.pages.manager.rotateLeftTip}
              onClick={() =>
                run(() => store.dispatch(rotatePages(store.state, selection, false)), t.pages.manager.rotated(selection.length))
              }
            >
              <RotateIcon clockwise={false} /> {t.pages.manager.rotate}
            </button>
            <button
              disabled={!selection.length || locked}
              aria-label={t.pages.manager.rotateRight(selection.length)}
              data-tip={t.pages.manager.rotateRightTip}
              onClick={() =>
                run(() => store.dispatch(rotatePages(store.state, selection, true)), t.pages.manager.rotated(selection.length))
              }
            >
              <RotateIcon clockwise /> {t.pages.manager.rotate}
            </button>
            <button
              disabled={selection.length !== 1 || locked}
              onClick={() => {
                setSelected(selection[0])
                setProblem(null)
                setMessage(t.pages.manager.cropEditing)
                setCrop({ id: selection[0], margins: zero() })
              }}
            >
              {t.pages.manager.crop}
            </button>
            <button disabled={!selection.length || locked} onClick={() => void extract()}>
              {t.pages.manager.extract}
            </button>
            <button
              disabled={!selection.length || locked}
              onClick={() => {
                setProblem(null)
                setDeletePending({ ids: [...selection], version: store.getVersion() })
              }}
            >
              {selection.length === 1 ? t.pages.manager.deleteOne : selection.length ? t.pages.manager.deleteCount(selection.length) : t.pages.manager.deleteNone}
            </button>
          </div>
        )}
        {!a4Open && !activeCrop && !deletePending && <div className="page-a4-global">
          <h3>{t.pages.manager.allPages}</h3>
          <button disabled={locked || !pages.length} onClick={() => void openA4()}>{t.pages.manager.a4Open}</button>
          <small>{t.pages.manager.a4Optional}</small>
        </div>}
        {problem && (
          <p className="page-manager-error" role="alert">
            {problem}
          </p>
        )}
        <p className="page-manager-message" role="status">
          {busy ? t.pages.manager.refreshing : working ? t.pages.manager.working : message ?? t.pages.manager.start}
        </p>
        <small className="page-selection-help">{t.pages.manager.helpClick}<br />{t.pages.manager.helpKeys}</small>
        </div>
        <div ref={listRef} className="page-manager-list" aria-label={t.pages.manager.list} role="region" tabIndex={0}>
          {pages.map((p, i) => (
            <div
              key={p.id}
              className={`page-manager-row${checked.has(p.id) ? ' selected' : ''}${page?.id === p.id ? ' previewed' : ''}`}
              draggable={!locked}
              onDragStart={(e) => {
                dragId.current = p.id
                e.dataTransfer.setData('text/plain', p.id)
              }}
              onDragEnd={() => {
                dragId.current = null
              }}
              onDragOver={(e) => {
                if (!locked && dragId.current) e.preventDefault()
              }}
              onDrop={(e) => {
                e.preventDefault()
                const id = dragId.current
                dragId.current = null
                if (id && id !== p.id && !locked)
                  run(() => store.dispatch(movePage(store.state, id, i)), t.pages.manager.moved)
              }}
            >
              <label className="page-manager-check">
                <input type="checkbox" aria-label={t.pages.manager.choose(i + 1)} checked={checked.has(p.id)} disabled={locked}
                  onChange={event => {
                    const native = event.nativeEvent as MouseEvent
                    choosePage(p.id, { checked: event.target.checked, range: native.shiftKey, toggle: native.ctrlKey || native.metaKey })
                  }} />
              </label>
              <button
                className="page-manager-select"
                disabled={busy || working || !!deletePending}
                aria-pressed={page?.id === p.id}
                onClick={event => choosePage(p.id, { range: event.shiftKey, toggle: event.ctrlKey || event.metaKey })}
              >
                <PageThumbnail>
                  {!busy && (
                    <PageView
                      {...pageProps}
                      pageIndex={i}
                      pageId={p.id}
                      zoom={Math.min(42 / pageSize(p).width, 54 / pageSize(p).height)}
                    />
                  )}
                </PageThumbnail>
                <span>
                  {i + 1} · {p.name}
                  <small>
                    {t.pages.manager.rowSize((pageSize(p).width / MM).toFixed(0), (pageSize(p).height / MM).toFixed(0), p.rotation, a4Open)}
                  </small>
                </span>
              </button>
              <span className="page-manager-moves">
              <button
                disabled={locked || i === 0}
                aria-label={t.pages.manager.up(i + 1)}
                onClick={() =>
                  run(() => store.dispatch(movePage(store.state, p.id, i - 1)), t.pages.manager.moved)
                }
              ><Icon name="arrow-up" size={18} /></button>
              <button
                disabled={locked || i === pages.length - 1}
                aria-label={t.pages.manager.down(i + 1)}
                onClick={() =>
                  run(() => store.dispatch(movePage(store.state, p.id, i + 1)), t.pages.manager.moved)
                }
              ><Icon name="arrow-down" size={18} /></button>
              </span>
            </div>
          ))}
        </div>
      </aside>
      <div className="page-manager-preview" ref={previewRef} data-fit-width={available.width} data-fit-height={available.height}>
        {!page ? (
          <div className="page-manager-empty">
            <h2>{t.pages.manager.empty}</h2>
            <p>{t.pages.manager.emptyHint}</p>
          </div>
        ) : busy || (a4Open && !a4Preview) ? (
          <p role="status">{t.pages.manager.refreshing}</p>
        ) : (
          <>
            <div
              className="page-preview-paper"
              style={{ width: shownSize.width * scale, height: shownSize.height * scale }}
            >
              <PageView {...pageProps} nativeWidgets={a4Preview ? [] : nativeWidgets} pdf={a4Preview?.pdf ?? pdf} store={a4Preview?.store ?? store} overlays={a4Preview?.prepared.overlays ?? store.state.overlays} pageIndex={index} pageId={pages[index].id} zoom={scale} />
              {activeCrop && (
                <div className="page-crop-layer">
                  <div
                    className="page-crop-frame"
                    style={{
                      left: (frameMargins.left / size.width) * 100 + '%',
                      top: (frameMargins.top / size.height) * 100 + '%',
                      width: ((size.width - frameMargins.left - frameMargins.right) / size.width) * 100 + '%',
                      height:
                        ((size.height - frameMargins.top - frameMargins.bottom) / size.height) * 100 + '%',
                    }}
                  >
                    {['tl', 'tr', 'bl', 'br'].map((corner) => (
                      <button
                        key={corner}
                        className={`page-crop-grip ${corner}`}
                        aria-label={t.pages.manager.cropCorner(corner)}
                        onPointerDown={(e) => cropDrag(e, corner)}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
            <p>
              {a4Open ? t.pages.manager.a4PreviewLine((shownSize.width / MM).toFixed(0), (shownSize.height / MM).toFixed(0)) : ''}{t.pages.manager.previewLine(index + 1, page.name)}
              {!a4Open && <><br />{checked.has(page.id) ? t.pages.manager.inSelection : t.pages.manager.previewOnly}</>}
            </p>
          </>
        )}
      </div>
      {inserting && (
        <dialog
          ref={dialogRef}
          className="page-insert-dialog"
          onCancel={(e) => {
            e.preventDefault()
            request.current++
            setWorking(false)
            setInserting(false)
          }}
        >
          <h2>{t.pages.manager.insertTitle}</h2>
          <label htmlFor="page-insert-source">{t.pages.manager.source}</label>
          <select
            id="page-insert-source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            disabled={working}
          >
            <option value="file">{t.pages.manager.sourceFile}</option>
            <option value="text">{t.pages.manager.sourceText}</option>
          </select>
          {source === 'file' ? (
            <label>
              {t.pages.manager.file}
              <input
                type="file"
                accept="application/pdf,image/png,image/jpeg"
                disabled={working}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </label>
          ) : (
            <label>
              {t.pages.manager.text}
              <textarea
                value={text}
                disabled={working}
                onChange={(e) => setText(e.target.value)}
                placeholder={t.pages.manager.textPlaceholder}
              />
            </label>
          )}
          <label htmlFor="page-insert-position">{t.pages.manager.position}</label>
          <select
            id="page-insert-position"
            value={position}
            disabled={working}
            onChange={(e) => setPosition(Number(e.target.value))}
          >
            <option value={pages.length}>{t.pages.manager.atEnd}</option>
            {pages.length > 0 && <option value={0}>{t.pages.manager.atStart}</option>}
            {Array.from({ length: Math.max(0, pages.length - 1) }, (_, offset) => {
              const i = offset + 1
              return (
                <option key={i} value={i}>
                  {t.pages.manager.between(i, i + 1)}
                </option>
              )
            })}
          </select>
          <p>{t.pages.manager.insertNote}</p>
          {problem && (
            <p role="alert" className="page-manager-error">
              {problem}
            </p>
          )}
          <div className="page-manager-actions">
            <button
              onClick={() => {
                request.current++
                setWorking(false)
                setInserting(false)
                setProblem(null)
              }}
            >
              {t.common.cancel}
            </button>
            <button disabled={working} onClick={() => void insert()}>
              {working ? t.pages.manager.inserting : t.pages.manager.insertButton}
            </button>
          </div>
        </dialog>
      )}
    </section>
  )
}
