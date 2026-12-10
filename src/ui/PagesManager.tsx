import { NO_SELECTION } from '../core/selection'
import { documentComments } from '../core/comments'
import type { NativeWidget } from '../core/forms'
import { selectPages, type PageSelectionGesture } from '../core/pageSelection'
import { downloadPdf } from '../core/pdf/downloadPdf'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Icon } from './Icon'
import { EditorStore } from '../core/editorStore'
import {
  a4Size,
  commonPreviewScale,
  movePage,
  pageSize,
  pagePreviewSize,
  rotatePages,
  type CropMargins, cropFits, dragCropCorner } from '../core/pages'
import type { PendingPageChange } from '../core/locks'
import { importPageFile, preparePages, textPageBytes } from '../core/pdf/pageOperations'
import { extractInWorker, preflightInWorker } from '../core/pdf/exportJob'
import type { DocumentSnapshot } from '../core/pdf/documentOutput'
import { loadPdf, type PdfHandle } from '../core/pdf/loadPdf'
import { normalizeA4 } from '../core/pdf/normalizeA4'
import { isLocked, isWorking, PagesSession, type PagesOutcome, type PagesPorts, type PagesScreen } from '../core/pagesSession'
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

/** What the manager says about an outcome of the session, and whether it is a problem. Empty: nothing to say. */
function saidOf(outcome: PagesOutcome): { text: string; problem: boolean } {
  const m = t.pages.manager
  switch (outcome.kind) {
    case 'failed': return { problem: true, text: { a4: m.a4Failed, insert: m.insertFailed, extract: m.extractFailed, crop: m.failed, delete: m.failed }[outcome.what] }
    case 'changed': return { problem: true, text: { a4: m.changedReopen, insert: m.pagesChanged, extract: m.changedChoose, crop: m.changedChoose, delete: m.changedChoose }[outcome.what] }
    case 'rejected': return { problem: true, text: say(outcome.reason) }
    case 'ready': return { problem: false, text: outcome.what === 'a4' ? m.a4Preview : m.cropEditing }
    case 'cancelled': return { problem: false, text: { crop: outcome.byKey ? m.cropCancelledKept : m.cropCancelled, a4: m.a4Cancelled, delete: m.deleteCancelled, extract: m.extractCancelled, insert: '' }[outcome.what] }
    case 'done': return { problem: false, text: { crop: m.cropDone, a4: m.a4Done, delete: m.deleted(outcome.count), extract: m.extracted(outcome.count), insert: m.inserted(outcome.count) }[outcome.what] }
  }
}

/** The page manager's workers and files (T33.5). */
const portsOf = (originalBytes: number): PagesPorts<PdfHandle> => ({
  normalizeA4: snapshot => normalizeA4(snapshot),
  loadPreview: bytes => loadPdf(t.pages.manager.a4PreviewName, bytes),
  preflight: snapshot => preflightInWorker(snapshot),
  extract: (snapshot, ids) => extractInWorker(snapshot, ids),
  importPages: async (from, size) => {
    if (from.kind === 'text') return preparePages(await textPageBytes(from.text, size), t.pages.manager.textPageName)
    return importPageFile(from.file, size)
  },
  originalBytes,
})

interface Props {
  nativeWidgets?: NativeWidget[]
  pdf: PdfHandle
  store: EditorStore
  original: ArrayBuffer
  busy: boolean
  /** The pages could not be rebuilt (T35.2): still locked, said instead of „wird aktualisiert“. */
  failed?: boolean
  /** The running page change (crop, A4, delete, extract, insert) that blocks the rest of the app. */
  onPendingChange: (pending: PendingPageChange | null) => void
  /** Page index shown first (the page viewed before opening). */
  initialPage?: number
  onPage?: (index: number) => void
  snapshot: () => DocumentSnapshot
}
export function PagesManager({ nativeWidgets = [], pdf, store, original, snapshot, busy, failed = false, onPendingChange, initialPage = 0, onPage }: Props) {
  const pages = store.state.pages ?? []
  const first = pages[initialPage] ?? pages[0]
  const [selected, setSelected] = useState(first?.id ?? '')
  const [checkedIds, setCheckedIds] = useState<string[]>(first ? [first.id] : [])
  const anchor = useRef<string | null>(first?.id ?? null)
  const checked = new Set(checkedIds)
  const selection = pages.filter(page => checked.has(page.id)).map(page => page.id)
  const page = pages.find((p) => p.id === selected) ?? pages[0]
  const listRef = useRef<HTMLDivElement>(null)
  const pageIndex = pages.findIndex((p) => p.id === page?.id)
  useEffect(() => { if (pageIndex >= 0) onPage?.(pageIndex) }, [pageIndex, onPage])
  // Open at the page viewed before: show its row in the list.
  useEffect(() => { listRef.current?.querySelector<HTMLElement>('.page-manager-row.previewed')?.scrollIntoView({ block: 'nearest' }) }, [])
  const index = page ? pages.indexOf(page) : -1
  // null: the opening hint, said in the current language.
  const [message, setMessage] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [inserting, setInserting] = useState(false)
  const [source, setSource] = useState('file')
  const [position, setPosition] = useState(0)
  const [file, setFile] = useState<File | null>(null)
  const [text, setText] = useState('')
  // The flows that wait on something (T33.5): one session per open manager, its state drawn here.
  const tell = (outcome: PagesOutcome) => {
    if (outcome.kind === 'failed') { setProblem(errorText(outcome.error, saidOf(outcome).text)); return }
    if (outcome.kind === 'done' && outcome.what === 'insert' && outcome.first) {
      const first = outcome.first
      setSelected(first); setCheckedIds([first]); anchor.current = first; setInserting(false); setFile(null); setText('')
    }
    const said = saidOf(outcome)
    if (said.problem) setProblem(said.text)
    else { setProblem(null); if (said.text) setMessage(said.text) }
  }
  const [session] = useState(() => new PagesSession<PdfHandle>(store, portsOf(original.byteLength)))
  // The session reaches the manager through its screen, always with the latest render's callbacks.
  const latest = useRef({ snapshot, onPendingChange, pages, tell })
  useLayoutEffect(() => { latest.current = { snapshot, onPendingChange, pages, tell } })
  useLayoutEffect(() => {
    const screen: PagesScreen = {
      snapshot: () => latest.current.snapshot(),
      download: (bytes, ids) => {
        const all = latest.current.pages
        downloadPdf(bytes, ids.length === 1 ? t.pages.manager.extractName(all.findIndex(p => p.id === ids[0]) + 1) : t.pages.manager.extractNameMany(ids.length))
      },
      pending: change => latest.current.onPendingChange(change),
      told: outcome => latest.current.tell(outcome),
    }
    session.attach(screen)
    return () => session.detach(screen)
  }, [session])
  const flow = useSyncExternalStore(session.subscribe, session.getState)
  const working = isWorking(flow)
  const a4Open = flow.kind === 'a4'
  const a4Preview = flow.kind === 'a4' && flow.step === 'preview' ? flow.preview : null
  const a4Store = useMemo(() => {
    if (!a4Preview) return null
    const preview = new EditorStore()
    preview.restore({ overlays: a4Preview.prepared.overlays, pages: a4Preview.prepared.pages, pageSources: [a4Preview.prepared.source] })
    return preview
  }, [a4Preview])
  const activeCrop = flow.kind === 'crop' && flow.id === page?.id ? flow : null
  const deletePending = flow.kind === 'delete' ? flow : null
  const extractCheck = flow.kind === 'extract' && flow.step === 'confirm' ? flow : null
  const dialogRef = useRef<HTMLDialogElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState({ width: 600, height: 700 })
  const dragId = useRef<string | null>(null)
  const size = page ? pageSize(page) : { width: 595, height: 842 }
  // A common scale makes physical dimensions comparable between selections.
  const shownSize = a4Open ? a4Size(size) : size
  const scale = commonPreviewScale(pages.map(p => a4Open ? a4Size(pageSize(p)) : pagePreviewSize(p)), available)
  const frameMargins = activeCrop && cropFits(size, activeCrop.margins) ? activeCrop.margins : zero()
  const locked = busy || isLocked(flow)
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
        session.cancel('key')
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
    session.dropCrop()
    setProblem(null)
    if (!locked) {
      const next = selectPages(pages.map(p => p.id), selection, anchor.current, id, gesture)
      setCheckedIds(next.ids)
      anchor.current = next.anchor
    }
    setMessage(activeCrop ? t.pages.manager.cropDiscarded : a4Open ? t.pages.manager.a4Preview : gesture.range || gesture.toggle || gesture.checked !== undefined ? t.pages.manager.selectionUpdated : t.pages.manager.pageChosen)
  }
  // The pins carry the same numbers as in the editor.
  const commentNumbers = new Map(documentComments({ overlays: store.state.overlays, pages }).map((comment, index) => [comment.id, index + 1]))
  const pageProps = {
    nativeWidgets,
    commentNumbers,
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
  function cropDrag(event: React.PointerEvent<HTMLButtonElement>, corner: string) {
    if (!activeCrop || !event.isPrimary || event.button !== 0) return
    event.preventDefault()
    const el = event.currentTarget,
      rect = el.closest('.page-preview-paper')!.getBoundingClientRect(),
      initial = { ...frameMargins }
    el.setPointerCapture(event.pointerId)
    const move = (ev: PointerEvent) => {
      const point = { x: ((ev.clientX - rect.left) / rect.width) * size.width, y: ((ev.clientY - rect.top) / rect.height) * size.height }
      session.cropMargins(dragCropCorner(initial, size, corner, point))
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
            {extractCheck.messages.map(item => say(item)).map(message => <p key={message}>{message}</p>)}
            <div className="page-manager-actions">
              <button onClick={() => session.cancel()}>{t.common.cancel}</button>
              <button onClick={() => void session.confirmExtract()}>{t.pages.manager.saveAnyway}</button>
            </div>
          </div>
        ) : deletePending ? (
          <div className="page-delete-confirm">
            <p>{t.pages.manager.deleteQuestion(deletePending.ids.length)}</p>
            <div className="page-manager-actions">
              <button onClick={() => session.cancel()}>{t.common.cancel}</button>
              <button onClick={() => session.confirmDelete()}>{t.pages.manager.deleteCount(deletePending.ids.length)}</button>
            </div>
          </div>
        ) : a4Open ? (
          <div className="page-crop-controls">
            <h3>{t.pages.manager.a4Title}</h3>
            <p>{t.pages.manager.a4Keeps}</p>
            <p>{t.pages.manager.a4Portrait}<br />{t.pages.manager.a4Landscape}</p>
            <p>{t.pages.manager.a4Fit}</p>
            <div className="page-manager-actions">
              <button onClick={() => session.cancel()}>{t.common.cancel}</button>
              <button disabled={working || !a4Preview} onClick={() => session.applyA4()}>{t.pages.manager.a4Apply(pages.length)}</button>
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
                      session.cropMargins({ ...activeCrop.margins, [key]: e.target.value === '' ? NaN : Number(e.target.value) * MM })
                    }
                  />
                </label>
              ))}
            </div>
            <div className="page-manager-actions">
              <button
                onClick={() => session.cancel()}
              >
                {t.common.cancel}
              </button>
              <button
                onClick={() => session.applyCrop()}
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
                session.crop(selection[0])
              }}
            >
              {t.pages.manager.crop}
            </button>
            <button disabled={!selection.length || locked} onClick={() => void session.extract(selection)}>
              {t.pages.manager.extract}
            </button>
            <button
              disabled={!selection.length || locked}
              onClick={() => {
                setProblem(null)
                session.askDelete(selection)
              }}
            >
              {selection.length === 1 ? t.pages.manager.deleteOne : selection.length ? t.pages.manager.deleteCount(selection.length) : t.pages.manager.deleteNone}
            </button>
          </div>
        )}
        {!a4Open && !activeCrop && !deletePending && <div className="page-a4-global">
          <h3>{t.pages.manager.allPages}</h3>
          <button disabled={locked || !pages.length} onClick={() => { setProblem(null); void session.openA4() }}>{t.pages.manager.a4Open}</button>
          <small>{t.pages.manager.a4Optional}</small>
        </div>}
        {problem && (
          <p className="page-manager-error" role="alert">
            {problem}
          </p>
        )}
        <p className="page-manager-message" role="status">
          {busy ? (failed ? t.app.main.pagesNotUpdated : t.pages.manager.refreshing) : working ? t.pages.manager.working : message ?? t.pages.manager.start}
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
          <p role="status">{failed ? t.app.main.pagesNotUpdated : t.pages.manager.refreshing}</p>
        ) : (
          <>
            <div
              className="page-preview-paper"
              style={{ width: shownSize.width * scale, height: shownSize.height * scale }}
            >
              <PageView {...pageProps} nativeWidgets={a4Preview ? [] : nativeWidgets} pdf={a4Preview?.pdf ?? pdf} store={a4Store ?? store} overlays={a4Preview?.prepared.overlays ?? store.state.overlays} pageIndex={index} pageId={pages[index].id} zoom={scale} />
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
            if (flow.kind === 'insert') session.cancel()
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
                if (flow.kind === 'insert') session.cancel()
                setInserting(false)
                setProblem(null)
              }}
            >
              {t.common.cancel}
            </button>
            <button disabled={working} onClick={() => { setProblem(null); 
              if (source === 'text') void session.insert({ kind: 'text', text }, position)
              else if (file) void session.insert({ kind: 'file', file }, position)
              else setProblem(t.pages.manager.chooseFile)
            }}>
              {working ? t.pages.manager.inserting : t.pages.manager.insertButton}
            </button>
          </div>
        </dialog>
      )}
    </section>
  )
}
