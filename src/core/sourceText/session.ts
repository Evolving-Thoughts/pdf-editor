import type { EditorStore } from '../editorStore'
import type { DocumentSwitch } from '../documentSwitch'
import { draftFoilItem, type FoilItem } from '../foil'
import {
  compactHistory, emptyHistory, historyStep, mapDraftKeys, mapDraftState, recordEdit, recordStep, redoDraft, undoDraft, withDraft,
  type DraftHistory, type DraftRange, type DraftState,
} from './draftHistory'
import { checkOf, identityParts, isCurrent, nextQueued, NO_CHECKS, paragraphStep, type CheckEvent, type Checks, type Way } from './paragraphFlow'
import { blockIdentity, draftFit, identityAfter, pushInputs, touchedBy, wayEdit, type DraftFit } from './paragraphCheck'
import { pushPlan } from './pushDown'
import { editAreas, runBox } from './paragraphLocks'
import { selectedReplacement } from './directSelection'
import { sourceRevisions, sourceTextBlocker } from './revision'
import { sourceBounds } from './pageBounds'
import type { PageBounds } from './mixedPdf'
import type { PageRect } from '../rects'
import { MessageError, msg, type Msg, type Text } from '../../i18n'
import { refusalReason } from './refusal'
import type { SourceAnalysis, SourceEdit } from './client'
import type { SourceRun, SourceSelection } from './sourceTypes'
import type { DirectSelection } from './directSelection'
import type { EditFont } from './editModel'
import { glyphStep, NO_SEARCH, type GlyphEvent, type GlyphSearch } from './glyphSearch'
import type { EditModel } from './editModel'

/** Drafts of all pages share one history: key = page id + paragraph identity (original text and first-line origin),
 *  which survives changes of other paragraphs on the same page. */
const SEP = '\u0001'
export const keyOf = (pageId: string, ident: string) => pageId + SEP + ident
export const splitKey = (key: string) => { const i = key.indexOf(SEP); return { pageId: key.slice(0, i), ident: key.slice(i + 1) } }

const NONE: DraftState = { drafts: {}, active: null }

/** One changed paragraph's check, as one value. */
type ParagraphStatus =
  | { kind: 'unchanged' }
  | { kind: 'draft' }
  | { kind: 'queued' }
  | { kind: 'checking' }
  | { kind: 'passed' }
  | { kind: 'refused'; reason: Text }

/** A changed text fragment (text without a proved paragraph), checked in a copy of the page. */
export interface FragmentRequest { pageId: string; bytes: ArrayBuffer; sourceIndex: number; digest: string; run: SourceRun; selection: DirectSelection; text: string }
/** What „Text ändern“ asks outside itself (T33.4): reading a page, the page as an edit would make it, rendering that once as
 *  proof, and looking for glyphs. Finding the paragraph, the push plan, what was touched and the new identities are the session's. */
export interface SourceWorker {
  /** `bounds`: what the app adds to the page's own limits (`sourceBounds`: its visible part, applied redactions). */
  inspect(bytes: ArrayBuffer, sourceIndex: number, signal: AbortSignal, bounds?: PageBounds): Promise<SourceAnalysis>
  /** One edit (a fragment) or the paragraphs of one page together. */
  preview(bytes: ArrayBuffer, edit: SourceEdit | readonly SourceEdit[], signal: AbortSignal, bounds?: PageBounds): Promise<ArrayBuffer>
  /** The result page must render before it can be taken over. */
  render(bytes: ArrayBuffer, sourceIndex: number, signal: AbortSignal): Promise<void>
  glyphs(bytes: ArrayBuffer, selection: SourceSelection, chars: readonly string[], signal: AbortSignal, bounds?: PageBounds): Promise<ReadonlyMap<string, EditFont | null>>
}

/** The page as read for editing; the last one stays while the next is read, so an open paragraph keeps its editor. */
interface PageReading { pageId: string; bytes: ArrayBuffer; analysis: SourceAnalysis; problem: ReadingProblem | null }
export type ReadingProblem = { kind: 'noText' } | { kind: 'failed'; problem: unknown }
export const EMPTY_ANALYSIS: SourceAnalysis = { digest: '', runs: [], blocks: [], fonts: [], rects: [] }

/** The check of a changed fragment (T35.1): none running, or checked (one run at a time), or refused with its problem.
 *  A check belongs to its fragment (`id`, see `fragmentKey`): only a change of that fragment drops it. */
type FragmentCheck = { kind: 'editing' } | { kind: 'checking'; id: string; run: number } | { kind: 'failed'; id: string; problem: unknown }
/** A fragment's identity: the page and the run of text it was chosen in. */
export const fragmentKey = (pageId: string, runId: string) => keyOf(pageId, runId)

/** What the panel says in its head once: drafts dropped after a page changed, a fragment taken into the PDF. */
interface SessionNews { dropped: { count: number; at: number } | null; fragmentPassed: number }

export interface FinishQuestion { title: Msg; message: Msg; confirmLabel: Msg; danger: true }

/** What the open panel lends the session: the worker, the steps before finishing, closing the view, and where a draft
 *  or a page is shown. */
export interface SessionScreen {
  worker: SourceWorker
  /** Leaves the open paragraph and checks a changed text fragment, before the session finishes. */
  beforeFinish(): Promise<void>
  close(): void
  /** Asks before open drafts are dropped. */
  confirm(question: FinishQuestion): Promise<boolean>
  openDraft(key: string): void
  showPage(index: number): void
}

/** `finishing`: „Beenden“ (or leaving the document) runs, from its first step on: a second one does nothing (T35.1). */
type SessionPhase = { kind: 'closed' } | { kind: 'open' } | { kind: 'finishing' }

interface SessionState {
  phase: SessionPhase
  pageId: string
  drafts: DraftState
  checks: Checks
  /** The last paragraph taken into the PDF: „Geprüft · passt“ beside it. */
  passed: { pageId: string; ident: string } | null
  /** Counts undo and redo steps of the drafts: an open preview of a way out ends with each. */
  restored: number
  canUndo: boolean
  canRedo: boolean
  reading: PageReading | null
  fragment: FragmentCheck
  /** Missing characters looked for in other subsets of the same typeface; scope: the bytes of the page read. */
  glyphs: GlyphSearch
  news: SessionNews
}

interface SessionPorts {
  original(): ArrayBuffer | null
  now(): number
  /** Dokument wechseln (T34.1): the session answers whether its drafts may go with the document. */
  documents?: Pick<DocumentSwitch, 'guard' | 'onDocument' | 'onStay'>
  /** Drafts saved with the document (a reload, a tab the phone put away): handed over once, when the session opens on it. */
  restored?(): Readonly<Record<string, string>> | undefined
}

/** „Text ändern“ as one session (T29.5): open drafts with their history, the check queue (one check at a time, abortable),
 *  the page shown, and finishing, which asks before open drafts are dropped. Drafts stay off the command stack (ADR-006);
 *  only a passed check is a command. */
export class SourceTextSession {
  private current: SessionState = closed('')
  private history: DraftHistory = emptyHistory()
  private requests = new Map<string, AbortController>()
  /** The other work of the session (T32.6): each request can be aborted, and finishing aborts them all (V6). */
  private readingRequest: AbortController | null = null
  private fragmentRequest: AbortController | null = null
  private fragmentRun = 0
  private glyphRequests = new Set<AbortController>()
  private waiting: (() => void)[] = []
  private screen: SessionScreen | null = null
  /** The fragment whose field holds a change not checked yet, as the panel reports it. */
  private fragmentOpen: string | null = null
  /** The person agreed to leave the document without the open drafts: they are not kept with it any more. */
  private dropping = false
  /** Where `takeFitting` left things: a question right after it need not take anything over again. */
  private settled: { work: number; store: number } | null = null
  /** The drafts saved with the document that this session opened with; once a step changes them they are the session's. */
  private restoredDrafts: Readonly<Record<string, string>> | null = null
  /** Restored drafts the panel went away from untouched (React mounting it again, another start page): the next opening on the
   *  same document takes them, and saving keeps them meanwhile (Claude r3 2). */
  private unclaimed: Readonly<Record<string, string>> | null = null
  private listeners = new Set<() => void>()
  private version = 0
  /** Rises only when typed work changes (a draft's text, the fragment in its field, a new session): asking and finishing do
   *  not count, so the consent to „Neu laden“ survives its own question (Gemini 8, Claude 8). */
  private workVersion = 0
  private foil: { version: number; pages: unknown; items: FoilItem[] } | null = null
  private readonly store: EditorStore
  private readonly ports: SessionPorts

  constructor(store: EditorStore, ports: SessionPorts) {
    this.store = store
    this.ports = ports
    ports.documents?.guard({ mayLeave: () => this.mayLeave() })
    ports.documents?.onDocument(() => this.reset())
    ports.documents?.onStay?.(() => this.stay())
  }

  /** The document stays after all (a no from another holder, a failed or cancelled opening): the drafts are kept with it again. */
  private stay() {
    if (!this.dropping) return
    this.dropping = false
    this.set({})
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getVersion = (): number => this.version

  getWorkVersion = (): number => this.workVersion

  get state(): SessionState { return this.current }

  private set(next: Partial<SessionState>) {
    if (next.drafts && next.drafts.drafts !== this.current.drafts.drafts) this.workVersion += 1
    this.current = { ...this.current, ...next, canUndo: this.history.past.length > 0, canRedo: this.history.future.length > 0 }
    this.version += 1
    this.listeners.forEach(listener => listener())
  }

  private step(event: CheckEvent) {
    this.set({ checks: paragraphStep(this.current.checks, event) })
  }

  private abort(key: string) { this.requests.get(key)?.abort() }

  /** The bytes a page shows now. */
  bytesOf(pageId: string): ArrayBuffer | undefined {
    const page = this.store.state.pages?.find(value => value.id === pageId)
    if (!page) return undefined
    return page.sourceId === 'original' ? this.ports.original() ?? undefined : this.store.state.pageSources?.find(value => value.id === page.sourceId)?.bytes
  }

  /** The panel opens on this page; a session starts empty, or with the drafts saved with the document. */
  open(pageId: string, screen: SessionScreen) {
    const restored = this.unclaimed ?? this.ports.restored?.()
    this.reset()
    this.screen = screen
    this.restoredDrafts = restored && Object.keys(restored).length ? restored : null
    this.set({ phase: { kind: 'open' }, pageId, ...(restored && Object.keys(restored).length ? { drafts: { drafts: restored, active: null } } : {}) })
  }

  /** The open drafts as they are kept with the document while saving; none once leaving without them was agreed to. */
  get keptDrafts(): Readonly<Record<string, string>> | undefined {
    if (this.current.phase.kind === 'closed') return this.unclaimed ?? undefined
    return this.dropping ? undefined : this.current.drafts.drafts
  }

  /** A display error is about to take the panel away: its drafts then wait, kept with the document, for the next opening, like
   *  those of a reopened one. `field`: text in a fragment's field was lost with it. */
  survive(): { field: boolean } {
    const field = this.looseText, { drafts } = this.current.drafts
    this.setFragmentOpen(null)
    if (!this.dropping && Object.keys(drafts).length) this.restoredDrafts = drafts
    return { field }
  }

  /** The panel is gone: whatever it held ends with it. */
  detach(screen: SessionScreen) {
    if (this.screen !== screen) return
    const untouched = !this.dropping && this.restoredDrafts !== null && this.current.drafts.drafts === this.restoredDrafts
    this.screen = null
    this.reset(untouched ? this.restoredDrafts : null)
  }

  /** `keep`: restored drafts that wait for the next opening on the same document. */
  reset(keep: Readonly<Record<string, string>> | null = null) {
    for (const controller of this.requests.values()) controller.abort()
    this.requests.clear()
    this.stopWork()
    for (const done of this.waiting.splice(0)) done()
    this.history = emptyHistory()
    this.fragmentOpen = null
    this.dropping = false
    this.restoredDrafts = null
    this.unclaimed = keep
    this.workVersion += 1
    this.current = closed(this.current.pageId)
    this.set({})
  }

  /** Reading, the fragment check and the glyph search stop: their answers are dropped. */
  private stopWork() {
    this.readingRequest?.abort(); this.readingRequest = null
    this.fragmentRequest?.abort(); this.fragmentRequest = null
    for (const controller of this.glyphRequests) controller.abort()
    this.glyphRequests.clear()
  }

  /** The page shown now, with its current bytes: read for editing. A page asked for later drops the answer for an earlier
   *  one; drafts whose paragraph is gone are dropped (unless being checked). Without bytes nothing is read. */
  read(pageId: string, bytes: ArrayBuffer | undefined, sourceIndex: number) {
    this.readingRequest?.abort()
    this.readingRequest = null
    const worker = this.screen?.worker
    if (!bytes || !worker) return
    const controller = new AbortController()
    this.readingRequest = controller
    const done = (analysis: SourceAnalysis, problem: ReadingProblem | null) => {
      if (controller.signal.aborted) return
      this.readingRequest = null
      // A failed read says nothing about which paragraphs are gone: drafts stay.
      const lost = problem?.kind === 'failed' ? 0 : this.dropLost(pageId, new Set(analysis.blocks.map(blockIdentity)))
      const news = lost ? { ...this.current.news, dropped: { count: lost, at: this.version } } : this.current.news
      this.set({ reading: { pageId, bytes, analysis, problem }, glyphs: glyphStep(this.current.glyphs, { type: 'scope', scope: bytes }), news })
    }
    worker.inspect(bytes, sourceIndex, controller.signal, sourceBounds(this.store.state, pageId)).then(
      analysis => done(analysis, analysis.runs.some(run => run.selection) ? null : { kind: 'noText' }),
      problem => done(EMPTY_ANALYSIS, { kind: 'failed', problem }),
    )
  }

  /** The text of fragment `id` changed: a check or refusal of its older text is dropped. Another fragment's stays (T35.1). */
  editFragment(id: string) {
    const fragment = this.current.fragment
    if (fragment.kind === 'editing' || fragment.id !== id) return
    this.fragmentRequest?.abort()
    this.fragmentRequest = null
    this.fragmentRun += 1
    this.set({ fragment: { kind: 'editing' } })
  }

  /** A letter typed into fragment `id`'s field: typed work, so the consent to „Neu laden“ and a settled step no longer
   *  cover it, also while the fragment stays open under the same id (Codex r5 4). */
  typeFragment(id: string) {
    this.workVersion += 1
    // Typing on after agreeing to leave without it: it counts again, like a paragraph's draft.
    this.stay()
    this.editFragment(id)
  }

  /** A changed fragment, checked and taken into the PDF as one command when it passes; one check at a time. */
  async checkFragment(request: FragmentRequest): Promise<void> {
    const worker = this.screen?.worker
    if (!worker || this.current.fragment.kind === 'checking') return
    const { pageId, bytes, sourceIndex, digest, run: chosen, selection, text } = request, id = fragmentKey(pageId, chosen.id), bounds = sourceBounds(this.store.state, pageId)
    const controller = new AbortController(), run = ++this.fragmentRun, signal = controller.signal
    this.fragmentRequest = controller
    this.set({ fragment: { kind: 'checking', id, run } })
    const mine = () => !signal.aborted && this.fragmentRun === run
    try {
      const result = await worker.preview(bytes, { selection: { digest, runId: chosen.id, expectedText: chosen.text }, replacement: selectedReplacement(chosen, selection, text) }, signal, bounds)
      await worker.render(result, sourceIndex, signal)
      // With edits on the page, what the change touched goes along: the guard compares it with every edit.
      let touched: PageRect[] | undefined
      if (editAreas(this.store.state, pageId).length) {
        const after = await worker.inspect(result, sourceIndex, signal, bounds), was = runBox(chosen)
        const same = after.runs.find(r => Math.abs(r.x - chosen.x) < .01 && Math.abs(r.baseline - chosen.baseline) < .01)
        touched = [was, same ? runBox(same) : { ...was, right: Infinity }]
      }
      if (!mine()) return
      // The page changed meanwhile: the fragment's run is gone with it, so it cannot be checked again; said, not dropped.
      if (this.bytesOf(pageId) !== bytes) { this.set({ fragment: { kind: 'failed', id, problem: new MessageError(msg('sourceText.edit.stale')) } }); return }
      this.store.dispatch(sourceRevisions(this.store.state, [{ pageId, bytes: result, touched }]))
      if (this.fragmentOpen === id) this.fragmentOpen = null
      this.set({ fragment: { kind: 'editing' }, news: { ...this.current.news, fragmentPassed: this.current.news.fragmentPassed + 1 } })
    } catch (problem) {
      if (mine()) this.set({ fragment: { kind: 'failed', id, problem } })
    } finally {
      if (this.fragmentRequest === controller) this.fragmentRequest = null
      this.settle()
    }
  }

  /** Missing characters of a paragraph, looked for in the typeface's other subsets on the page read (T21.8). */
  searchGlyphs(block: string, chars: readonly string[], selection: SourceSelection) {
    const worker = this.screen?.worker, scope = this.current.glyphs.scope, reading = this.current.reading, bytes = reading?.bytes
    if (!worker || !chars.length || !reading || !bytes || scope !== bytes) return
    this.glyph({ type: 'search', scope, block, chars })
    const run = this.current.glyphs.run, controller = new AbortController()
    this.glyphRequests.add(controller)
    worker.glyphs(bytes, selection, chars, controller.signal, sourceBounds(this.store.state, reading.pageId)).then(
      fonts => { if (!controller.signal.aborted) this.glyph({ type: 'answer', scope, run, block, fonts }) },
      () => { if (!controller.signal.aborted) this.glyph({ type: 'failed', scope, run, block, chars }) },
    ).finally(() => this.glyphRequests.delete(controller))
  }

  private glyph(event: GlyphEvent) { this.set({ glyphs: glyphStep(this.current.glyphs, event) }) }

  showPage(pageId: string) {
    if (pageId !== this.current.pageId) this.set({ pageId })
  }

  status(key: string): ParagraphStatus {
    const { passed, drafts } = this.current
    const check = checkOf(this.current.checks, key)
    if (check.kind === 'queued' || check.kind === 'checking') return { kind: check.kind }
    if (check.kind === 'open') return { kind: 'refused', reason: check.reason }
    if (key in drafts.drafts) return { kind: 'draft' }
    return passed && keyOf(passed.pageId, passed.ident) === key ? { kind: 'passed' } : { kind: 'unchanged' }
  }

  /** Typing in a paragraph: one draft step (words coalesce); a check of an older text is dropped. */
  edit(key: string, text: string, original: string, range: DraftRange) {
    this.dropping = false
    const before = this.current.drafts
    this.history = recordEdit(this.history, before, key, before.drafts[key] ?? original, text, this.ports.now())
    this.abort(key)
    this.step({ type: 'edit', key })
    this.set({ drafts: withDraft(before, key, text, original, range), passed: null })
  }

  /** The caret goes into a paragraph or leaves it; typing after it starts a new undo step. */
  setActive(active: DraftState['active']) {
    this.breakGroup()
    this.set({ drafts: { ...this.current.drafts, active } })
  }

  breakGroup() { this.history = { ...this.history, group: undefined } }

  /** The caret or selection moved inside the open paragraph: no new undo step. */
  moveCaret(range: DraftRange) {
    const { active } = this.current.drafts
    if (active) this.set({ drafts: { ...this.current.drafts, active: { ...active, range } } })
  }

  /** A paragraph was left: a fitting change is queued for its check, one that does not fit stays open with its reason. */
  leave(key: string, text: string) {
    const kind = checkOf(this.current.checks, key).kind
    if (kind === 'queued' || kind === 'checking') return
    const fit = this.fit(key, text)
    this.step({ type: 'leave', key, text, problem: fit.kind === 'open' ? fit.reason : undefined })
    this.pump()
  }

  /** Whether a draft fits as typed, on the page read with the edits lying there (T33.4). Not on the page read, or while a
   *  missing character is still looked for, the PDF check decides. */
  fit(key: string, text: string): DraftFit {
    const { pageId, ident } = splitKey(key), reading = this.current.reading
    const model = reading?.pageId === pageId ? this.found(reading.analysis, ident) : undefined
    if (!reading || !model) return { kind: 'unknown' }
    const search = this.current.glyphs.scope === reading.bytes ? this.current.glyphs : NO_SEARCH
    return draftFit(model, text, reading.analysis, editAreas(this.store.state, pageId), search)
  }

  /** A paragraph found again by its identity. */
  private found(analysis: SourceAnalysis, ident: string): EditModel | undefined {
    return analysis.blocks.find(block => blockIdentity(block) === ident)
  }

  /** A way out was chosen (tighter, or the paragraphs below moved): checked like that. */
  choose(key: string, text: string, way: Way) {
    this.step({ type: 'choose', key, text, way })
    this.breakGroup()
    this.set({ drafts: { ...this.current.drafts, active: null } })
    this.pump()
  }

  discard(key: string) {
    const before = this.current.drafts
    if (!(key in before.drafts)) return
    this.history = recordStep(this.history, before)
    const drafts = { ...before.drafts }
    delete drafts[key]
    this.abort(key)
    this.step({ type: 'discard', key })
    this.set({ drafts: { drafts, active: null } })
  }

  discardAll() {
    const before = this.current.drafts
    if (!Object.keys(before.drafts).length) return
    this.history = recordStep(this.history, before)
    for (const key of Object.keys(before.drafts)) { this.abort(key); this.step({ type: 'discard', key }) }
    this.set({ drafts: NONE })
  }

  /** Renames or drops draft keys everywhere: drafts, history and checks. */
  rekey(map: ReadonlyMap<string, string | null>, keepActiveAs?: [string, string]) {
    const to = (key: string) => (map.has(key) ? map.get(key)! : key)
    const before = this.current.drafts, next = mapDraftState(before, to)
    if (keepActiveAs && before.active?.id === keepActiveAs[0]) next.active = { ...before.active, id: keepActiveAs[1] }
    this.history = compactHistory(mapDraftKeys(this.history, to), next)
    let checks = this.current.checks
    for (const [from, target] of map) checks = paragraphStep(checks, target === null ? { type: 'discard', key: from } : { type: 'rename', from, to: target })
    this.set({ drafts: next, checks })
  }

  /** Drafts whose paragraph is gone after the page changed are dropped, unless their check is running. Returns how many. */
  dropLost(pageId: string, idents: ReadonlySet<string>): number {
    const lost = Object.keys(this.current.drafts.drafts).filter(key => {
      const parts = splitKey(key), kind = checkOf(this.current.checks, key).kind
      return parts.pageId === pageId && !idents.has(parts.ident) && kind !== 'queued' && kind !== 'checking'
    })
    if (lost.length) this.rekey(new Map(lost.map(key => [key, null])))
    return lost.length
  }

  clearPassed() { if (this.current.passed) this.set({ passed: null }) }

  /** The fragment whose field holds a change (null: none). It counts as unchecked: the document's undo waits for it, and
   *  finishing counts it as open work (T35.1). */
  setFragmentOpen(id: string | null) {
    if (id === this.fragmentOpen) return
    this.workVersion += 1
    this.fragmentOpen = id
    this.set({})
  }

  /** Text in a fragment's field that no save covers: it is no draft (ADR-006), only the checked change goes into the document.
   *  Closing the tab loses it; not counted once leaving without it was agreed to. */
  get looseText(): boolean { return this.fragmentOpen !== null && !this.dropping }

  /** Who takes „Rückgängig“ or „Wiederholen“ now: the drafts first, the document only when nothing unchecked is open. */
  historyTarget(redo: boolean): 'draft' | 'document' | null {
    const unchecked = Object.keys(this.current.drafts.drafts).length > 0 || this.fragmentOpen !== null
    return redo ? historyStep(this.current.canRedo, unchecked, this.store.canRedo) : historyStep(this.current.canUndo, unchecked, this.store.canUndo)
  }

  stepHistory(redo: boolean) {
    const target = this.historyTarget(redo)
    if (target === 'document') { if (redo) this.store.redo(); else this.store.undo() }
    else if (target === 'draft') {
      const result = redo ? redoDraft(this.history, this.current.drafts) : undoDraft(this.history, this.current.drafts)
      if (!result) return
      this.history = result.history
      this.restore(this.current.drafts, result.state)
    }
  }

  /** Undo or redo may change a draft on another page: that page is shown. */
  private restore(before: DraftState, after: DraftState) {
    const keys = new Set([...Object.keys(before.drafts), ...Object.keys(after.drafts)])
    const changed = [...keys].filter(key => before.drafts[key] !== after.drafts[key])
    let checks = this.current.checks
    for (const key of changed) { this.abort(key); checks = paragraphStep(checks, key in after.drafts ? { type: 'edit', key } : { type: 'discard', key }) }
    const shown = changed[0] ?? after.active?.id
    this.set({ drafts: after, checks, pageId: shown ? splitKey(shown).pageId : this.current.pageId, restored: this.current.restored + 1 })
  }

  /** From the page rail or the foil list: the panel shows it. */
  openDraft(key: string) { this.screen?.openDraft(key) }
  showPageAt(index: number) { this.screen?.showPage(index) }

  /** „Text ändern beenden“: what fits is checked first; open drafts are only dropped after asking. True when it ended. */
  async finish(): Promise<boolean> {
    const screen = this.screen
    if (!screen) return true
    if (this.current.phase.kind !== 'open') return false
    if (await this.askToEnd(screen) !== 'end') return false
    // Agreed to let them go: restored ones too.
    this.restoredDrafts = null
    this.dropping = true
    this.stopWork()
    screen.close()
    return true
  }

  /** Dokument wechseln (T34.1): asked like finishing, with the same question. On yes the drafts stay until the next document
   *  takes over: when another holder says no, or the opening fails, nothing is lost (E1). */
  async mayLeave(): Promise<boolean> {
    const screen = this.screen
    if (!screen) return true
    if (this.current.phase.kind !== 'open') return false
    const answer = await this.askToEnd(screen)
    if (answer === 'kept') return false
    if (answer === 'end') {
      // Saving before the switch keeps the document without them, as agreed; typing on keeps them again.
      this.dropping = this.openWork() > 0
      this.set({ phase: { kind: 'open' } })
    }
    return true
  }

  /** Checks what fits (paragraphs and a changed fragment), then asks before open work goes. 'gone': the panel went away
   *  meanwhile. `finishing` is set before the first wait, so a second finish (a double click, Esc) does nothing. */
  private async askToEnd(screen: SessionScreen): Promise<'end' | 'kept' | 'gone'> {
    const settled = this.settled
    this.settled = null
    this.set({ phase: { kind: 'finishing' } })
    // Settled just before and nothing changed since: leaving it again would only check the same once more.
    if (!settled || settled.work !== this.workVersion || settled.store !== this.store.getVersion()) await screen.beforeFinish()
    if (this.screen !== screen) return 'gone'
    if (this.checking()) await new Promise<void>(done => this.waiting.push(done))
    if (this.screen !== screen) return 'gone'
    const open = this.openWork()
    if (!open) return 'end'
    const agreed = await screen.confirm(finishQuestion(open))
    // The display fell while it asked: the drafts were kept then (survive), and this answer is none about them.
    if (this.screen !== screen) return agreed ? 'gone' : 'kept'
    if (agreed) return 'end'
    this.set({ phase: { kind: 'open' } })
    return 'kept'
  }

  /** Before the question about leaving the document (Neu laden): what fits goes into the document now, as finishing would
   *  take it (the open paragraph left and checked, a changed fragment checked), and running checks are waited for. Nothing
   *  is asked and the session stays open; the question after it then changes nothing by itself (Gemini 5). */
  async takeFitting(): Promise<void> {
    const screen = this.screen
    const phase = () => this.current.phase
    if (!screen || phase().kind !== 'open') return
    const finishing: SessionPhase = { kind: 'finishing' }
    this.set({ phase: finishing })
    try {
      await screen.beforeFinish()
      if (this.screen !== screen) return
      if (this.checking()) await new Promise<void>(done => this.waiting.push(done))
    } finally {
      // Still this step's: nothing finished or closed meanwhile.
      if (this.screen === screen && phase() === finishing) {
        this.set({ phase: { kind: 'open' } })
        this.settled = { work: this.workVersion, store: this.store.getVersion() }
      }
    }
  }

  /** What finishing would lose: open drafts and the changed fragment in its field, checked or refused (T35.1). A refusal
   *  whose text has left the field is lost already and not asked about. */
  private openWork(): number {
    return Object.keys(this.current.drafts.drafts).length + (this.fragmentOpen !== null ? 1 : 0)
  }

  /** Open drafts for the foil list, in document order. */
  foilItems(): FoilItem[] {
    const pages = this.store.state.pages ?? []
    if (this.foil?.version === this.version && this.foil.pages === pages) return this.foil.items
    const index = (pageId: string) => pages.findIndex(page => page.id === pageId)
    const { drafts } = this.current
    const items = Object.keys(drafts.drafts)
      .sort((a, b) => index(splitKey(a).pageId) - index(splitKey(b).pageId) || identityParts(splitKey(b).ident).baseline - identityParts(splitKey(a).ident).baseline)
      .map(key => {
        const status = this.status(key), parts = identityParts(splitKey(key).ident)
        const shown = status.kind === 'queued' || status.kind === 'checking' ? 'checking' : status.kind === 'draft' && key === drafts.active?.id ? 'editing' : 'open'
        return draftFoilItem({ key, pageIndex: index(splitKey(key).pageId), at: { x: parts.left, y: parts.baseline }, text: drafts.drafts[key], status: { kind: shown } })
      })
    this.foil = { version: this.version, pages, items }
    return items
  }

  private checking() {
    return this.current.fragment.kind === 'checking'
      || Object.values(this.current.checks.items).some(check => check.kind === 'queued' || check.kind === 'checking')
  }

  /** Nothing is checked any more: whoever waits for it (finishing) goes on. */
  private settle() {
    if (!this.checking()) for (const done of this.waiting.splice(0)) done()
  }

  /** One check at a time, in the order paragraphs were left. */
  private pump() {
    const key = nextQueued(this.current.checks)
    if (!key) { this.settle(); return }
    this.step({ type: 'start', key })
    const check = this.current.checks.items[key]
    if (check?.kind === 'checking') void this.run(key, check.run, check.text, check.way).finally(() => this.pump())
  }

  /** The check from start to end: the paragraph found again, the edit in a copy of the page, rendered once, what it
   *  touched (for the guard against edits on the page) and the paragraphs it moved, with their new identities. */
  private async run(key: string, run: number, text: string, way: Way) {
    const { pageId, ident } = splitKey(key)
    const page = this.store.state.pages?.find(value => value.id === pageId), bytes = this.bytesOf(pageId)
    const blocker = sourceTextBlocker(this.store.state, pageId)
    const worker = this.screen?.worker
    if (!page || !bytes || blocker || !worker) { this.step({ type: 'refused', key, run, reason: blocker ?? msg('sourceText.pageGone') }); return }
    const controller = new AbortController(), signal = controller.signal, bounds = sourceBounds(this.store.state, pageId)
    this.abort(key)
    this.requests.set(key, controller)
    const current = () => !signal.aborted && isCurrent(this.current.checks, key, run, text)
    try {
      const read = this.current.reading
      const found = read?.bytes === bytes && !read.problem ? read.analysis : await worker.inspect(bytes, page.sourceIndex, signal, bounds)
      if (!current()) return
      const model = this.found(found, ident)
      if (!model) { this.step({ type: 'refused', key, run, reason: msg('sourceText.paragraphGone') }); return }
      const selection: SourceSelection = { digest: found.digest, runId: model.runId, expectedText: model.expectedText, scope: 'paragraph' }
      const result = await worker.preview(bytes, [{ selection, replacement: text, way: wayEdit(way) }], signal, bounds)
      await worker.render(result, page.sourceIndex, signal)
      const areas = editAreas(this.store.state, pageId), shift = way.kind === 'push' ? way.shift : 0
      const input = way.kind === 'push' ? pushInputs(model, found.blocks, found.rects, shift, areas) : null
      const plan = input ? pushPlan(input) : null
      const moved = plan?.ok ? found.blocks.filter(block => plan.moved.includes(block.id)) : []
      const touched = areas.length ? touchedBy(model, await worker.inspect(result, page.sourceIndex, signal, bounds), moved, shift) : undefined
      if (!current()) return
      if (this.bytesOf(pageId) !== bytes) { this.step({ type: 'stale', key, run }); return }
      this.store.dispatch(sourceRevisions(this.store.state, [{ pageId, bytes: result, touched }]))
      const now = identityAfter(model, { text })
      const map = new Map<string, string | null>([[key, null]])
      for (const block of moved) {
        const from = keyOf(pageId, blockIdentity(block))
        if (from in this.current.drafts.drafts || this.current.drafts.active?.id === from) map.set(from, keyOf(pageId, identityAfter(block, { shift })))
      }
      this.rekey(map, [key, keyOf(pageId, now)])
      this.set({ passed: { pageId, ident: now } })
    } catch (problem) {
      if (signal.aborted) return
      this.step({ type: 'refused', key, run, reason: refusalReason(problem) ?? msg('sourceText.checkFailed') })
    } finally {
      if (this.requests.get(key) === controller) this.requests.delete(key)
    }
  }
}

function closed(pageId: string): SessionState {
  return {
    phase: { kind: 'closed' }, pageId, drafts: NONE, checks: NO_CHECKS, passed: null, restored: 0, canUndo: false, canRedo: false,
    reading: null, fragment: { kind: 'editing' }, glyphs: NO_SEARCH, news: { dropped: null, fragmentPassed: 0 },
  }
}

function finishQuestion(open: number): FinishQuestion {
  return {
    title: msg('sourceText.finish.title', open),
    message: msg('sourceText.finish.message', open),
    confirmLabel: msg('sourceText.finish.confirm'), danger: true,
  }
}
