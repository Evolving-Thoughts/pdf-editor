import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { EditorStore } from '../core/editorStore'
import { replaceOverlays } from '../core/commands'
import { draftFoilItem } from '../core/foil'
import type { FoilItem } from '../core/foil'
import { selectedReplacement } from '../core/sourceText/directSelection'
import type { DirectSelection } from '../core/sourceText/directSelection'
import { cachedInspection, glyphSources, prefetchInspection, previewSource, previewSources, warmSourceWorkers } from '../core/sourceText/client'
import type { SourceAnalysis } from '../core/sourceText/client'
import type { EditWay } from '../core/sourceText/mixedPdf'
import { draftSpace, liveBlock, liveFont } from '../core/sourceText/editModel'
import type { EditFont, EditModel, LiveFont } from '../core/sourceText/editModel'
import { donorsFor, glyphStep, NO_SEARCH, searchPhase, unsearched } from '../core/sourceText/glyphSearch'
import type { GlyphEvent, GlyphSearch } from '../core/sourceText/glyphSearch'
import { substituteSuggestion } from '../core/sourceText/substitute'
import { caretStops, hitOffset, inlineLayout, modelLimits } from '../core/sourceText/inlineLayout'
import type { BlockLimits, InlineView } from '../core/sourceText/inlineLayout'
import { compactHistory, historyStep, emptyHistory, mapDraftKeys, mapDraftState, recordEdit, recordStep, redoDraft, undoDraft, withDraft } from '../core/sourceText/draftHistory'
import type { DraftHistory, DraftState } from '../core/sourceText/draftHistory'
import { checkOf, identityParts, isCurrent, nextQueued, NO_CHECKS, paragraphIdentity, paragraphStep } from '../core/sourceText/paragraphFlow'
import type { CheckEvent, Checks, Way } from '../core/sourceText/paragraphFlow'
import { pushPlan, pushShift } from '../core/sourceText/pushDown'
import { roomLeft, roomMessage } from '../core/sourceText/textRoom'
import { TIGHTEN_MAX, tightenBlock, tighteningFor } from '../core/sourceText/tighten'
import { coverOverlays, hexColor } from '../core/sourceText/coverBox'
import { union } from '../core/sourceText/space'
import type { Box } from '../core/sourceText/space'
import { fitMessage, overflowTitle } from './sourceFit'
import { sourceRevisions, sourceTextBlocker, sourceTextRefusal } from '../core/sourceText/revision'
import type { SourcePageGeometry } from '../core/pdf/loadPdf'
import type { SearchFragment } from '../core/search'
import { SourceTextSelection } from './SourceTextSelection'
import { InlineSourceEditor } from './InlineSourceEditor'
import { pageBackground } from './pageBackground'
import type { TextRange } from './InlineSourceEditor'
import { pdfDocuments } from './sourcePdfCache'
import type { PdfDocuments } from './sourcePdfCache'
import { Icon } from './Icon'
import type { ConfirmQuestion } from './ConfirmDialog'
import { ParagraphFlag, PreviewBar, PushPreview, RefuseCard, SubstitutePopover, WaysPopover } from './SourceWays'
import type { WayOffer } from './SourceWays'

/** Undo/redo of unchecked drafts for the toolbar (see App). */
export interface SourceHistory { canUndo: boolean; canRedo: boolean; dirty: boolean; undo: () => void; redo: () => void }

type Stage = { bytes: ArrayBuffer; pageNumber: number; size: SourcePageGeometry; fragments: SearchFragment[]; width: number; height: number; canvas: HTMLCanvasElement }
/** Rendered pages of the panel (most recent last), so returning to a page or
 * opening a prerendered neighbour shows it at once. */
function stageCache(limit = 5) {
  const stages = new Map<string, { bytes: ArrayBuffer; promise: Promise<Stage> }>()
  const ids = new WeakMap<ArrayBuffer, number>()
  let next = 0
  const key = (bytes: ArrayBuffer, page: number, scale: number) => {
    let id = ids.get(bytes)
    if (id === undefined) ids.set(bytes, (id = next++))
    return `${id}:${page}:${scale.toFixed(4)}`
  }
  return {
    get(docs: PdfDocuments, bytes: ArrayBuffer, pageNumber: number, width: number, magnification: number): Promise<Stage> {
      return docs.get(bytes).then(async pdf => {
        const size = await pdf.getPageGeometry(pageNumber)
        const scale = Math.min(3, width / size.width * magnification), k = key(bytes, pageNumber, scale)
        const hit = stages.get(k)
        if (hit) { stages.delete(k); stages.set(k, hit); return hit.promise }
        const canvas = document.createElement('canvas')
        // Extraction only dims unproved regions. It never authorizes an edit.
        const promise = Promise.all([pdf.renderPage(pageNumber, canvas, scale), pdf.getSearchText(pageNumber).catch(() => [])])
          .then(([, fragments]) => ({ bytes, pageNumber, size, fragments, width: size.width * scale, height: size.height * scale, canvas }))
        stages.set(k, { bytes, promise })
        promise.catch(() => stages.delete(k))
        while (stages.size > limit) stages.delete(stages.keys().next().value!)
        return promise
      })
    },
    drop(bytes: ArrayBuffer) { for (const [k, v] of stages) if (v.bytes === bytes) stages.delete(k) },
  }
}
type StageCache = ReturnType<typeof stageCache>
/** Renders off-screen and swaps the finished canvas in, so the previous page
 * stays visible while the next one renders (no blank flash). */
function PdfPreview({ docs, stages, view, bytes, pageNumber, prefetch, onReady, label, children }: {
  docs: PdfDocuments; stages: StageCache
  /** The page shown: while its changed bytes render, the previous rendering of the same page stays usable. */
  view: string
  bytes: ArrayBuffer; pageNumber: number; prefetch?: { bytes: ArrayBuffer; pageNumber: number }[]
  onReady: (ready: boolean) => void; label: string; children?: (stage: Stage) => ReactNode
}) {
  const host = useRef<HTMLDivElement>(null), container = useRef<HTMLDivElement>(null)
  const [error, setError] = useState(''), [magnification, setMagnification] = useState(1)
  const [shownStage, setStage] = useState<{ stage: Stage; view: string; magnification: number } | null>(null)
  const stage = shownStage?.stage ?? null
  const current = !!stage && stage.bytes === bytes && stage.pageNumber === pageNumber && shownStage?.magnification === magnification
  const sameView = !!stage && shownStage?.view === view
  useEffect(() => {
    let stopped = false
    queueMicrotask(() => { if (!stopped) setError('') })
    const width = Math.min(950, Math.max(200, (container.current?.clientWidth ?? 600) - 32))
    void stages.get(docs, bytes, pageNumber, width, magnification).then(value => {
      if (stopped) return
      setStage({ stage: value, view, magnification })
      // Prerender the likely next pages once this one is shown.
      for (const p of prefetch ?? []) void stages.get(docs, p.bytes, p.pageNumber, width, magnification).catch(() => undefined)
    }).catch(problem => { if (!stopped) { setError(problem instanceof Error ? problem.message : 'Vorschau nicht verfügbar.'); onReady(false) } })
    return () => { stopped = true }
  }, [docs, stages, view, bytes, pageNumber, onReady, magnification, prefetch])
  useLayoutEffect(() => {
    if (!stage || !host.current) return
    stage.canvas.setAttribute('aria-label', label)
    if (host.current.firstChild !== stage.canvas) host.current.replaceChildren(stage.canvas)
  }, [stage, label])
  useEffect(() => { onReady(current) }, [current, onReady])
  return <><div className="source-zoom"><button aria-label="Vorschau verkleinern" disabled={magnification <= 1} onClick={() => setMagnification(value => Math.max(1, value - .5))}><Icon name="minus" size={18} /></button><span>{Math.round(magnification * 100)} %</span><button aria-label="Vorschau vergrößern" disabled={magnification >= 3} onClick={() => setMagnification(value => Math.min(3, value + .5))}><Icon name="plus" size={18} /></button></div>
    <div ref={container} className="source-pdf-preview">{error && <p role="alert">{error}</p>}<div className={`source-page-stage${current ? '' : ' source-page-loading'}`} style={stage ? { width: stage.width, height: stage.height } : undefined}><div ref={host} className="source-canvas-host" />{sameView && children?.(stage)}</div></div></>
}

/** Page thumbnails, rendered lazily from the cached source documents. */
function PageStrip({ docs, pages, sourceOf, current, disabled, live, onPick, marks }: {
  docs: PdfDocuments; pages: { id: string; name: string; sourceIndex: number }[]; sourceOf: (id: string) => ArrayBuffer | undefined
  current: string; disabled: boolean; live: boolean; onPick: (id: string) => void
  /** Pages with drafts or checked results, with a short label. */
  marks: ReadonlyMap<string, string>
}) {
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => { list.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' }) }, [current])
  return <nav className="source-pages" aria-label="Seiten"><h3>Seiten</h3><ol ref={list}>
    {pages.map((p, i) => <li key={p.id}><button type="button" aria-current={p.id === current ? 'page' : undefined} disabled={disabled} onClick={() => onPick(p.id)}>
      <Thumb docs={docs} bytes={live ? sourceOf(p.id) : undefined} pageNumber={p.sourceIndex + 1} root={list} /><span className="source-page-name"><span className="visually-hidden">Seite </span>{i + 1} · {p.name}</span>{marks.has(p.id) && <span className="source-page-mark">{marks.get(p.id)}</span>}
    </button></li>)}
  </ol></nav>
}
function Thumb({ docs, bytes, pageNumber, root }: { docs: PdfDocuments; bytes?: ArrayBuffer; pageNumber: number; root: { current: HTMLElement | null } }) {
  const ref = useRef<HTMLSpanElement>(null), [visible, setVisible] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setVisible(true) }, { root: root.current, rootMargin: '200px 0px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [root])
  useEffect(() => {
    const element = ref.current
    if (!visible || !bytes || !element) return
    let stopped = false
    void (async () => {
      const pdf = await docs.get(bytes), size = await pdf.getPageSize(pageNumber)
      if (stopped) return
      const canvas = document.createElement('canvas')
      await pdf.renderPage(pageNumber, canvas, Math.min(84 / size.width, 108 / size.height))
      if (!stopped) element.replaceChildren(canvas)
    })().catch(() => undefined)
    return () => { stopped = true }
  }, [visible, docs, bytes, pageNumber])
  return <span ref={ref} className="source-thumb" aria-hidden="true" />
}


const clock = () => Date.now()
const NO_PAGES: NonNullable<EditorStore['state']['pages']> = []
const NONE: DraftState = { drafts: {}, active: null }
const EMPTY_ANALYSIS: SourceAnalysis = { digest: '', runs: [], blocks: [], fonts: [], rects: [] }

/** Drafts of all pages share one history: key = page id + paragraph identity
 * (original text and first-line origin), which survives changes of other
 * paragraphs on the same page. */
const SEP = '\u0001'
const keyOf = (pageId: string, ident: string) => pageId + SEP + ident
const splitKey = (key: string) => { const i = key.indexOf(SEP); return { pageId: key.slice(0, i), ident: key.slice(i + 1) } }
const identOf = (m: EditModel) => paragraphIdentity(m.text, m.lines[0].left, m.lines[0].baseline)
const fitOk = (v: InlineView | null | undefined) => v?.status.kind === 'ok'
/** A number per page source buffer: the scope of the character search. */
const bufferIds = new WeakMap<ArrayBuffer, number>()
let nextBufferId = 0
const bufferId = (bytes: ArrayBuffer) => { let id = bufferIds.get(bytes); if (id === undefined) bufferIds.set(bytes, (id = ++nextBufferId)); return id }
const quoteChars = (chars: readonly string[]) => chars.map(c => `„${c}“`).join(', ')
const missingOf = (v: InlineView | null | undefined) => (v?.status.kind === 'missing' ? v.status.chars ?? [] : [])
/** Donor fonts are converted once, so live blocks stay stable between renders. */
const donorFonts = new WeakMap<EditFont, LiveFont>()
const liveDonor = (f: EditFont) => { let l = donorFonts.get(f); if (!l) donorFonts.set(f, (l = liveFont(f))); return l }
const unionBox = (boxes: readonly Box[]) => boxes.reduce<Box | undefined>((a, b) => (a ? union(a, b) : b), undefined)
/** One way out at a time: a preview to confirm or discard. */
type WayStep =
  | { kind: 'closed' }
  | { kind: 'tighten'; key: string; text: string; percent: number }
  | { kind: 'push'; key: string; text: string; shift: number; moved: string[] }
type FragmentCheck = { kind: 'editing' } | { kind: 'checking'; run: number } | { kind: 'failed'; reason: string }
const wayEdit = (way: Way): EditWay => (way.kind === 'tighten' ? { tighten: way.percent } : way.kind === 'push' ? { push: way.shift } : {})

/** Inputs of the push plan from the page analysis (the worker builds the same from its own). */
function pushInputs(model: EditModel, models: readonly EditModel[], rects: readonly Box[], shift: number) {
  const owned = new Set(models.flatMap(m => m.space.own))
  const items = models.filter(m => m !== model).flatMap(m => { const box = unionBox(m.space.own.map(i => rects[i])); return box ? [{ id: m.id, box, clip: m.space.clip }] : [] })
  const block = unionBox(model.space.own.map(i => rects[i]))
  return block ? { block, leading: model.leading, shift, items, fixed: rects.filter((_, i) => !owned.has(i)), limits: model.space.limits } : null
}
/** The fit of `model` with the paragraphs in `moved` lowered by `shift`. */
function pushedLimits(model: EditModel, models: readonly EditModel[], rects: readonly Box[], moved: readonly string[], shift: number): BlockLimits {
  const removed = new Set(models.filter(m => moved.includes(m.id)).flatMap(m => m.space.own))
  const extra = [...removed].map(i => ({ ...rects[i], bottom: rects[i].bottom - shift, top: rects[i].top - shift }))
  return { room: model.room, pinned: model.pinned, slots: model.slots, space: draftSpace(model, rects, removed, extra) }
}

export function SourceTextPanel({ store, original, onClose, onHistory, initialPage = 0, onPage, confirm, onDrafts, draftRequest, onTextbox, onTextTool }: {
  store: EditorStore; original: ArrayBuffer; onClose: () => void; onHistory?: (history: SourceHistory | null) => void
  /** Page index shown first (the page viewed before opening). */
  initialPage?: number; onPage?: (index: number) => void
  confirm: (question: ConfirmQuestion) => Promise<boolean>
  /** Open changes for the foil list. */
  onDrafts?: (items: FoilItem[]) => void
  /** Open this draft (from the foil list). */
  draftRequest?: { key: string; n: number } | null
  /** A textbox was laid over a paragraph: show it in the document. */
  onTextbox?: (id: string) => void
  /** This page cannot be changed: continue with the text tool on it. */
  onTextTool?: (pageIndex: number) => void
}) {
  const version = useSyncExternalStore(store.subscribe, store.getVersion)
  const [docs] = useState(() => pdfDocuments()), [stages] = useState(() => stageCache())
  // Thumbnails wait for the first page view, which has priority.
  const [shown, setShown] = useState(false)
  useEffect(() => () => docs.destroy(), [docs])
  useEffect(() => { warmSourceWorkers(2) }, [])
  const [pageId, setPageId] = useState(() => (store.state.pages?.[initialPage] ?? store.state.pages?.[0])?.id ?? '')
  const pageRef = useRef(pageId)
  useLayoutEffect(() => { pageRef.current = pageId })
  const [analysis, setAnalysis] = useState<(SourceAnalysis & { pageId: string; bytes: ArrayBuffer }) | null>(null)
  const [analysisError, setAnalysisError] = useState('')
  // Fragment flow (text without a proved paragraph): side-panel textarea, checked when left.
  const [selection, setSelection] = useState<DirectSelection | null>(null)
  const [text, setText] = useState('')
  const [fragment, setFragment] = useState<FragmentCheck>({ kind: 'editing' })
  const fragmentRun = useRef(0), fragmentRequest = useRef<AbortController | null>(null)
  // Inline flow: proved paragraphs edited directly on the page, on several pages.
  const [draft, setDraft] = useState<DraftState>(NONE)
  const history = useRef<DraftHistory>(emptyHistory()), draftRef = useRef(draft)
  const [counts, setCounts] = useState({ past: 0, future: 0 })
  useLayoutEffect(() => { draftRef.current = draft })
  const [checks, setChecks] = useState<Checks>(NO_CHECKS)
  const checksRef = useRef(checks)
  const step = useCallback((event: CheckEvent) => { checksRef.current = paragraphStep(checksRef.current, event); setChecks(checksRef.current) }, [])
  const requests = useRef(new Map<string, AbortController>())
  // Missing characters searched in other subsets of the same typeface (T21.8).
  const [glyphs, setGlyphs] = useState<GlyphSearch>(NO_SEARCH)
  const glyphsRef = useRef(glyphs)
  const glyphDispatch = useCallback((event: GlyphEvent) => { glyphsRef.current = glyphStep(glyphsRef.current, event); setGlyphs(glyphsRef.current) }, [])
  const [way, setWay] = useState<WayStep>({ kind: 'closed' })
  /** The last paragraph taken into the PDF: „Geprüft · passt“ beside it. */
  const [passed, setPassed] = useState<{ pageId: string; ident: string } | null>(null)
  const [notice, setNotice] = useState('')
  /** Last live fit of paragraphs on pages not shown, for the list. */
  const [fits, setFits] = useState<Readonly<Record<string, string>>>({})
  const [closing, setClosing] = useState(false)
  const settled = useRef<(() => void)[]>([])
  const textarea = useRef<HTMLTextAreaElement>(null)
  const analysisRequest = useRef<AbortController | null>(null)
  const pages = store.state.pages ?? NO_PAGES
  const page = pages.find(value => value.id === pageId)
  const pageNumberOf = useCallback((id: string) => pages.findIndex(p => p.id === id) + 1, [pages])
  useEffect(() => { const i = pages.findIndex(p => p.id === pageId); if (i >= 0) onPage?.(i) }, [pages, pageId, onPage])
  const sourceOf = useCallback((id: string) => {
    const p = store.state.pages?.find(value => value.id === id)
    return p?.sourceId === 'original' ? original : store.state.pageSources?.find(value => value.id === p?.sourceId)?.bytes
  }, [store, original])
  const source = page ? sourceOf(page.id) : undefined
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const refusal = useMemo(() => sourceTextRefusal(store.state, pageId), [store, pageId, version])
  // After a change of this page the previous analysis stays in use until the new one arrives,
  // so an open paragraph keeps its editor (and the keys typed into it).
  const current = analysis?.pageId === pageId ? analysis : null
  const stale = !!current && current.bytes !== source
  const pendingOpen = useRef<{ pageId: string; ident: string; from?: { x: number; y: number }; to?: { x: number; y: number } } | null>(null)
  const run = current?.runs.find(value => value.id === selection?.runId)
  const fonts = useMemo(() => (current?.fonts ?? []).map(liveFont), [current])
  const models = useMemo(() => new Map((current?.blocks ?? []).map(b => [b.id, b])), [current])
  const byIdent = useMemo(() => new Map((current?.blocks ?? []).map(b => [identOf(b), b])), [current])
  const blockIds = useMemo(() => new Set(models.keys()), [models])
  const allKeys = useMemo(() => Object.keys(draft.drafts), [draft.drafts])
  const draftModels = useMemo(() => allKeys.map(splitKey).filter(k => k.pageId === pageId && byIdent.has(k.ident)).map(k => byIdent.get(k.ident)!), [allKeys, byIdent, pageId])
  // Search answers belong to the analysis they were asked for; another page source starts empty.
  const searchScope = current ? bufferId(current.bytes) : null, digest = current?.digest ?? ''
  useLayoutEffect(() => { glyphDispatch({ type: 'scope', scope: searchScope }) }, [searchScope, glyphDispatch])
  const search = glyphs.scope === searchScope ? glyphs : NO_SEARCH
  const lives = useMemo(() => new Map([...models.values()].map(m => [m.id, liveBlock(m, fonts, donorsFor(search, m.id).map(liveDonor))])), [models, fonts, search])
  const live = useCallback((m: EditModel) => lives.get(m.id) ?? liveBlock(m, fonts), [lives, fonts])
  const textOf = useCallback((m: EditModel) => draft.drafts[keyOf(pageId, identOf(m))] ?? m.text, [draft.drafts, pageId])
  const activeKey = draft.active ? splitKey(draft.active.id) : null
  const model = draft.active && activeKey!.pageId === pageId ? byIdent.get(activeKey!.ident) : undefined
  const active = model && draft.active ? { key: draft.active.id, range: draft.active.range } : null
  const activeText = model ? textOf(model) : ''
  const limitsOf = useCallback((m: EditModel) => modelLimits(m, current?.rects ?? []), [current])
  const views = useMemo(() => {
    const out = new Map<string, InlineView | null>()
    for (const m of new Set([...draftModels, ...(model ? [model] : [])])) out.set(m.id, inlineLayout(live(m), textOf(m), limitsOf(m)))
    return out
  }, [draftModels, model, live, textOf, limitsOf])
  const baseView = model ? views.get(model.id) ?? null : null
  const missing = useMemo(() => missingOf(baseView), [baseView]), missingKey = missing.join('')
  const phase = model && missing.length ? searchPhase(search, model.id, missing) : null
  /** The fit line, also while a missing character is being looked for. */
  const fitFor = (m: EditModel) => {
    const v = views.get(m.id), lacking = missingOf(v), at = lacking.length ? searchPhase(search, m.id, lacking) : null
    return at === 'searching' || at === 'unsearched' ? { tone: 'neutral', text: `Suche ${quoteChars(lacking)} in derselben Schrift anderswo im Dokument …` } : fitMessage(v?.status, at === 'absent')
  }
  const fit = model ? fitFor(model) : undefined
  // A missing character is looked for only when it is actually missing, never on opening.
  useEffect(() => {
    const bytes = sourceOf(pageId)
    if (!model || searchScope === null || !bytes || bufferId(bytes) !== searchScope || !missingKey) return
    const open = unsearched(glyphsRef.current.scope === searchScope ? glyphsRef.current : NO_SEARCH, model.id, Array.from(missingKey))
    if (!open.length) return
    glyphDispatch({ type: 'search', scope: searchScope, block: model.id, chars: open })
    const run = glyphsRef.current.run
    void glyphSources(bytes, { digest, runId: model.runId, expectedText: model.expectedText, scope: 'paragraph' }, open, new AbortController().signal)
      .then(found => glyphDispatch({ type: 'answer', scope: searchScope, run, block: model.id, fonts: found }))
      .catch(() => glyphDispatch({ type: 'failed', scope: searchScope, run, block: model.id, chars: open }))
  }, [model, searchScope, digest, missingKey, glyphDispatch, sourceOf, pageId])
  // Ways out are worked out a moment after typing, not on every key.
  const settledText = useDeferredValue(activeText)
  const ways = useMemo(() => {
    if (!model || !current || !baseView || settledText !== activeText) return null
    const status = baseView.status
    if (status.kind !== 'overflow' && status.kind !== 'limit') return null
    const block = live(model), limits = limitsOf(model)
    const percent = tighteningFor(block, activeText, limits)
    const tighten: WayOffer = percent ? { available: true, text: `Zeichenabstand ${percent} % enger. Vorschau erst nach Klick.` } : { available: false, text: `Auch ${TIGHTEN_MAX} % enger reicht nicht.` }
    let push: (WayOffer & { shift?: number; moved?: string[] }) | undefined
    if (status.kind === 'overflow') {
      const all = current.blocks, lines = Math.max(1, status.after - status.before - model.room)
      const planAt = (shift: number) => { const input = pushInputs(model, all, current.rects, shift); return input ? pushPlan(input) : null }
      const shift = pushShift(lines, model.leading, s => {
        const plan = planAt(s)
        return !!plan?.ok && inlineLayout(block, activeText, pushedLimits(model, all, current.rects, plan.moved, s))?.status.kind === 'ok'
      })
      const plan = planAt(shift ?? lines * model.leading)
      if (shift !== null && plan?.ok) {
        const free = Math.floor(plan.room / model.leading)
        push = { available: true, text: `Unten auf der Seite ${free === 1 ? 'ist 1 Zeile' : `sind ${free} Zeilen`} frei. Die folgenden Absätze rutschen gemeinsam nach unten, nur auf dieser Seite.`, shift, moved: plan.moved }
      } else push = { available: false, text: plan && !plan.ok ? plan.reason : 'Auch mit nachgerückten Absätzen passt der Text nicht.' }
    }
    return { title: overflowTitle(status), tighten, percent, push }
  }, [model, current, baseView, settledText, activeText, live, limitsOf])
  // Nowhere in the typeface: a plain stand-in the font has, as a one-click suggestion.
  const substitute = useMemo(() => {
    if (!model || !baseView || phase !== 'absent' || settledText !== activeText) return null
    const block = live(model), limits = limitsOf(model)
    return { chars: missing, suggestion: substituteSuggestion(activeText, missing, t => missingOf(inlineLayout(block, t, limits))) }
  }, [model, baseView, phase, settledText, activeText, live, limitsOf, missing])
  const previewing = way.kind !== 'closed' && !!active && way.key === active.key && way.text === activeText ? way : null
  const view = useMemo(() => {
    if (!model || !previewing || !current) return baseView
    return previewing.kind === 'tighten'
      ? inlineLayout(tightenBlock(live(model), previewing.percent), activeText, limitsOf(model))
      : inlineLayout(live(model), activeText, pushedLimits(model, current.blocks, current.rects, previewing.moved, previewing.shift))
  }, [model, previewing, current, baseView, live, activeText, limitsOf])
  const draftPages = useMemo(() => new Set(allKeys.map(k => splitKey(k).pageId)), [allKeys])
  const fragmentDirty = !!selection && text !== selection.text
  const dirty = allKeys.length > 0 || fragmentDirty
  const bump = () => setCounts({ past: history.current.past.length, future: history.current.future.length })
  const setDrafts = (next: DraftState) => { draftRef.current = next; setDraft(next) }

  // The page analysis: the shown page's current bytes. Drafts stay when the
  // document changes; drafts of this page are found again by their identity.
  useEffect(() => {
    analysisRequest.current?.abort(); const controller = new AbortController(); analysisRequest.current = controller
    queueMicrotask(() => { if (!controller.signal.aborted) { setSelection(null); setText(''); setFragment({ kind: 'editing' }); setAnalysisError('') } })
    if (!source || !page || refusal) return () => controller.abort()
    const bytes = source
    void cachedInspection(bytes, page.sourceIndex, controller.signal).then(result => {
      if (controller.signal.aborted) return
      setAnalysis({ ...result, pageId, bytes })
      if (!result.runs.some(value => value.selection)) setAnalysisError('Keine sicher markierbaren Originaltextstellen nachgewiesen. Bei Scans ist zunächst OCR nötig; Text-PDFs können nicht unterstützte Schriften oder Strukturen enthalten.')
      const idents = new Set(result.blocks.map(identOf))
      const lost = Object.keys(draftRef.current.drafts).filter(k => { const { pageId: p, ident } = splitKey(k); return p === pageId && !idents.has(ident) && !['queued', 'checking'].includes(checkOf(checksRef.current, k).kind) })
      if (lost.length) {
        const gone = new Set(lost)
        history.current = compactHistory(mapDraftKeys(history.current, k => (gone.has(k) ? null : k)), draftRef.current)
        setDrafts(mapDraftState(draftRef.current, k => (gone.has(k) ? null : k)))
        for (const k of lost) step({ type: 'discard', key: k })
        bump()
        setNotice(lost.length === 1 ? 'Eine offene Änderung passte nach der letzten Änderung nicht mehr zum Text und wurde verworfen.' : `${lost.length} offene Änderungen passten nach der letzten Änderung nicht mehr zum Text und wurden verworfen.`)
      }
      // The neighbours are the likely next pages: analyze them in the background.
      const all = store.state.pages ?? [], at = all.findIndex(value => value.id === page.id)
      for (const next of [all[at + 1], all[at - 1]]) { const b = next && !sourceTextBlocker(store.state, next.id) ? sourceOf(next.id) : undefined; if (b) prefetchInspection(b, next.sourceIndex) }
    }).catch(problem => { if (!controller.signal.aborted) { setAnalysis({ ...EMPTY_ANALYSIS, pageId, bytes }); setAnalysisError(problem instanceof Error ? problem.message : 'Textanalyse fehlgeschlagen.') } })
    return () => { controller.abort() }
  }, [pageId, page, source, refusal, store, sourceOf, step])
  useEffect(() => () => { analysisRequest.current?.abort(); fragmentRequest.current?.abort(); for (const c of requests.current.values()) c.abort() }, [])
  // Focus after React enables the textarea, including after a mouse selection.
  useEffect(() => { if (selection) { textarea.current?.focus({ preventScroll: true }); if (window.matchMedia('(max-width:760px)').matches) textarea.current?.scrollIntoView({ block: 'center' }) } }, [selection])

  /** Rename or drop draft keys everywhere: drafts, history, checks. */
  const rekey = useCallback((map: ReadonlyMap<string, string | null>, keepActiveAs?: [string, string]) => {
    const to = (k: string) => (map.has(k) ? map.get(k)! : k)
    const before = draftRef.current, next = mapDraftState(before, to)
    if (keepActiveAs && before.active?.id === keepActiveAs[0]) next.active = { ...before.active, id: keepActiveAs[1] }
    history.current = compactHistory(mapDraftKeys(history.current, to), next)
    setDrafts(next)
    for (const [from, target] of map) step(target === null ? { type: 'discard', key: from } : { type: 'rename', from, to: target })
    bump()
  }, [step])

  async function runCheck(key: string, token: number, value: string, chosen: Way) {
    const { pageId: p, ident } = splitKey(key)
    const entry = store.state.pages?.find(x => x.id === p), bytes = sourceOf(p)
    const blocker = sourceTextBlocker(store.state, p)
    if (!entry || !bytes || blocker) { step({ type: 'refused', key, run: token, reason: blocker ?? 'Die Seite ist nicht mehr verfügbar.' }); return }
    const controller = new AbortController()
    requests.current.get(key)?.abort(); requests.current.set(key, controller)
    try {
      const found = await cachedInspection(bytes, entry.sourceIndex, controller.signal)
      const m = found.blocks.find(b => identOf(b) === ident)
      if (!m) throw new Error('Der Absatz ist nach einer anderen Änderung nicht mehr eindeutig zu finden. Bitte den Absatz erneut öffnen.')
      const result = await previewSources(bytes, [{ selection: { digest: found.digest, runId: m.runId, expectedText: m.expectedText, scope: 'paragraph' }, replacement: value, way: wayEdit(chosen) }], controller.signal)
      // The result page must render before it can be taken over.
      const pdf = await docs.get(result); await pdf.renderPage(entry.sourceIndex + 1, document.createElement('canvas'), .25)
      docs.drop(result); stages.drop(result)
      if (controller.signal.aborted || !isCurrent(checksRef.current, key, token, value)) return
      if (sourceOf(p) !== bytes) { step({ type: 'stale', key, run: token }); return }
      store.dispatch(sourceRevisions(store.state, [{ pageId: p, bytes: result }]))
      const top = m.lines[0], newIdent = paragraphIdentity(value, top.left, top.baseline)
      const map = new Map<string, string | null>([[key, null]])
      if (chosen.kind === 'push') {
        const input = pushInputs(m, found.blocks, found.rects, chosen.shift), plan = input ? pushPlan(input) : null
        if (plan?.ok) for (const id of plan.moved) {
          const b = found.blocks.find(x => x.id === id)!, k = keyOf(p, identOf(b))
          if (k in draftRef.current.drafts || draftRef.current.active?.id === k) map.set(k, keyOf(p, paragraphIdentity(b.text, b.lines[0].left, b.lines[0].baseline - chosen.shift)))
        }
      }
      rekey(map, [key, keyOf(p, newIdent)])
      setPassed({ pageId: p, ident: newIdent })
      setNotice('Geprüft · passt. Die Änderung steht jetzt in der PDF und auf der Folie; Rückgängig nimmt sie zurück.')
    } catch (problem) {
      if (controller.signal.aborted) return
      step({ type: 'refused', key, run: token, reason: problem instanceof Error ? problem.message.replace(/ Es wurde nichts verändert\.$/, '') : 'Die Prüfung ist fehlgeschlagen.' })
    } finally { if (requests.current.get(key) === controller) requests.current.delete(key) }
  }

  // One check at a time, in the order paragraphs were left.
  useEffect(() => {
    const key = nextQueued(checks)
    if (!key) {
      if (!Object.values(checks.items).some(c => c.kind === 'checking')) { for (const done of settled.current.splice(0)) done() }
      return
    }
    step({ type: 'start', key })
    const c = checksRef.current.items[key]
    if (c?.kind !== 'checking') return
    void runCheck(key, c.run, c.text, c.way)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checks])

  /** Leave a paragraph: a change that fits is checked and taken over; one that does not stays open with its reason. */
  const leaveKey = (key: string) => {
    const value = draftRef.current.drafts[key]
    if (value === undefined) return
    const { pageId: p, ident } = splitKey(key), m = p === pageId ? byIdent.get(ident) : undefined
    const v = m ? inlineLayout(live(m), value, limitsOf(m)) : undefined
    const message = fitMessage(v?.status ?? undefined)
    if (m) setFits(prev => ({ ...prev, [key]: message.text }))
    const kind = checkOf(checksRef.current, key).kind
    if (kind === 'queued' || kind === 'checking') return
    // Still looking for a missing character: the worker searches the same way and decides.
    const own = sourceOf(p), scoped = own && glyphsRef.current.scope === bufferId(own) ? glyphsRef.current : NO_SEARCH
    const looking = !!m && missingOf(v).length > 0 && searchPhase(scoped, m.id, missingOf(v)) !== 'absent'
    step({ type: 'leave', key, text: value, problem: m && !fitOk(v) && !looking ? (v && (v.status.kind === 'overflow' || v.status.kind === 'limit') ? overflowTitle(v.status) : message.text.replace(/^Passt nicht · /, '')) : undefined })
  }
  const leaveActive = () => {
    const a = draftRef.current.active
    if (!a) return
    leaveKey(a.id)
    history.current = { ...history.current, group: undefined }
    setDrafts({ ...draftRef.current, active: null })
    setWay({ kind: 'closed' })
  }

  /** Undo/redo may change a draft on another page: show that page. */
  const restore = useCallback((before: DraftState, after: DraftState) => {
    const keys = new Set([...Object.keys(before.drafts), ...Object.keys(after.drafts)])
    const changed = [...keys].filter(k => before.drafts[k] !== after.drafts[k])
    for (const k of changed) { requests.current.get(k)?.abort(); step(k in after.drafts ? { type: 'edit', key: k } : { type: 'discard', key: k }) }
    const target = (changed[0] ?? after.active?.id) ? splitKey(changed[0] ?? after.active!.id).pageId : undefined
    if (target && target !== pageRef.current) setPageId(target)
    setWay({ kind: 'closed' })
  }, [step])
  // Draft history: the toolbar and Ctrl+Z step through unchecked edits first.
  const undo = useCallback(() => { const r = undoDraft(history.current, draftRef.current); if (!r) return; history.current = r.history; restore(draftRef.current, r.state); setDrafts(r.state); bump() }, [restore])
  const redo = useCallback(() => { const r = redoDraft(history.current, draftRef.current); if (!r) return; history.current = r.history; restore(draftRef.current, r.state); setDrafts(r.state); bump() }, [restore])
  const canUndo = counts.past > 0, canRedo = counts.future > 0
  useEffect(() => { onHistory?.({ canUndo, canRedo, dirty, undo, redo }) }, [onHistory, canUndo, canRedo, dirty, undo, redo])
  useEffect(() => () => onHistory?.(null), [onHistory])
  const stepHistory = useCallback((redoing: boolean) => {
    const choice = redoing ? historyStep(canRedo, dirty, store.canRedo) : historyStep(canUndo, dirty, store.canUndo)
    if (choice === 'draft') { if (redoing) redo(); else undo() }
    else if (choice === 'document') { if (redoing) store.redo(); else store.undo() }
  }, [undo, redo, canUndo, canRedo, dirty, store])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      // The fragment textarea keeps the browser's own undo.
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]')) return
      event.preventDefault()
      stepHistory(key === 'y' || event.shiftKey)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [stepHistory])

  /** The fragment textarea, checked and taken over when it is left. */
  async function checkFragment() {
    if (!selection || !run || !current || stale || !page || !source || text === selection.text || !text.trim() || fragment.kind === 'checking') return
    fragmentRequest.current?.abort(); const controller = new AbortController(); fragmentRequest.current = controller
    const token = ++fragmentRun.current, value = text, bytes = source, p = pageId
    setFragment({ kind: 'checking', run: token })
    try {
      const result = await previewSource(bytes, { digest: current.digest, runId: run.id, expectedText: run.text }, selectedReplacement(run, selection, value), controller.signal)
      const pdf = await docs.get(result); await pdf.renderPage(page.sourceIndex + 1, document.createElement('canvas'), .25)
      docs.drop(result); stages.drop(result)
      if (controller.signal.aborted || fragmentRun.current !== token || sourceOf(p) !== bytes) return
      store.dispatch(sourceRevisions(store.state, [{ pageId: p, bytes: result }]))
      setNotice('Geprüft · passt. Die Änderung steht jetzt in der PDF und auf der Folie; Rückgängig nimmt sie zurück.')
    } catch (problem) {
      if (!controller.signal.aborted && fragmentRun.current === token) setFragment({ kind: 'failed', reason: problem instanceof Error ? problem.message : 'Korrektur fehlgeschlagen.' })
    }
  }
  function select(value: DirectSelection) {
    if (stale) return
    leaveActive()
    if (fragmentDirty) void checkFragment()
    setSelection(value); setText(value.text); setFragment({ kind: 'editing' }); setAnalysisError(''); setPassed(null)
  }
  function openBlock(id: string, from?: { x: number; y: number }, to?: { x: number; y: number }) {
    const m = models.get(id)
    if (!m || !current) return
    // A paragraph chosen while the page is re-analyzed opens as soon as the new analysis is there.
    if (stale) { pendingOpen.current = { pageId, ident: identOf(m), from, to }; return }
    const key = keyOf(pageId, identOf(m))
    if (active?.key === key && !from) return
    if (active && active.key !== key) leaveActive()
    if (fragmentDirty) void checkFragment()
    const value = textOf(m), v = views.get(id) ?? inlineLayout(live(m), value, limitsOf(m))
    let range: TextRange = { start: value.length, end: value.length }
    if (v && from) {
      const stops = caretStops(v), a = hitOffset(v, stops, from.x, from.y, m.size), b = to ? hitOffset(v, stops, to.x, to.y, m.size) : a
      range = b < a ? { start: b, end: a, backward: true } : { start: a, end: b }
    }
    setSelection(null); setText(''); setAnalysisError(''); setPassed(null); setWay({ kind: 'closed' })
    history.current = { ...history.current, group: undefined }
    setDrafts({ ...draftRef.current, active: { id: key, range } })
  }
  /** A draft from the list or the foil: on another page, switch there with the caret at its end. */
  function openDraft(key: string) {
    if (!(key in draftRef.current.drafts)) return
    const { pageId: p, ident } = splitKey(key)
    if (p === pageId) { const m = byIdent.get(ident); if (m) openBlock(m.id); return }
    leaveActive()
    if (fragmentDirty) void checkFragment()
    const end = draftRef.current.drafts[key]?.length ?? 0
    history.current = { ...history.current, group: undefined }
    setDrafts({ ...draftRef.current, active: { id: key, range: { start: end, end } } }); setPageId(p); setPassed(null)
  }
  const openDraftRef = useRef(openDraft), openBlockRef = useRef(openBlock)
  useLayoutEffect(() => { openDraftRef.current = openDraft; openBlockRef.current = openBlock })
  useEffect(() => {
    const wanted = pendingOpen.current
    if (!current || stale || !wanted) return
    pendingOpen.current = null
    const m = wanted.pageId === pageId ? byIdent.get(wanted.ident) : undefined
    if (m) openBlockRef.current(m.id, wanted.from, wanted.to)
  }, [current, stale, byIdent, pageId])
  useEffect(() => { if (draftRequest) openDraftRef.current(draftRequest.key) }, [draftRequest])
  function edit(m: EditModel, value: string, range: TextRange) {
    if (!current) return
    const before = draftRef.current, key = keyOf(pageId, identOf(m))
    history.current = recordEdit(history.current, before, key, before.drafts[key] ?? m.text, value, clock())
    requests.current.get(key)?.abort()
    step({ type: 'edit', key })
    setDrafts(withDraft(before, key, value, m.text, range)); setPassed(null); bump()
  }
  /** The suggestion becomes one undo step of the draft; the paragraph stays open. */
  function takeSubstitute(m: EditModel, value: string) {
    history.current = { ...history.current, group: undefined }
    const end = Math.min(value.length, draftRef.current.active?.range.end ?? value.length)
    edit(m, value, { start: end, end })
    history.current = { ...history.current, group: undefined }
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.source-inline-input')?.focus({ preventScroll: true }))
  }
  function discardBlock(key: string) {
    const before = draftRef.current
    if (!(key in before.drafts)) return
    history.current = recordStep(history.current, before)
    const drafts = { ...before.drafts }; delete drafts[key]
    requests.current.get(key)?.abort(); step({ type: 'discard', key })
    setDrafts({ drafts, active: null }); setWay({ kind: 'closed' }); bump()
  }
  function discardAll() {
    const before = draftRef.current
    if (!Object.keys(before.drafts).length) return
    history.current = recordStep(history.current, before)
    for (const k of Object.keys(before.drafts)) { requests.current.get(k)?.abort(); step({ type: 'discard', key: k }) }
    setDrafts(NONE); setWay({ kind: 'closed' }); bump()
  }
  function pickPage(id: string) {
    if (id === pageId) return
    leaveActive()
    if (fragmentDirty) void checkFragment()
    setPageId(id)
  }
  /** „Text ändern beenden“: what fits is checked first; open changes are only dropped after asking. */
  async function finish() {
    if (closing) return
    leaveActive()
    if (fragmentDirty && fragment.kind === 'editing') await checkFragment()
    setClosing(true)
    if (Object.values(checksRef.current.items).some(c => c.kind === 'queued' || c.kind === 'checking')) await new Promise<void>(done => settled.current.push(done))
    const open = Object.keys(draftRef.current.drafts).length
    if (open && !await confirm({
      title: open === 1 ? 'Offene Änderung verwerfen?' : `${open} offene Änderungen verwerfen?`,
      message: open === 1 ? 'Ein geänderter Absatz passt so nicht in die PDF und ist noch nicht übernommen. Beim Beenden geht diese Änderung verloren.' : `${open} geänderte Absätze passen so nicht in die PDF und sind noch nicht übernommen. Beim Beenden gehen diese Änderungen verloren.`,
      confirmLabel: 'Verwerfen und beenden', danger: true,
    })) { setClosing(false); return }
    onClose()
  }
  /** „Als Textfeld darüberlegen“: one command with the cover field and the textbox. */
  function laidOver(stage: Stage) {
    if (!model || !active || !current || stale || !baseView || !page) return
    const area = unionBox(model.space.own.map(i => current.rects[i])) ?? unionBox(model.slots)!
    const lines = baseView.lines.map(l => baseView.glyphs.slice(l.from, l.to).map((g, k) => (g.char === '­' ? (k === l.to - l.from - 1 ? '-' : '') : g.char)).join('').trimEnd())
    const fontName = baseView.glyphs.find(g => g.char.trim())?.font.name ?? ''
    const overlays = coverOverlays({ pageId, lines, size: model.size, fontName, left: baseView.lines[0].left, firstBaseline: baseView.lines[0].baseline, area, transform: stage.size.sourceTransform, height: stage.size.height, fill: hexColor(pageBackground(stage.canvas, model.slots, stage.size)) })
    const key = active.key, before = store.state.overlays
    store.dispatch(replaceOverlays(before, [...before, ...overlays]))
    rekey(new Map([[key, null]]))
    setWay({ kind: 'closed' })
    onTextbox?.(overlays.at(-1)!.id)
  }
  function confirmWay() {
    if (!previewing) return
    step({ type: 'choose', key: previewing.key, text: previewing.text, way: previewing.kind === 'tighten' ? { kind: 'tighten', percent: previewing.percent } : { kind: 'push', shift: previewing.shift } })
    history.current = { ...history.current, group: undefined }
    setDrafts({ ...draftRef.current, active: null }); setWay({ kind: 'closed' })
  }
  const backToText = () => { setWay({ kind: 'closed' }); requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.source-inline-input')?.focus({ preventScroll: true })) }

  // Open changes for the list and the foil, in document order.
  const statusOf = (key: string): { kind: 'checking' } | { kind: 'open'; reason: string } | { kind: 'draft'; fit: string } => {
    const c = checkOf(checks, key)
    if (c.kind === 'queued' || c.kind === 'checking') return { kind: 'checking' }
    if (c.kind === 'open') return { kind: 'open', reason: c.reason }
    const { pageId: p, ident } = splitKey(key), m = p === pageId ? byIdent.get(ident) : undefined
    return { kind: 'draft', fit: m ? fitFor(m).text : fits[key] ?? 'Noch nicht geprüft.' }
  }
  const listed = [...allKeys].sort((a, b) => pageNumberOf(splitKey(a).pageId) - pageNumberOf(splitKey(b).pageId) || identityParts(splitKey(b).ident).baseline - identityParts(splitKey(a).ident).baseline)
  const foilDrafts = JSON.stringify(listed.flatMap(k => {
    const status = statusOf(k), { pageId: p, ident } = splitKey(k), parts = identityParts(ident)
    if (status.kind === 'draft' && k === draft.active?.id) return []
    return [draftFoilItem({ key: k, pageIndex: pageNumberOf(p) - 1, at: { x: parts.left, y: parts.baseline }, text: draft.drafts[k], status: status.kind === 'draft' ? { kind: 'open', reason: 'Noch nicht geprüft.' } : status })]
  }))
  useEffect(() => { onDrafts?.(JSON.parse(foilDrafts) as FoilItem[]) }, [onDrafts, foilDrafts])
  useEffect(() => () => onDrafts?.([]), [onDrafts])
  // The changed part of a paragraph, with a little context.
  const snippet = (key: string) => {
    const before = identityParts(splitKey(key).ident).text, after = draft.drafts[key] ?? before
    let i = 0
    while (i < before.length && i < after.length && before[i] === after[i]) i++
    let start = Math.max(0, i - 20)
    if (start) { const space = after.indexOf(' ', start); start = space >= 0 && space < i ? space + 1 : start }
    const end = Math.min(after.length, start + 56)
    return `${start ? '… ' : ''}${after.slice(start, end)}${end < after.length ? ' …' : ''}`
  }
  const scope = draftPages.size > 1 ? ` auf ${draftPages.size} Seiten` : ''
  const busyChecking = Object.values(checks.items).some(c => c.kind === 'checking' || c.kind === 'queued') || fragment.kind === 'checking'
  const neighbours = useMemo(() => {
    const at = pages.findIndex(value => value.id === pageId)
    return [pages[at + 1], pages[at - 1]].filter(Boolean).map(p => ({ bytes: sourceOf(p.id)!, pageNumber: p.sourceIndex + 1 })).filter(p => p.bytes)
  }, [pages, pageId, sourceOf])
  const onPreviewReady = useCallback((value: boolean) => { if (value) setShown(true) }, [])
  const passive = draftModels.filter(m => m.id !== model?.id)
  const flagged = passed?.pageId === pageId && !model ? byIdent.get(passed.ident) : undefined

  /** Page-space box → position on the stage, and where a note beside it fits. */
  function placeBeside(stage: Stage, box: Box, width: number): CSSProperties {
    const t = stage.size.sourceTransform, k = stage.width / stage.size.width
    const right = (box.right + t[4]) * k, left = (box.left + t[4]) * k, top = (t[5] - box.top) * k, bottom = (t[5] - box.bottom) * k
    if (stage.width - right >= width + 20) return { left: right + 12, top }
    return { left: Math.max(4, Math.min(left, stage.width - width - 4)), top: bottom + 8 }
  }
  function paragraphBox(m: EditModel, v: InlineView | null): Box {
    const slots = unionBox(m.slots)!
    const last = v?.lines.at(-1)
    return last ? union(slots, { left: slots.left, right: Math.max(slots.right, ...v!.lines.map(l => l.extent)), bottom: last.baseline - 0.3 * m.size, top: slots.top }) : slots
  }
  const roomText = (m: EditModel, v: InlineView) => {
    const lastLine = v.lines.at(-1)!, left = Math.min(...m.lines.map(l => l.left)), single = m.lines.length === 1
    const visible = v.glyphs.filter(g => g.width > 0)
    const r = roomLeft({ room: m.room, before: m.lines.length, after: v.lines.length, single, width: m.right - left, lastFree: (single ? m.limit : m.right) - lastLine.extent, charWidth: visible.reduce((s, g) => s + g.width, 0) / Math.max(1, visible.length) })
    return { lines: r.lines, text: roomMessage(r) }
  }
  const moving = previewing?.kind === 'push' && current ? unionBox(current.blocks.filter(b => previewing.moved.includes(b.id)).flatMap(b => b.space.own.map(i => current.rects[i]))) : undefined
  const movedNote = (moved: readonly string[], shift: number) => {
    const first = current?.blocks.find(b => b.id === moved[0])?.text ?? ''
    const lines = model ? Math.round(shift / model.leading) : 1
    return `${moved.length === 1 ? `„${first.slice(0, 24)}${first.length > 24 ? '…' : ''}“ rückt` : `„${first.slice(0, 24)}${first.length > 24 ? '…' : ''}“ und ${moved.length - 1} weitere Absätze rücken`} ${lines === 1 ? 'eine Zeile' : `${lines} Zeilen`} nach unten. Andere Seiten bleiben, wie sie sind.`
  }

  return <section className="source-correction" aria-label="Originaltext korrigieren">
    <aside className="source-editor">
      <h2>Originaltext korrigieren</h2><p>Einen umrahmten Absatz anklicken und direkt auf der Seite tippen. Beim Verlassen des Absatzes wird die Änderung in einer Kopie der PDF geprüft und übernommen, wenn sie passt.</p>
      {!selection && !active && !allKeys.length && <p className="source-instruction">Noch nichts ausgewählt. Absatz anklicken (Klickstelle = Cursor) oder mit Tab und Enter wählen. Gestrichelte Textfragmente erscheinen zum Bearbeiten hier im Seitenbereich.</p>}
      {active && model && <>
        <p className="source-font">Absatz mit {model.lines.length} {model.lines.length === 1 ? 'Zeile' : 'Zeilen'} · {model.size.toFixed(1).replace('.0', '')} pt{model.justified ? ' · Blocksatz' : ''}</p>
        <p id="source-fit" className={`source-fit source-fit-${fit!.tone}`} role="status">{fit!.text}</p>
        <p className="source-hint">Pfeiltasten, Pos1/Ende und Maus wie gewohnt. Strg+Z/Strg+Y nimmt Eingaben zurück. Esc oder ein Klick in einen anderen Absatz verlässt den Absatz und prüft ihn.</p>
      </>}
      {allKeys.length > 0 && <div className="source-drafts"><h3>{allKeys.length === 1 ? '1 offene Änderung' : `${allKeys.length} offene Änderungen`}{scope}</h3><ul>
        {listed.map(k => { const s = statusOf(k), p = splitKey(k).pageId, where = draftPages.size > 1 || p !== pageId ? `Seite ${pageNumberOf(p)} · ` : ''; return <li key={k} className={k === draft.active?.id ? 'source-draft-active' : undefined} data-state={s.kind}>
          <button type="button" className="source-draft-open" onClick={() => openDraft(k)}><span>{where}„{snippet(k)}“</span><small className={s.kind === 'open' ? 'source-fit-bad' : undefined}>{s.kind === 'checking' ? 'Wird geprüft …' : s.kind === 'open' ? `Offen · ${s.reason}` : s.fit}</small></button>
          <button type="button" className="source-draft-discard" aria-label={`Änderung verwerfen: ${snippet(k)}`} title="Änderung an diesem Absatz verwerfen" onClick={() => discardBlock(k)}><Icon name="close" size={16} /></button>
        </li> })}
      </ul></div>}
      {!active && run && <p className="source-font">{run.fontName} · {run.fontSize} pt · Nur dieses Textfragment – kein Absatzumbruch</p>}
      {!active && selection && <><label htmlFor="source-replacement">Ersatztext</label><textarea ref={textarea} id="source-replacement" maxLength={4096} value={text} disabled={!run || fragment.kind === 'checking'}
        onChange={event => { fragmentRequest.current?.abort(); fragmentRun.current++; setFragment({ kind: 'editing' }); setText(event.target.value) }}
        onBlur={() => void checkFragment()}
        onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void checkFragment() } }} />
        <p className="source-hint">Beim Verlassen des Felds (oder mit Strg+Enter) wird der Text in einer Kopie der PDF geprüft und übernommen.</p></>}
      {fragment.kind === 'failed' && <p role="alert">{fragment.reason}</p>}
      <p role="status" className="source-status">{closing ? 'Änderungen werden geprüft …' : busyChecking ? 'Text wird in einer Kopie der PDF geprüft …' : notice}</p>
      {analysisError && <p role="alert">{analysisError}</p>}
      <div className="source-actions">
        {allKeys.length > 1 && <button onClick={discardAll}>Alle Änderungen verwerfen</button>}
        <button onClick={() => void finish()} disabled={closing}>Text ändern beenden</button>
      </div>
      <p>Weniger Zeilen lassen freien Platz unter dem Absatz. Passt ein Text nicht, bieten sich Auswege an: etwas enger setzen, die Absätze darunter nachrücken oder ein Textfeld darüberlegen. Rückgängig bleibt verfügbar.</p>
      <PageStrip docs={docs} pages={pages} sourceOf={sourceOf} current={pageId} disabled={false} live={shown} onPick={pickPage}
        marks={new Map([...draftPages].map(p => [p, 'geändert']))} />
    </aside>
    <div className="source-context"><h2>Original-PDF · direkt im Absatz bearbeiten</h2>
      {current && !refusal && <div className="source-legend" aria-label="Unterstützung der Textbereiche"><span className="legend-paragraph">Durchgezogen: Absatz direkt bearbeitbar</span><span className="legend-fragment">Gestrichelt: nur Textfragment</span><span>Ausgegraut: Unterstützung nicht nachgewiesen · für Grund anklicken</span><small>Die Platzanzeige rechnet mit den Originalschriften. Verbindlich ist die Prüfung in der echten PDF.</small></div>}
      {refusal && page && <RefuseCard text={refusal.text} why={refusal.why} onTextbox={() => onTextTool?.(pageNumberOf(page.id) - 1)} />}
      {!current && !refusal && <p role="status">Analyse läuft – Unterstützung noch unbekannt.</p>}
      {source && page && <PdfPreview docs={docs} stages={stages} view={pageId} prefetch={neighbours} bytes={source} pageNumber={page.sourceIndex + 1} onReady={onPreviewReady} label="PDF-Seite mit bearbeitbaren Absätzen">
        {stage => current && !refusal && <>
          <SourceTextSelection runs={current.runs} size={stage.size} fragments={stage.fragments} selection={selection} onSelect={select} onReject={setAnalysisError} blocks={blockIds} fresh={!stale} editing={model?.id} drafted={new Set(passive.map(m => m.id))} onBlock={openBlock} />
          {passive.map(m => { const k = keyOf(pageId, identOf(m)), s = statusOf(k); return <InlineSourceEditor key={k} model={m} view={views.get(m.id) ?? null} text={textOf(m)} range={{ start: 0, end: 0 }} size={stage.size} canvas={stage.canvas} passive
            note={s.kind === 'open' ? `Offene Änderung · ${s.reason}` : s.kind === 'checking' ? 'Wird geprüft …' : undefined}
            onChange={() => undefined} onRange={() => undefined} onSubmit={() => undefined} onCancel={() => undefined} onActivate={at => openBlock(m.id, at)} /> })}
          {moving && previewing?.kind === 'push' && <PushPreview canvas={stage.canvas} size={stage.size} area={moving} shift={previewing.shift} fill={pageBackground(stage.canvas, [moving], stage.size)} note={movedNote(previewing.moved, previewing.shift)} />}
          {active && model && <InlineSourceEditor key={active.key} model={model} view={view} text={activeText} range={active.range} size={stage.size} canvas={stage.canvas}
            onChange={(value, range) => edit(model, value, range)}
            onRange={range => setDrafts({ ...draftRef.current, active: { id: active.key, range } })}
            onUndo={() => stepHistory(false)} onRedo={() => stepHistory(true)}
            onSubmit={leaveActive} onCancel={() => { if (previewing) backToText(); else leaveActive() }} />}
          {active && model && view && !previewing && fitOk(baseView) && <ParagraphFlag style={placeBeside(stage, paragraphBox(model, view), 260)} room={roomText(model, view).lines}>{roomText(model, view).text}</ParagraphFlag>}
          {active && model && ways && !previewing && <WaysPopover style={placeBeside(stage, paragraphBox(model, view), 320)} title={ways.title} tighten={ways.tighten} push={ways.push}
            onTighten={() => { if (ways.percent) setWay({ kind: 'tighten', key: active.key, text: activeText, percent: ways.percent }) }}
            onPush={() => { if (ways.push?.available && ways.push.shift && ways.push.moved) setWay({ kind: 'push', key: active.key, text: activeText, shift: ways.push.shift, moved: ways.push.moved }) }}
            onTextbox={() => laidOver(stage)} onShorter={backToText} />}
          {active && model && substitute && !previewing && <SubstitutePopover style={placeBeside(stage, paragraphBox(model, view), 320)} chars={substitute.chars} suggestion={substitute.suggestion}
            onApply={() => { if (substitute.suggestion) takeSubstitute(model, substitute.suggestion.text) }} onBack={backToText} />}
          {flagged && <ParagraphFlag style={placeBeside(stage, unionBox(flagged.slots)!, 160)} checked>Geprüft · passt</ParagraphFlag>}
        </>}
      </PdfPreview>}
      {previewing?.kind === 'tighten' && <PreviewBar title={`Vorschau · Zeichenabstand ${previewing.percent} % enger`} scope="nur dieser Absatz" back="Verwerfen" confirm="Enger setzen übernehmen" onBack={backToText} onConfirm={confirmWay} />}
      {previewing?.kind === 'push' && page && <PreviewBar title="Vorschau · Nachrücken" scope={`nur Seite ${pageNumberOf(page.id)}`} back="Zurück" confirm="Nachrücken übernehmen" onBack={backToText} onConfirm={confirmWay} />}
    </div>
  </section>
}
