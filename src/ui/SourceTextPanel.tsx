import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, MutableRefObject, ReactNode } from 'react'
import type { EditorStore } from '../core/editorStore'
import { replaceOverlays } from '../core/commands'
import { placePageTop } from '../core/steadyScroll'
import { contentMax, leadOf, scrollSteadily, setSteadyLead, setSteadyTail, settleSteadyLead, useSteadyContent } from './useSteadyContent'
import { NO_NOTICE, noticeOnOpen, noticeText, said, type HeadNotice } from './headNotice'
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
import { closeParagraph, cssTime, holdSide, NOT_ZOOMED, openParagraph, paragraphZoomFor, refitParagraph, releaseSide, SIDE_FREE, zoomFlight, type Spot, type ZoomMotion } from '../core/paragraphZoom'
import type { ParagraphZoom, SideScroll } from '../core/paragraphZoom'
import { PHONE_WIDTH } from './foilPanelPreference'
import { useHelpWording } from './device'
import { wordHelp } from '../core/help'
import { SOURCE_FIELD_HINT, SOURCE_KEYS_LINE, SOURCE_KINDS_LINE, SOURCE_LEAD, SOURCE_UNDO } from './sourceWording'
import { roomLeft, roomMessage } from '../core/sourceText/textRoom'
import { TIGHTEN_MAX, tightenBlock, tighteningFor } from '../core/sourceText/tighten'
import { coverOverlays, hexColor } from '../core/sourceText/coverBox'
import { union } from '../core/sourceText/space'
import type { Box } from '../core/sourceText/space'
import { fitMessage, overflowShort, overflowTitle } from './sourceFit'
import { sourceRevisions, sourceTextBlocker, sourceTextRefusal } from '../core/sourceText/revision'
import { editAreas, editsNamed, freeByMoving, limitsWithEdits, paragraphBoxes, paragraphLock, pushBlockers, runBox } from '../core/sourceText/paragraphLocks'
import type { EditArea, ParagraphLock } from '../core/sourceText/paragraphLocks'
import type { SourcePageGeometry } from '../core/pdf/loadPdf'
import type { SearchFragment } from '../core/search'
import { SourceTextSelection } from './SourceTextSelection'
import { InlineSourceEditor } from './InlineSourceEditor'
import { pageBackground } from './pageBackground'
import type { TextRange } from './InlineSourceEditor'
import { pdfDocuments } from './sourcePdfCache'
import type { PdfDocuments } from './sourcePdfCache'
import { Icon } from './Icon'
import { placeChips, stateColumn, type Chip, type Rect, type StateColumn } from '../core/pageMargin'
import type { ConfirmQuestion } from './ConfirmDialog'
import { ParagraphFlag, PreviewBar, PushPreview, RefuseCard, SubstitutePopover, WaysPopover } from './SourceWays'
import type { WayOffer } from './SourceWays'
import { HelpLink } from './HelpLink'
import { textOf } from '../core/textCache'

/** Undo/redo of unchecked drafts for the toolbar (see App). */
export interface SourceHistory { canUndo: boolean; canRedo: boolean; dirty: boolean; undo: () => void; redo: () => void }
/** What the editor frame around „Text ändern“ (page rail, foil, bar, keys) asks of it. */
export interface SourceControls {
  /** Like „Text ändern beenden“: checks what fits, asks before dropping open changes; true when it closed. */
  finish: () => Promise<boolean>
  /** Show this page (from the page rail). */
  showPage: (index: number) => void
  /** Open this draft (from the foil list). */
  openDraft: (key: string) => void
  /** Drop this open change (from the foil list), undoable. */
  discard: (key: string) => void
}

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
    /** `scale` is the editor's zoom: the page has the same size here as in the document view. */
    get(docs: PdfDocuments, bytes: ArrayBuffer, pageNumber: number, scale: number): Promise<Stage> {
      return docs.get(bytes).then(async pdf => {
        const size = await pdf.getPageGeometry(pageNumber)
        const k = key(bytes, pageNumber, scale)
        const hit = stages.get(k)
        if (hit) { stages.delete(k); stages.set(k, hit); return hit.promise }
        const canvas = document.createElement('canvas')
        // Extraction only dims unproved regions. It never authorizes an edit.
        const promise = Promise.all([pdf.renderPage(pageNumber, canvas, scale), textOf(pdf).text(pageNumber - 1).then(text => text.fragments, () => [])])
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
function PdfPreview({ docs, stages, view, bytes, pageNumber, scale, prefetch, onError, onShown, label, children }: {
  docs: PdfDocuments; stages: StageCache
  /** The page shown: while its changed bytes render, the previous rendering of the same page stays usable. */
  view: string
  bytes: ArrayBuffer; pageNumber: number; scale: number; prefetch?: { bytes: ArrayBuffer; pageNumber: number }[]
  onError: (problem: string) => void; label: string; children?: (stage: Stage) => ReactNode
  /** A rendering is shown, laid out at its size (before paint). */
  onShown?: (stage: Stage, element: HTMLElement) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const [shownStage, setStage] = useState<{ stage: Stage; view: string; scale: number } | null>(null)
  const stage = shownStage?.stage ?? null
  const current = !!stage && stage.bytes === bytes && stage.pageNumber === pageNumber && shownStage?.scale === scale
  const sameView = !!stage && shownStage?.view === view
  useEffect(() => {
    let stopped = false
    void stages.get(docs, bytes, pageNumber, scale).then(value => {
      if (stopped) return
      setStage({ stage: value, view, scale })
      // Prerender the likely next pages once this one is shown.
      for (const p of prefetch ?? []) void stages.get(docs, p.bytes, p.pageNumber, scale).catch(() => undefined)
    }).catch(problem => { if (!stopped) onError(problem instanceof Error ? problem.message : 'Vorschau nicht verfügbar.') })
    return () => { stopped = true }
  }, [docs, stages, view, bytes, pageNumber, onError, scale, prefetch])
  useLayoutEffect(() => {
    if (!stage || !host.current) return
    stage.canvas.setAttribute('aria-label', label)
    if (host.current.firstChild !== stage.canvas) host.current.replaceChildren(stage.canvas)
  }, [stage, label])
  useLayoutEffect(() => { if (stage && host.current?.parentElement) onShown?.(stage, host.current.parentElement) }, [stage, onShown])
  return <div className={`source-page-stage${current ? '' : ' source-page-loading'}`} style={stage ? { width: stage.width, height: stage.height } : undefined}><div ref={host} className="source-canvas-host" />{sameView && children?.(stage)}</div>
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

/** Page-space box → its place on the stage, in pixels. */
function stageBox(stage: Stage, box: Box) {
  const t = stage.size.sourceTransform, k = stage.width / stage.size.width
  return { left: (box.left + t[4]) * k, top: (t[5] - box.top) * k, width: (box.right - box.left) * k, height: (box.top - box.bottom) * k }
}
/**
 * The page at its new zoom grows out of the old one (T26.14): drawn first so that the paragraph stands where it stood (`from`),
 * then settling into place in `--dur` with `--ease`. With reduced motion it only fades in. `data-zoom-motion` marks the move.
 */
function rideZoom(element: HTMLElement, from: Spot, to: Spot) {
  element.getAnimations().forEach(animation => animation.cancel())
  const style = getComputedStyle(element), motion: ZoomMotion = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'fade' : 'ride'
  const duration = cssTime(style.getPropertyValue('--dur')), easing = style.getPropertyValue('--ease').trim() || 'ease-out'
  if (!duration || !to.width || typeof element.animate !== 'function') return
  const at = element.getBoundingClientRect(), flight = zoomFlight(from, { left: at.left, top: at.top }, to)
  const frames = motion === 'ride'
    ? [{ transformOrigin: '0 0', transform: `translate(${flight.x}px, ${flight.y}px) scale(${flight.scale})` }, { transformOrigin: '0 0', transform: 'none' }]
    : [{ opacity: .6 }, { opacity: 1 }]
  element.dataset.zoomMotion = motion
  const animation = element.animate(frames, { duration, easing })
  const done = () => { if (!element.getAnimations().some(other => other !== animation && other.playState === 'running')) delete element.dataset.zoomMotion }
  animation.onfinish = done
  animation.oncancel = done
}
/** One line of a state at a paragraph (`.source-flag[data-place]`). */
const CHIP_HEIGHT = 22
const CHIP_HEIGHT_TWO = 40
/** States may say a little more than a note line. */
const CHIP_COLUMN_MAX = 280
const isPhone = () => window.matchMedia(`(max-width: ${PHONE_WIDTH}px)`).matches
/** The width the view gives a paragraph: inside its padding. */
const roomIn = (view: HTMLElement) => { const style = getComputedStyle(view); return view.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) }

/** Where a paragraph's new lines can go: below its last line, as wide as it may set. */
const reach = (m: EditModel) => ({ lastBaseline: m.lines.at(-1)!.baseline, leading: m.leading, left: Math.min(...m.slots.map(s => s.left)), right: Math.max(m.right, ...m.slots.map(s => s.right)) })
/** Inputs of the push plan from the page analysis (the worker builds the same from its own). Edits on
 * the page are content that does not move: nothing may slide under them, and a paragraph under one stays. */
function pushInputs(model: EditModel, models: readonly EditModel[], rects: readonly Box[], shift: number, areas: readonly EditArea[] = []) {
  const owned = new Set(models.flatMap(m => m.space.own))
  const items = models.filter(m => m !== model).flatMap(m => { const box = unionBox(m.space.own.map(i => rects[i])); return box ? [{ id: m.id, box, clip: m.space.clip }] : [] })
  const block = unionBox(model.space.own.map(i => rects[i]))
  return block ? { block, leading: model.leading, shift, items, fixed: [...rects.filter((_, i) => !owned.has(i)), ...areas.map(a => a.box)], limits: model.space.limits } : null
}
/** The fit of `model` with the paragraphs in `moved` lowered by `shift`. */
function pushedLimits(model: EditModel, models: readonly EditModel[], rects: readonly Box[], moved: readonly string[], shift: number, areas: readonly EditArea[]): BlockLimits {
  const removed = new Set(models.filter(m => moved.includes(m.id)).flatMap(m => m.space.own))
  const extra = [...removed].map(i => ({ ...rects[i], bottom: rects[i].bottom - shift, top: rects[i].top - shift }))
  return limitsWithEdits({ room: model.room, pinned: model.pinned, slots: model.slots, space: draftSpace(model, rects, removed, extra) }, reach(model), areas)
}
/** Everything a checked change touched, before and after, for the guard against edits on the page. */
function touchedBy(model: EditModel, after: SourceAnalysis, moved: readonly EditModel[], shift: number): Box[] {
  const before = unionBox(model.slots)!, top = model.lines[0]
  const same = after.blocks.find(b => Math.abs(b.lines[0].left - top.left) < .01 && Math.abs(b.lines[0].baseline - top.baseline) < .01)
  // Not found again: everything the paragraph could have grown into counts as touched.
  const now = same ? unionBox(same.slots)! : { ...before, bottom: before.bottom - (model.room + 1) * model.leading }
  return [before, now, ...moved.map(m => { const box = unionBox(m.slots)!; return { ...box, bottom: box.bottom - shift } })]
}

export function SourceTextPanel({ store, original, zoom, onZoom, refit, onClose, onHistory, initialPage = 0, initialTop, onPage, confirm, onDrafts, onControls, onTextbox, onTextTool, onShowEdit, focusFirst = false }: {
  store: EditorStore; original: ArrayBuffer; onHistory?: (history: SourceHistory | null) => void
  /** `top`: where the page's top edge stands on screen, so the document shows it there again (T26.9). */
  onClose: (top?: number) => void
  /** The editor's zoom from the bar: the page is shown at the same size as in the document view. */
  zoom: number
  /** On phones an opened paragraph is zoomed to its width, and closing it gives the zoom back. */
  onZoom?: (zoom: number) => void
  /**
   * Filled with the panel's answer to a changed room (the phone turned, T26.14): a zoomed paragraph stays zoomed, fitted to the
   * new width, and true says the zoom is taken care of. `pageFit`: the page's zoom in the new room for a zoom from before.
   */
  refit?: MutableRefObject<((pageFit: (before: number) => number) => boolean) | null>
  /** Page index shown first (the page viewed before opening). */
  initialPage?: number; onPage?: (index: number) => void
  /** Where the document showed that page's top edge on screen: it opens there, the head does not push it down (T26.9). */
  initialTop?: number
  confirm: (question: ConfirmQuestion) => Promise<boolean>
  /** Open changes for the foil list. */
  onDrafts?: (items: FoilItem[]) => void
  onControls?: (controls: SourceControls | null) => void
  /** A textbox was laid over a paragraph: show it in the document. */
  onTextbox?: (id: string) => void
  /** This page cannot be changed: continue with the text tool on it. */
  onTextTool?: (pageIndex: number) => void
  /** Text ändern has ended to show the edit that locks a paragraph: select it in the document. */
  onShowEdit?: (id: string) => void
  /** Opened by its key (E): the focus goes to the first paragraph of the page, not through the bar first. */
  focusFirst?: boolean
}) {
  const wording = useHelpWording()
  const [focusPending, setFocusPending] = useState(focusFirst)
  const focused = useCallback(() => setFocusPending(false), [])
  const version = useSyncExternalStore(store.subscribe, store.getVersion)
  const [docs] = useState(() => pdfDocuments()), [stages] = useState(() => stageCache())
  const [previewError, setPreviewError] = useState<{ pageId: string; text: string } | null>(null)
  const [moreOpen, setMoreOpen] = useState(false)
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
  const [notice, setNotice] = useState<HeadNotice>(NO_NOTICE)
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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const areas = useMemo(() => editAreas(store.state, pageId), [store, pageId, version])
  /** The paragraph or fragment whose lock is explained beside it (after a click on it). */
  const [lockShown, setLockShown] = useState<string | null>(null)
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
  // Phones show the instruction in the head until the first paragraph is opened (T28.2); later it is under „Mehr dazu“.
  const [guided, setGuided] = useState(false)
  if (active && !guided) setGuided(true)
  // Paragraphs and fragments an edit lies on: they show why and do not open.
  const placesOf = useMemo(() => new Map((current ? paragraphBoxes(current) : []).map(item => [item.id, item])), [current])
  const locks = useMemo(() => {
    const out = new Map<string, ParagraphLock>()
    for (const item of placesOf.values()) { const lock = paragraphLock(areas, item.box, item.fragment ? 'Diese Textstelle' : 'Diesen Absatz'); if (lock) out.set(item.id, lock) }
    return out
  }, [placesOf, areas])
  const lockTags = useMemo(() => new Map([...locks].map(([id, lock]) => [id, lock.tag])), [locks])
  const limitsOf = useCallback((m: EditModel) => limitsWithEdits(modelLimits(m, current?.rects ?? []), reach(m), areas), [current, areas])
  const views = useMemo(() => {
    const out = new Map<string, InlineView | null>()
    for (const m of new Set([...draftModels, ...(model ? [model] : [])])) out.set(m.id, inlineLayout(live(m), textOf(m), limitsOf(m)))
    return out
  }, [draftModels, model, live, textOf, limitsOf])
  const baseView = model ? views.get(model.id) ?? null : null
  const missing = useMemo(() => missingOf(baseView), [baseView]), missingKey = missing.join('')
  const phase = model && missing.length ? searchPhase(search, model.id, missing) : null
  /** The fit line, also while a missing character is being looked for. */
  const fitFor = (m: EditModel, waysShown = false) => {
    const v = views.get(m.id), lacking = missingOf(v), at = lacking.length ? searchPhase(search, m.id, lacking) : null
    return at === 'searching' || at === 'unsearched' ? { tone: 'neutral', text: `Suche ${quoteChars(lacking)} in derselben Schrift anderswo im Dokument …` } : fitMessage(v?.status, at === 'absent', waysShown)
  }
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
      const planAt = (shift: number, obstacles = areas) => { const input = pushInputs(model, all, current.rects, shift, obstacles); return input ? pushPlan(input) : null }
      const shift = pushShift(lines, model.leading, s => {
        const plan = planAt(s)
        return !!plan?.ok && inlineLayout(block, activeText, pushedLimits(model, all, current.rects, plan.moved, s, areas))?.status.kind === 'ok'
      })
      const plan = planAt(shift ?? lines * model.leading)
      if (shift !== null && plan?.ok) {
        const free = Math.floor(plan.room / model.leading)
        push = { available: true, text: `Unten auf der Seite ${free === 1 ? 'ist 1 Zeile' : `sind ${free} Zeilen`} frei. Die folgenden Absätze rutschen gemeinsam nach unten, nur auf dieser Seite.`, shift, moved: plan.moved }
      } else if (plan && !plan.ok && planAt(lines * model.leading, [])?.ok) {
        const blockers = pushBlockers(areas, only => !planAt(lines * model.leading, [...only])?.ok), named = editsNamed(blockers)
        push = { available: false, text: blockers.length
          ? `Auf oder unter den folgenden Absätzen ${named.many ? 'liegen' : 'liegt'} ${named.text}. Darunter rückt nichts.`
          : 'Auf oder unter den folgenden Absätzen liegen Ergänzungen. Darunter rückt nichts.' }
      } else push = { available: false, text: plan && !plan.ok ? plan.reason : 'Auch mit nachgerückten Absätzen passt der Text nicht.' }
    }
    return { title: overflowTitle(status), tighten, percent, push }
  }, [model, current, baseView, settledText, activeText, live, limitsOf, areas])
  // Nowhere in the typeface: a plain stand-in the font has, as a one-click suggestion.
  const substitute = useMemo(() => {
    if (!model || !baseView || phase !== 'absent' || settledText !== activeText) return null
    const block = live(model), limits = limitsOf(model)
    return { chars: missing, suggestion: substituteSuggestion(activeText, missing, t => missingOf(inlineLayout(block, t, limits))) }
  }, [model, baseView, phase, settledText, activeText, live, limitsOf, missing])
  const previewing = way.kind !== 'closed' && !!active && way.key === active.key && way.text === activeText ? way : null
  /** The ways out (or the missing-character note) beside the paragraph lead; the head then only names the lines. */
  const besideShown = !!model && !previewing && (!!ways || !!substitute)
  const fit = model ? fitFor(model, besideShown) : undefined
  const view = useMemo(() => {
    if (!model || !previewing || !current) return baseView
    return previewing.kind === 'tighten'
      ? inlineLayout(tightenBlock(live(model), previewing.percent), activeText, limitsOf(model))
      : inlineLayout(live(model), activeText, pushedLimits(model, current.blocks, current.rects, previewing.moved, previewing.shift, areas))
  }, [model, previewing, current, baseView, live, activeText, limitsOf, areas])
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
      if (!result.runs.some(value => value.selection)) setAnalysisError('Auf dieser Seite gibt es keinen Text, der sich sicher ändern lässt. Gescannte Seiten sind nur ein Bild; bei anderen PDFs kann eine besondere Schrift oder ein besonderer Aufbau der Grund sein.')
      const idents = new Set(result.blocks.map(identOf))
      const lost = Object.keys(draftRef.current.drafts).filter(k => { const { pageId: p, ident } = splitKey(k); return p === pageId && !idents.has(ident) && !['queued', 'checking'].includes(checkOf(checksRef.current, k).kind) })
      if (lost.length) {
        const gone = new Set(lost)
        history.current = compactHistory(mapDraftKeys(history.current, k => (gone.has(k) ? null : k)), draftRef.current)
        setDrafts(mapDraftState(draftRef.current, k => (gone.has(k) ? null : k)))
        for (const k of lost) step({ type: 'discard', key: k })
        bump()
        setNotice(said(lost.length === 1 ? 'Eine offene Änderung passte nach der letzten Änderung nicht mehr zum Text und wurde verworfen.' : `${lost.length} offene Änderungen passten nach der letzten Änderung nicht mehr zum Text und wurden verworfen.`))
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
      // With edits on the page, the result says what the change touched: the guard compares it with every edit.
      const onPage = editAreas(store.state, p)
      const pushed = chosen.kind === 'push' ? (() => { const input = pushInputs(m, found.blocks, found.rects, chosen.shift, onPage); return input ? pushPlan(input) : null })() : null
      const touched = onPage.length ? touchedBy(m, await cachedInspection(result, entry.sourceIndex, controller.signal), pushed?.ok ? found.blocks.filter(b => pushed.moved.includes(b.id)) : [], chosen.kind === 'push' ? chosen.shift : 0) : undefined
      if (controller.signal.aborted || !isCurrent(checksRef.current, key, token, value)) return
      if (sourceOf(p) !== bytes) { step({ type: 'stale', key, run: token }); return }
      store.dispatch(sourceRevisions(store.state, [{ pageId: p, bytes: result, touched }]))
      const top = m.lines[0], newIdent = paragraphIdentity(value, top.left, top.baseline)
      const map = new Map<string, string | null>([[key, null]])
      if (chosen.kind === 'push') {
        const input = pushInputs(m, found.blocks, found.rects, chosen.shift, onPage), plan = input ? pushPlan(input) : null
        if (plan?.ok) for (const id of plan.moved) {
          const b = found.blocks.find(x => x.id === id)!, k = keyOf(p, identOf(b))
          if (k in draftRef.current.drafts || draftRef.current.active?.id === k) map.set(k, keyOf(p, paragraphIdentity(b.text, b.lines[0].left, b.lines[0].baseline - chosen.shift)))
        }
      }
      rekey(map, [key, keyOf(p, newIdent)])
      setPassed({ pageId: p, ident: newIdent })
      setNotice(said('Geprüft · passt. Die Änderung steht jetzt in der PDF und auf der Folie; Rückgängig nimmt sie zurück.'))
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
    step({ type: 'leave', key, text: value, problem: m && !fitOk(v) && !looking ? (v && (v.status.kind === 'overflow' || v.status.kind === 'limit') ? overflowShort(v.status) : message.text.replace(/^Passt nicht · /, '')) : undefined })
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
      let touched: Box[] | undefined
      if (editAreas(store.state, p).length) {
        const after = await cachedInspection(result, page.sourceIndex, controller.signal), was = runBox(run)
        const same = after.runs.find(r => Math.abs(r.x - run.x) < .01 && Math.abs(r.baseline - run.baseline) < .01)
        touched = [was, same ? runBox(same) : { ...was, right: Infinity }]
      }
      if (controller.signal.aborted || fragmentRun.current !== token || sourceOf(p) !== bytes) return
      store.dispatch(sourceRevisions(store.state, [{ pageId: p, bytes: result, touched }]))
      setNotice(said('Geprüft · passt. Die Änderung steht jetzt in der PDF und auf der Folie; Rückgängig nimmt sie zurück.'))
    } catch (problem) {
      if (!controller.signal.aborted && fragmentRun.current === token) setFragment({ kind: 'failed', reason: problem instanceof Error ? problem.message : 'Korrektur fehlgeschlagen.' })
    }
  }
  /** A locked paragraph or fragment: say why beside it, instead of opening it. */
  function showLock(id: string) {
    leaveActive()
    if (fragmentDirty) void checkFragment()
    setSelection(null); setPassed(null); setLockShown(id)
  }
  function select(value: DirectSelection) {
    if (stale) return
    if (locks.has(value.runId)) { showLock(value.runId); return }
    setLockShown(null)
    leaveActive()
    if (fragmentDirty) void checkFragment()
    setSelection(value); setText(value.text); setFragment({ kind: 'editing' }); setAnalysisError(''); setPassed(null); setNotice(before => noticeOnOpen(before, value.runId))
  }
  /** `unlocked`: the lock was just lifted (its edit moved aside), before this render knows. */
  function openBlock(id: string, from?: { x: number; y: number }, to?: { x: number; y: number }, unlocked = false) {
    const m = models.get(id)
    if (!m || !current) return
    if (locks.has(id) && !stale && !unlocked) { showLock(id); return }
    setLockShown(null)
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
    // The head's last message belonged to the paragraph before (T25.2).
    setSelection(null); setText(''); setAnalysisError(''); setPassed(null); setNotice(before => noticeOnOpen(before, id)); setWay({ kind: 'closed' })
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
    setDrafts({ ...draftRef.current, active: { id: key, range: { start: end, end } } }); setPageId(p); setPassed(null); setNotice(NO_NOTICE)
  }
  // Undoing a move puts the edit back on the open paragraph: it closes (a typed change stays open) and says why.
  const showLockRef = useRef(showLock)
  useLayoutEffect(() => { showLockRef.current = showLock })
  const lockedOpen = !!model && !stale && locks.has(model.id) ? model.id : null
  useEffect(() => { if (lockedOpen) showLockRef.current(lockedOpen) }, [lockedOpen])
  const openBlockRef = useRef(openBlock)
  useLayoutEffect(() => { openBlockRef.current = openBlock })
  useEffect(() => {
    const wanted = pendingOpen.current
    if (!current || stale || !wanted) return
    pendingOpen.current = null
    const m = wanted.pageId === pageId ? byIdent.get(wanted.ident) : undefined
    if (m) openBlockRef.current(m.id, wanted.from, wanted.to)
  }, [current, stale, byIdent, pageId])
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
  /** The page rail (through SourceControls) and the phone head's page switch. */
  function showPage(index: number) { const target = store.state.pages?.[index]; if (target) pickPage(target.id) }
  function pickPage(id: string) {
    if (id === pageId) return
    setLockShown(null)
    leaveActive()
    if (fragmentDirty) void checkFragment()
    pageTurned.current = true
    setPageId(id)
  }
  /** „Text ändern beenden“: what fits is checked first; open changes are only dropped after asking. */
  async function finish(): Promise<boolean> {
    if (closing) return false
    leaveActive()
    if (fragmentDirty && fragment.kind === 'editing') await checkFragment()
    setClosing(true)
    if (Object.values(checksRef.current.items).some(c => c.kind === 'queued' || c.kind === 'checking')) await new Promise<void>(done => settled.current.push(done))
    const open = Object.keys(draftRef.current.drafts).length
    if (open && !await confirm({
      title: open === 1 ? 'Offene Änderung verwerfen?' : `${open} offene Änderungen verwerfen?`,
      message: open === 1 ? 'Ein geänderter Absatz passt so nicht in die PDF und ist noch nicht übernommen. Beim Beenden geht diese Änderung verloren.' : `${open} geänderte Absätze passen so nicht in die PDF und sind noch nicht übernommen. Beim Beenden gehen diese Änderungen verloren.`,
      confirmLabel: 'Verwerfen und beenden', danger: true,
    })) { setClosing(false); return false }
    onClose(scroller.current?.querySelector(':scope > .source-page-stage')?.getBoundingClientRect().top)
    return true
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
  /** Back to the locked paragraph the card was about. */
  const closeLock = () => {
    const id = lockShown
    setLockShown(null)
    if (id) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"] [role="button"], [data-source-id="${CSS.escape(id)}"][role="button"]`)?.focus({ preventScroll: true }))
  }
  /** „Kommentar #2 neben den Absatz schieben“: one undoable command; the freed paragraph opens at once. */
  function moveAside(id: string) {
    const lock = locks.get(id), place = placesOf.get(id)
    if (!lock || !place || !current) return
    const obstacles = [...current.rects, ...[...placesOf.values()].filter(item => item.id !== id).map(item => item.box)]
    const command = freeByMoving(store.state, pageId, lock.blockers, place.box, obstacles)
    if (!command) return
    store.dispatch(command)
    const named = editsNamed(lock.blockers)
    setLockShown(null)
    if (!paragraphLock(editAreas(store.state, pageId), place.box)) {
      if (!place.fragment) openBlock(id, undefined, undefined, true)
      else requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-source-id="${CSS.escape(id)}"][role="button"]`)?.focus({ preventScroll: true }))
    }
    // After opening the freed paragraph, which clears the message of the one before.
    setNotice(said(`${named.text} ${named.many ? 'liegen' : 'liegt'} jetzt neben ${place.fragment ? 'der Textstelle' : 'dem Absatz'}. ${wordHelp(SOURCE_UNDO, wording)}`, id))
  }
  /** „Kommentar #2 zeigen“: like „Text ändern beenden“ first (checks, asks before dropping open changes), then the edit in the document. */
  const showEdit = (id: string) => { void finish().then(closed => { if (closed) onShowEdit?.(id) }) }
  /** Continue with a textbox: like „Text ändern beenden“ first (checks, asks), then the text tool on this page. */
  const textboxInstead = () => { if (page) { const index = pageNumberOf(page.id) - 1; void finish().then(closed => { if (closed) onTextTool?.(index) }) } }
  const backToText = () => { setWay({ kind: 'closed' }); requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.source-inline-input')?.focus({ preventScroll: true })) }
  /** Esc as in the editor: the first leaves the paragraph (it is checked), the next one ends Text ändern. */
  function escape() {
    if (lockShown) closeLock()
    else if (previewing) backToText()
    else if (draftRef.current.active) leaveActive()
    else void finish()
  }
  // The editor frame (page rail, foil, bar, keys) reaches the panel through these, always with the latest state.
  const latest = useRef({ finish, showPage, openDraft, discardBlock, escape })
  useLayoutEffect(() => { latest.current = { finish, showPage, openDraft, discardBlock, escape } })
  useEffect(() => {
    onControls?.({
      finish: () => latest.current.finish(),
      showPage: index => latest.current.showPage(index),
      openDraft: key => latest.current.openDraft(key),
      discard: key => latest.current.discardBlock(key),
    })
    return () => onControls?.(null)
  }, [onControls])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.repeat) return
      const target = event.target instanceof HTMLElement ? event.target : null
      // Fields, menus and dialogs keep their own Escape (the paragraph's own input leaves the paragraph itself).
      if (document.querySelector('dialog[open]') || target?.closest('dialog, [role="menu"], input, textarea, select, [contenteditable="true"]')) return
      event.preventDefault()
      latest.current.escape()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Phones: an opened paragraph is zoomed to its width (its text at most at reading size) and keeps its place on screen;
  // closing it gives the zoom back. Sideways the view follows the caret while typing and returns to where it stood.
  const scroller = useRef<HTMLDivElement | null>(null)
  // The head changes height (a fragment's field, „Mehr dazu“): the page stays where it is read, as under the editor's bars.
  const steady = useSteadyContent()
  const scrollerRef = useCallback((element: HTMLDivElement | null) => { scroller.current = element; return steady(element) }, [steady])
  /** Where the page opens: where the document showed it, until it is shown once. */
  const entryTop = useRef(initialTop)
  /** Another page was chosen: it is shown from its start, like a page chosen in the document. */
  const pageTurned = useRef(false)
  // The free width beside the page: there the states stand instead of on the text (T25.3), on the left where the page moved right (T26.13b).
  const [gutter, setGutter] = useState({ left: 0, right: 0 })
  const stageShown = !!source && !!page
  useLayoutEffect(() => {
    const view = scroller.current
    if (!view || !stageShown) return
    const measure = () => {
      const stage = view.querySelector<HTMLElement>(':scope > .source-page-stage')
      const next = stage ? { left: stage.offsetLeft, right: view.clientWidth - stage.offsetLeft - stage.offsetWidth } : { left: 0, right: 0 }
      setGutter(last => last.left === next.left && last.right === next.right ? last : next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(view)
    const stage = view.querySelector<HTMLElement>(':scope > .source-page-stage')
    if (stage) observer.observe(stage)
    return () => observer.disconnect()
  }, [stageShown, pageId, zoom])
  const zoomed = useRef<ParagraphZoom>(NOT_ZOOMED), side = useRef<SideScroll>(SIDE_FREE), zoomNow = useRef(zoom), zoomTo = useRef(onZoom)
  useLayoutEffect(() => { zoomNow.current = zoom; zoomTo.current = onZoom })
  const lastStage = useRef<{ stage: Stage; element: HTMLElement } | null>(null)
  /** The paragraph held in place while the page renders at the new zoom: its box and its distance from the top of the view;
   * `left`: the horizontal scroll to go back to (closing), else the paragraph goes to the left edge. */
  const holdPlace = useRef<{ box: Box; top: number; zoom: number; left: number | null; from: Spot | null } | null>(null)
  const zoomedBox = useRef<Box | null>(null)
  /** Holds the paragraph `box` where it stands while the page renders at `zoom`. */
  const holdParagraph = (view: HTMLElement, box: Box, zoom: number, left: number | null) => {
    const on = lastStage.current, was = on && on.element.getBoundingClientRect(), place = on && stageBox(on.stage, box)
    const from = was && place ? { left: was.left + place.left, top: was.top + place.top, width: place.width } : null
    holdPlace.current = { box, zoom, left, from, top: was && place ? was.top + place.top - view.getBoundingClientRect().top : 8 }
  }
  const openKey = active && model ? active.key : null
  useEffect(() => {
    const box = model ? unionBox(model.slots)! : null, view = scroller.current
    let next: { state: ParagraphZoom; zoom: number }
    // Wider than a phone the zoom stays as it is on opening; a zoom held from the phone (turned meanwhile) is given back on closing.
    if (box && !isPhone()) next = { state: zoomed.current, zoom: zoomNow.current }
    else if (box && view) next = openParagraph(zoomed.current, zoomNow.current, paragraphZoomFor(roomIn(view), box.right - box.left, model!.size))
    else next = closeParagraph(zoomed.current, zoomNow.current)
    let back: number | null = null
    if (box && view) side.current = holdSide(side.current, view.scrollLeft)
    else if (!box) ({ state: side.current, left: back } = releaseSide(side.current))
    const held = box ?? zoomedBox.current
    zoomed.current = next.state; zoomedBox.current = box
    if (next.zoom === zoomNow.current || !held || !view) { if (back !== null && view) view.scrollLeft = back; return }
    holdParagraph(view, held, next.zoom, back)
    zoomTo.current?.(next.zoom)
    // Only opening and closing a paragraph moves the zoom, not typing in it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey])
  useEffect(() => () => { const back = closeParagraph(zoomed.current, zoomNow.current); if (back.zoom !== zoomNow.current) zoomTo.current?.(back.zoom) }, [])
  useLayoutEffect(() => {
    if (!refit) return
    refit.current = pageFit => {
      const view = scroller.current, box = zoomedBox.current, state = zoomed.current
      if (state.kind !== 'zoomed' || !view || !box || !model) return false
      const next = refitParagraph(state, zoomNow.current, pageFit(state.before), paragraphZoomFor(roomIn(view), box.right - box.left, model.size))
      if (!next) return false
      zoomed.current = next.state
      if (next.zoom !== zoomNow.current) { holdParagraph(view, box, next.zoom, null); zoomTo.current?.(next.zoom) }
      return true
    }
    return () => { refit.current = null }
  })
  const onShown = useCallback((stage: Stage, element: HTMLElement) => {
    lastStage.current = { stage, element }
    const hold = holdPlace.current, view = scroller.current, entry = entryTop.current
    entryTop.current = undefined
    if (pageTurned.current && view) {
      pageTurned.current = false
      setSteadyLead(view, 0)
      setSteadyTail(view, 0)
      scrollSteadily(view, 0)
    }
    if (entry !== undefined && view) {
      const place = placePageTop(entry, element.getBoundingClientRect().top, { top: view.scrollTop, max: contentMax(view), lead: leadOf(view) })
      setSteadyLead(view, place.lead)
      setSteadyTail(view, place.tail)
      scrollSteadily(view, place.top)
      settleSteadyLead(view)
    }
    if (!hold || !view || Math.abs(stage.width / stage.size.width - hold.zoom) > .001) return
    holdPlace.current = null
    const place = stageBox(stage, hold.box), frame = view.getBoundingClientRect(), at = element.getBoundingClientRect()
    const top = Math.max(8, Math.min(hold.top, view.clientHeight - place.height - 8))
    if (hold.left !== null) view.scrollLeft = hold.left
    else view.scrollLeft += at.left + place.left - 6 * hold.zoom - frame.left - parseFloat(getComputedStyle(view).paddingLeft)
    view.scrollTop += at.top + place.top - frame.top - top
    if (hold.from) rideZoom(element, hold.from, place)
  }, [])

  // Open changes for the list and the foil, in document order.
  const statusOf = (key: string): { kind: 'checking' } | { kind: 'open'; reason: string } | { kind: 'draft'; fit: string } => {
    const c = checkOf(checks, key)
    if (c.kind === 'queued' || c.kind === 'checking') return { kind: 'checking' }
    if (c.kind === 'open') return { kind: 'open', reason: c.reason }
    const { pageId: p, ident } = splitKey(key), m = p === pageId ? byIdent.get(ident) : undefined
    return { kind: 'draft', fit: m ? fitFor(m).text : fits[key] ?? 'Noch nicht geprüft.' }
  }
  const listed = [...allKeys].sort((a, b) => pageNumberOf(splitKey(a).pageId) - pageNumberOf(splitKey(b).pageId) || identityParts(splitKey(b).ident).baseline - identityParts(splitKey(a).ident).baseline)
  const foilDrafts = JSON.stringify(listed.map(k => {
    const status = statusOf(k), { pageId: p, ident } = splitKey(k), parts = identityParts(ident)
    const shown = status.kind === 'checking' ? 'checking' : status.kind === 'draft' && k === draft.active?.id ? 'editing' : 'open'
    return draftFoilItem({ key: k, pageIndex: pageNumberOf(p) - 1, at: { x: parts.left, y: parts.baseline }, text: draft.drafts[k], status: { kind: shown } })
  }))
  useEffect(() => { onDrafts?.(JSON.parse(foilDrafts) as FoilItem[]) }, [onDrafts, foilDrafts])
  useEffect(() => () => onDrafts?.([]), [onDrafts])
  const busyChecking = Object.values(checks.items).some(c => c.kind === 'checking' || c.kind === 'queued') || fragment.kind === 'checking'
  const neighbours = useMemo(() => {
    const at = pages.findIndex(value => value.id === pageId)
    return [pages[at + 1], pages[at - 1]].filter(Boolean).map(p => ({ bytes: sourceOf(p.id)!, pageNumber: p.sourceIndex + 1 })).filter(p => p.bytes)
  }, [pages, pageId, sourceOf])
  const onPreviewError = useCallback((text: string) => setPreviewError({ pageId: pageRef.current, text }), [])
  const passive = draftModels.filter(m => m.id !== model?.id)
  const textBoxes = useMemo(() => (current?.runs ?? []).map(runBox), [current])
  const flagged = passed?.pageId === pageId && !model ? byIdent.get(passed.ident) : undefined

  const shownLock = lockShown && locks.has(lockShown) && placesOf.has(lockShown) ? (() => {
    const lock = locks.get(lockShown)!, place = placesOf.get(lockShown)!, id = lockShown
    const first = lock.blockers[0], beside = place.fragment ? 'neben die Textstelle schieben' : 'neben den Absatz schieben'
    const movable = !!current && lock.blockers.every(area => area.kind === 'comment')
      && !!freeByMoving(store.state, pageId, lock.blockers, place.box, [...current.rects, ...[...placesOf.values()].filter(item => item.id !== id).map(item => item.box)])
    const numbers = lock.blockers.map(area => area.name.short.replace('Kommentar ', ''))
    return {
      id, lock, box: place.box, first: first?.id,
      move: movable ? (lock.blockers.length === 1 ? `${first.name.short} ${beside}` : `Kommentare ${numbers.slice(0, -1).join(', ')} und ${numbers.at(-1)} ${beside}`) : null,
      show: first ? `${first.name.short} zeigen` : null,
    }
  })() : null
  /** Page-space box → position on the stage, and where a note beside it fits. */
  function placeBeside(stage: Stage, box: Box, width: number): CSSProperties {
    const t = stage.size.sourceTransform, k = stage.width / stage.size.width
    const right = (box.right + t[4]) * k, left = (box.left + t[4]) * k, top = (t[5] - box.top) * k, bottom = (t[5] - box.bottom) * k
    if (stage.width - right >= width + 20) return { left: right + 12, top }
    return { left: Math.max(4, Math.min(left, stage.width - width - 4)), top: bottom + 8 }
  }
  /** States at paragraphs (T25.3): in the column right of the page when there is one, else on free paper near the paragraph,
   * else only a mark at the page edge beside it – never on a glyph. The open paragraph's room comes first. */
  function stateChips(stage: Stage, margin: StateColumn): ReactNode {
    const screen = (box: Box): Rect => { const r = stageBox(stage, box); return { left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height } }
    const wide = (text: string, extra = 0) => text.length * 6.6 + 24 + extra
    const firstLine = (m: EditModel, v: InlineView | null): Box => ({ ...m.slots[0], right: Math.max(m.slots[0].right, v?.lines[0]?.extent ?? 0) })
    const chips: (Chip & { text: string; tone?: string; room?: number; checked?: boolean })[] = []
    if (active && model && view && !previewing && fitOk(baseView)) {
      const room = roomText(model, view)
      chips.push({ id: 'room', text: room.text, room: room.lines, block: screen(paragraphBox(model, view)), line: screen(firstLine(model, view)), width: wide(room.text, 24), height: CHIP_HEIGHT, mark: false })
    }
    for (const m of passive) {
      const key = keyOf(pageId, identOf(m)), label = draftLabel(key), v = views.get(m.id) ?? null
      chips.push({ id: `draft-${key}`, text: label.text, tone: label.tone, block: screen(paragraphBox(m, v)), line: screen(firstLine(m, v)), width: wide(label.text), height: CHIP_HEIGHT })
    }
    if (flagged) chips.push({ id: 'checked', text: 'Geprüft · passt', checked: true, block: screen(unionBox(flagged.slots)!), line: screen(flagged.slots[0]), width: wide('Geprüft · passt', 20), height: CHIP_HEIGHT })
    // A lock explains itself in the column; without one, its label shows on hover/focus where the paper has room.
    if (margin.kind === 'column') for (const [id, tag] of lockTags) {
      const place = placesOf.get(id)
      if (place) chips.push({ id: `lock-${id}`, text: `Gesperrt · ${tag}`, tone: 'lock', block: screen(place.box), line: screen(place.box), width: wide(`Gesperrt · ${tag}`), height: CHIP_HEIGHT })
    }
    if (!chips.length) return null
    // In the column a long state takes a second line instead of being cut off.
    if (margin.kind === 'column') for (const chip of chips) if (chip.width > margin.width) chip.height = CHIP_HEIGHT_TWO
    const places = placeChips(chips, (current?.rects ?? []).map(screen), { width: stage.width, height: stage.height }, margin)
    const right = margin.kind === 'column' && margin.side === 'right'
    const edge = right ? stage.width + 4 : -4
    const marks: ReactNode[] = []
    const flags = chips.map(chip => {
      const place = places.get(chip.id)!
      const flag = (style: CSSProperties) => <ParagraphFlag key={chip.id} style={style} place={place.kind} lines={place.kind === 'margin' && chip.height === CHIP_HEIGHT_TWO ? 2 : undefined} tone={chip.tone} room={chip.room} checked={chip.checked}>{chip.text}</ParagraphFlag>
      if (place.kind === 'margin' && margin.kind === 'column') {
        const middle = place.top + Math.min(chip.height, CHIP_HEIGHT) / 2, near = Math.max(chip.block.top + 2, Math.min(chip.block.bottom - 2, middle))
        marks.push(<g key={chip.id} data-tone={chip.tone ?? (chip.checked ? 'checked' : chip.room !== undefined ? 'room' : undefined)}>
          <line className="source-mark-bar" x1={edge} x2={edge} y1={chip.block.top} y2={chip.block.bottom} />
          <path className="source-mark-lead" d={`M${edge} ${near}L${right ? margin.left - 2 : margin.left + margin.width + 2} ${middle}`} />
        </g>)
        return flag({ ...(right ? { left: margin.left } : { right: stage.width - margin.left - margin.width }), top: place.top, maxWidth: margin.width })
      }
      if (place.kind === 'paper') return flag({ left: place.box.left, top: place.box.top, maxWidth: place.box.right - place.box.left })
      if (place.kind === 'mark') marks.push(<g key={chip.id} data-tone={chip.tone}><line className="source-mark-bar" x1={(place.box.left + place.box.right) / 2} x2={(place.box.left + place.box.right) / 2} y1={place.box.top} y2={place.box.bottom} /></g>)
      return flag({})
    })
    return <>
      {marks.length > 0 && <svg className="source-marks" aria-hidden="true" width={right ? margin.left : stage.width} height={stage.height}>{marks}</svg>}
      {flags}
    </>
  }
  function paragraphBox(m: EditModel, v: InlineView | null): Box {
    const slots = unionBox(m.slots)!
    const last = v?.lines.at(-1)
    return last ? union(slots, { left: slots.left, right: Math.max(slots.right, ...v!.lines.map(l => l.extent)), bottom: last.baseline - 0.3 * m.size, top: slots.top }) : slots
  }
  const roomText = (m: EditModel, v: InlineView) => {
    const lastLine = v.lines.at(-1)!, left = Math.min(...m.lines.map(l => l.left)), single = m.lines.length === 1
    const visible = v.glyphs.filter(g => g.width > 0)
    const r = roomLeft({ room: limitsOf(m).room, before: m.lines.length, after: v.lines.length, single, width: m.right - left, lastFree: (single ? m.limit : m.right) - lastLine.extent, charWidth: visible.reduce((s, g) => s + g.width, 0) / Math.max(1, visible.length) })
    return { lines: r.lines, text: roomMessage(r) }
  }
  const moving = previewing?.kind === 'push' && current ? unionBox(current.blocks.filter(b => previewing.moved.includes(b.id)).flatMap(b => b.space.own.map(i => current.rects[i]))) : undefined
  const movedNote = (moved: readonly string[], shift: number) => {
    const first = current?.blocks.find(b => b.id === moved[0])?.text ?? ''
    const lines = model ? Math.round(shift / model.leading) : 1
    return `${moved.length === 1 ? `„${first.slice(0, 24)}${first.length > 24 ? '…' : ''}“ rückt` : `„${first.slice(0, 24)}${first.length > 24 ? '…' : ''}“ und ${moved.length - 1} weitere Absätze rücken`} ${lines === 1 ? 'eine Zeile' : `${lines} Zeilen`} nach unten. Andere Seiten bleiben, wie sie sind.`
  }

  // In the head, not above the page: when the paragraphs are there, the page does not move up.
  const waiting = !current && !refusal && !!page
  const statusText = closing ? 'Änderungen werden geprüft …' : busyChecking ? 'Text wird in einer Kopie der PDF geprüft …' : waiting ? 'Absätze werden erkannt …' : noticeText(notice)
  /** The label at a changed paragraph that is not being edited: its state in a few words. */
  const draftLabel = (key: string) => {
    const s = statusOf(key)
    return s.kind === 'checking' ? { tone: 'neutral', text: 'Geändert · wird geprüft …' }
      : s.kind === 'open' ? { tone: 'bad', text: `Offen · ${s.reason}` }
      : { tone: 'neutral', text: 'Geändert · noch nicht geprüft' }
  }

  const pageIndex = pageNumberOf(pageId) - 1
  const turn = (to: number) => { if (to >= 0 && to < pages.length) showPage(to) }
  return <section className="source-correction" aria-labelledby="source-title">
    <header className="source-head" data-more={moreOpen || undefined} data-waiting={waiting || undefined} data-guide={!guided && !waiting && !refusal || undefined} data-fit={fit && fit.tone === 'bad' && !besideShown ? 'bad' : undefined}>
      <div className="source-intro">
        <h2 id="source-title">Text ändern</h2>
        <p className="source-lead">{wordHelp(SOURCE_LEAD, wording)}</p>
      </div>
      {/* Phones have no page rail: the same page switch sits in the head. */}
      {pages.length > 1 && <nav className="source-page-switch" aria-label="Seite wechseln">
        <button type="button" aria-label="Vorherige Seite" aria-disabled={pageIndex <= 0 || undefined} onClick={() => turn(pageIndex - 1)}><Icon name="chevron-left" size={20} /></button>
        <span className="source-page-count" aria-live="polite"><span aria-hidden="true">{pageIndex + 1}/{pages.length}</span><span className="visually-hidden">Seite {pageIndex + 1} von {pages.length}</span></span>
        <button type="button" aria-label="Nächste Seite" aria-disabled={pageIndex >= pages.length - 1 || undefined} onClick={() => turn(pageIndex + 1)}><Icon name="chevron-right" size={20} /></button>
      </nav>}
      <button type="button" className="source-more-toggle" aria-expanded={moreOpen} aria-controls="source-more" onClick={() => setMoreOpen(open => !open)}>Mehr dazu<Icon name="chevron-down" size={16} /></button>
      {/* One row for the state of the open paragraph, so opening one does not move the page. */}
      <div className="source-now">
        {active && model && <p id="source-fit" className={`source-fit source-fit-${fit!.tone}`} role="status" title={fit!.text}>{fit!.text}</p>}
        {active && model && <p className="source-font">{model.lines.length} {model.lines.length === 1 ? 'Zeile' : 'Zeilen'} · {model.size.toFixed(1).replace('.0', '')} pt{model.justified ? ' · Blocksatz' : ''}</p>}
        <p role="status" className="source-status" title={statusText || undefined}>{statusText}</p>
      </div>
      {moreOpen && <ul id="source-more" className="source-more">
        <li>{wordHelp(SOURCE_KINDS_LINE, wording)}</li>
        <li>Beim Verlassen eines Absatzes prüft die App, ob er in die PDF passt. Passt ein Text nicht, bieten sich Auswege an: etwas enger setzen, die Absätze darunter nachrücken oder ein Textfeld darüberlegen. Was nicht passt, bleibt offen und kommt nicht in den Export.</li>
        <li>Kürzerer Text lässt unter dem Absatz Platz frei. Die Platzanzeige schätzt mit den Schriften der PDF; verbindlich ist die Prüfung in einer Kopie der PDF.</li>
        <li>{wordHelp(SOURCE_KEYS_LINE, wording)}</li>
        <li className="source-more-help"><HelpLink topic="text-aendern" /></li>
      </ul>}
      <div className="source-actions">
        {allKeys.length > 1 && <button type="button" className="source-discard" onClick={discardAll}>Alle Änderungen verwerfen</button>}
        <button type="button" className="source-finish" onClick={() => void finish()} disabled={closing} aria-keyshortcuts="Escape" aria-label="Text ändern beenden"><span className="source-finish-long" aria-hidden="true">Text ändern beenden</span><span className="source-finish-short" aria-hidden="true">Beenden</span></button>
      </div>
      {!active && selection && <div className="source-fragment-edit">
        <label htmlFor="source-replacement">Ersatztext <small>{run ? `${run.fontName} · ${run.fontSize} pt · nur diese Textstelle, ohne Zeilenumbruch` : ''}</small></label>
        <textarea ref={textarea} id="source-replacement" maxLength={4096} value={text} disabled={!run || fragment.kind === 'checking'}
          onChange={event => { fragmentRequest.current?.abort(); fragmentRun.current++; setFragment({ kind: 'editing' }); setText(event.target.value) }}
          onBlur={() => void checkFragment()}
          onKeyDown={event => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void checkFragment() }
            // Esc leaves the field like a paragraph: the text is checked on leaving.
            if (event.key === 'Escape') { event.preventDefault(); event.currentTarget.blur() }
          }} />
        <p className="source-hint">{wordHelp(SOURCE_FIELD_HINT, wording)}</p>
      </div>}
    </header>
    <div ref={scrollerRef} className="source-scroller">
      {(fragment.kind === 'failed' || analysisError || (previewError?.pageId === pageId)) && <div className="source-alerts">
        {fragment.kind === 'failed' && <p role="alert" className="source-alert">{fragment.reason}</p>}
        {analysisError && <p role="alert" className="source-alert">{analysisError}</p>}
        {previewError?.pageId === pageId && <p role="alert" className="source-alert">{previewError.text}</p>}
      </div>}
      {refusal && page && <RefuseCard text={refusal.text} why={refusal.why} onTextbox={textboxInstead} />}
      {source && page && <PdfPreview docs={docs} stages={stages} view={pageId} prefetch={neighbours} bytes={source} pageNumber={page.sourceIndex + 1} scale={zoom} onError={onPreviewError} onShown={onShown} label="PDF-Seite mit bearbeitbaren Absätzen">
        {stage => { const margin = stateColumn(stage.width, gutter.right, gutter.left, CHIP_COLUMN_MAX); return current && !refusal && <>
          {areas.length > 0 && <div className="source-edit-ghosts" aria-hidden="true">{areas.map(area => <span key={area.id} className="source-edit-ghost" data-kind={area.kind} style={stageBox(stage, area.box)} />)}</div>}
          <SourceTextSelection runs={current.runs} size={stage.size} fragments={stage.fragments} selection={selection} onSelect={select} onReject={setAnalysisError} blocks={blockIds} fresh={!stale} editing={model?.id} drafted={new Set(passive.map(m => m.id))} locked={lockTags} tagless={flagged ? new Set([flagged.id]) : undefined} lockTagsInMargin={margin.kind === 'column'} column={margin.kind === 'column' ? margin : undefined} onBlock={openBlock} focusFirst={focusPending} onFocused={focused} />
          {shownLock && <RefuseCard text={shownLock.lock.text} why={shownLock.lock.why} style={placeBeside(stage, shownLock.box, 400)} onTextbox={textboxInstead} onClose={closeLock}
            move={shownLock.move ? { label: shownLock.move, onClick: () => moveAside(shownLock.id) } : undefined}
            show={shownLock.show && shownLock.first ? { label: shownLock.show, onClick: () => showEdit(shownLock.first!) } : undefined} />}
          {passive.map(m => { const k = keyOf(pageId, identOf(m)), label = draftLabel(k); return <InlineSourceEditor key={k} model={m} view={views.get(m.id) ?? null} text={textOf(m)} range={{ start: 0, end: 0 }} size={stage.size} canvas={stage.canvas} passive beneath={textBoxes}
            note={label.text}
            onChange={() => undefined} onRange={() => undefined} onSubmit={() => undefined} onCancel={() => undefined} onActivate={at => openBlock(m.id, at)} /> })}
          {moving && previewing?.kind === 'push' && <PushPreview canvas={stage.canvas} size={stage.size} area={moving} shift={previewing.shift} fill={pageBackground(stage.canvas, [moving], stage.size)} note={movedNote(previewing.moved, previewing.shift)} />}
          {active && model && <InlineSourceEditor key={active.key} model={model} view={view} text={activeText} range={active.range} size={stage.size} canvas={stage.canvas} beneath={textBoxes}
            onChange={(value, range) => edit(model, value, range)}
            onRange={range => setDrafts({ ...draftRef.current, active: { id: active.key, range } })}
            onUndo={() => stepHistory(false)} onRedo={() => stepHistory(true)}
            onSubmit={leaveActive} onCancel={() => { if (previewing) backToText(); else leaveActive() }} />}
          {active && model && ways && !previewing && <WaysPopover style={placeBeside(stage, paragraphBox(model, view), 320)} title={ways.title} tighten={ways.tighten} push={ways.push}
            onTighten={() => { if (ways.percent) setWay({ kind: 'tighten', key: active.key, text: activeText, percent: ways.percent }) }}
            onPush={() => { if (ways.push?.available && ways.push.shift && ways.push.moved) setWay({ kind: 'push', key: active.key, text: activeText, shift: ways.push.shift, moved: ways.push.moved }) }}
            onTextbox={() => laidOver(stage)} onShorter={backToText} />}
          {active && model && substitute && !previewing && <SubstitutePopover style={placeBeside(stage, paragraphBox(model, view), 320)} chars={substitute.chars} suggestion={substitute.suggestion}
            onApply={() => { if (substitute.suggestion) takeSubstitute(model, substitute.suggestion.text) }} onBack={backToText} />}
          {stateChips(stage, margin)}
        </> }}
      </PdfPreview>}
    </div>
    {previewing?.kind === 'tighten' && <PreviewBar title={`Vorschau · Zeichenabstand ${previewing.percent} % enger`} scope="nur dieser Absatz" back="Verwerfen" confirm="Enger setzen übernehmen" onBack={backToText} onConfirm={confirmWay} />}
    {previewing?.kind === 'push' && page && <PreviewBar title="Vorschau · Nachrücken" scope={`nur Seite ${pageNumberOf(page.id)}`} back="Zurück" confirm="Nachrücken übernehmen" onBack={backToText} onConfirm={confirmWay} />}
  </section>
}
