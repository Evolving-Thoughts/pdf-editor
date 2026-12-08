import type { EditorStore } from '../editorStore'
import { draftFoilItem, type FoilItem } from '../foil'
import {
  compactHistory, emptyHistory, historyStep, mapDraftKeys, mapDraftState, recordEdit, recordStep, redoDraft, undoDraft, withDraft,
  type DraftHistory, type DraftRange, type DraftState,
} from './draftHistory'
import { checkOf, identityParts, isCurrent, nextQueued, NO_CHECKS, paragraphStep, type CheckEvent, type Checks, type Way } from './paragraphFlow'
import { sourceRevisions, sourceTextBlocker } from './revision'
import type { PageRect } from '../rects'

/** Drafts of all pages share one history: key = page id + paragraph identity (original text and first-line origin),
 *  which survives changes of other paragraphs on the same page. */
const SEP = '\u0001'
export const keyOf = (pageId: string, ident: string) => pageId + SEP + ident
export const splitKey = (key: string) => { const i = key.indexOf(SEP); return { pageId: key.slice(0, i), ident: key.slice(i + 1) } }

const NONE: DraftState = { drafts: {}, active: null }

/** One changed paragraph's check, as one value. */
export type ParagraphStatus =
  | { kind: 'unchanged' }
  | { kind: 'draft' }
  | { kind: 'queued' }
  | { kind: 'checking' }
  | { kind: 'passed' }
  | { kind: 'refused'; reason: string }

export interface CheckRequest { pageId: string; ident: string; text: string; way: Way; bytes: ArrayBuffer; sourceIndex: number }
/** What the check worker found: the page as it would be, or why not. `moved`: paragraphs pushed down, old and new identity. */
export type CheckAnswer =
  | { kind: 'passed'; bytes: ArrayBuffer; touched?: PageRect[]; ident: string; moved: readonly { from: string; to: string }[] }
  | { kind: 'refused'; reason: string }
export interface CheckWorker { check(request: CheckRequest, signal: AbortSignal): Promise<CheckAnswer> }

export interface FinishQuestion { title: string; message: string; confirmLabel: string; danger: true }

/** What the open panel lends the session: the worker, the steps before finishing, closing the view, and where a draft
 *  or a page is shown. */
export interface SessionScreen {
  worker: CheckWorker
  /** Leaves the open paragraph and checks a changed text fragment, before the session finishes. */
  beforeFinish(): Promise<void>
  close(): void
  /** Asks before open drafts are dropped. */
  confirm(question: FinishQuestion): Promise<boolean>
  openDraft(key: string): void
  showPage(index: number): void
}

export type SessionPhase = { kind: 'closed' } | { kind: 'open' } | { kind: 'closing' }

export interface SessionState {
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
}

export interface SessionPorts {
  original(): ArrayBuffer | null
  now(): number
}

/** „Text ändern“ as one session (T29.5): open drafts with their history, the check queue (one check at a time, abortable),
 *  the page shown, and finishing, which asks before open drafts are dropped. Drafts stay off the command stack (ADR-006);
 *  only a passed check is a command. */
export class SourceTextSession {
  private current: SessionState = closed('')
  private history: DraftHistory = emptyHistory()
  private requests = new Map<string, AbortController>()
  private waiting: (() => void)[] = []
  private screen: SessionScreen | null = null
  private fragmentOpen = false
  private listeners = new Set<() => void>()
  private version = 0
  private foil: { version: number; pages: unknown; items: FoilItem[] } | null = null
  private readonly store: EditorStore
  private readonly ports: SessionPorts

  constructor(store: EditorStore, ports: SessionPorts) {
    this.store = store
    this.ports = ports
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getVersion = (): number => this.version

  get state(): SessionState { return this.current }

  private set(next: Partial<SessionState>) {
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

  /** The panel opens on this page; a session starts empty. */
  open(pageId: string, screen: SessionScreen) {
    this.reset()
    this.screen = screen
    this.set({ phase: { kind: 'open' }, pageId })
  }

  /** The panel is gone: whatever it held ends with it. */
  detach(screen: SessionScreen) {
    if (this.screen !== screen) return
    this.screen = null
    this.reset()
  }

  reset() {
    for (const controller of this.requests.values()) controller.abort()
    this.requests.clear()
    for (const done of this.waiting.splice(0)) done()
    this.history = emptyHistory()
    this.fragmentOpen = false
    this.current = closed(this.current.pageId)
    this.set({})
  }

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
  leave(key: string, text: string, problem?: string) {
    const kind = checkOf(this.current.checks, key).kind
    if (kind === 'queued' || kind === 'checking') return
    this.step({ type: 'leave', key, text, problem })
    this.pump()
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

  /** A changed text fragment in its own field counts as unchecked too: the document's undo waits for it. */
  setFragmentOpen(open: boolean) { this.fragmentOpen = open }

  /** Who takes „Rückgängig“ or „Wiederholen“ now: the drafts first, the document only when nothing unchecked is open. */
  historyTarget(redo: boolean): 'draft' | 'document' | null {
    const unchecked = Object.keys(this.current.drafts.drafts).length > 0 || this.fragmentOpen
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
    await screen.beforeFinish()
    this.set({ phase: { kind: 'closing' } })
    if (this.checking()) await new Promise<void>(done => this.waiting.push(done))
    if (this.screen !== screen) return false
    const open = Object.keys(this.current.drafts.drafts).length
    if (open && !await screen.confirm(finishQuestion(open))) { this.set({ phase: { kind: 'open' } }); return false }
    screen.close()
    return true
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
    return Object.values(this.current.checks.items).some(check => check.kind === 'queued' || check.kind === 'checking')
  }

  /** One check at a time, in the order paragraphs were left. */
  private pump() {
    const key = nextQueued(this.current.checks)
    if (!key) {
      if (!this.checking()) for (const done of this.waiting.splice(0)) done()
      return
    }
    this.step({ type: 'start', key })
    const check = this.current.checks.items[key]
    if (check?.kind === 'checking') void this.run(key, check.run, check.text, check.way).finally(() => this.pump())
  }

  private async run(key: string, run: number, text: string, way: Way) {
    const { pageId, ident } = splitKey(key)
    const page = this.store.state.pages?.find(value => value.id === pageId), bytes = this.bytesOf(pageId)
    const blocker = sourceTextBlocker(this.store.state, pageId)
    const worker = this.screen?.worker
    if (!page || !bytes || blocker || !worker) { this.step({ type: 'refused', key, run, reason: blocker ?? 'Die Seite ist nicht mehr verfügbar.' }); return }
    const controller = new AbortController()
    this.abort(key)
    this.requests.set(key, controller)
    try {
      const answer = await worker.check({ pageId, ident, text, way, bytes, sourceIndex: page.sourceIndex }, controller.signal)
      if (controller.signal.aborted || !isCurrent(this.current.checks, key, run, text)) return
      if (answer.kind === 'refused') { this.step({ type: 'refused', key, run, reason: answer.reason }); return }
      if (this.bytesOf(pageId) !== bytes) { this.step({ type: 'stale', key, run }); return }
      this.store.dispatch(sourceRevisions(this.store.state, [{ pageId, bytes: answer.bytes, touched: answer.touched }]))
      const map = new Map<string, string | null>([[key, null]])
      for (const moved of answer.moved) {
        const from = keyOf(pageId, moved.from)
        if (from in this.current.drafts.drafts || this.current.drafts.active?.id === from) map.set(from, keyOf(pageId, moved.to))
      }
      this.rekey(map, [key, keyOf(pageId, answer.ident)])
      this.set({ passed: { pageId, ident: answer.ident } })
    } catch (problem) {
      if (controller.signal.aborted) return
      this.step({ type: 'refused', key, run, reason: problem instanceof Error ? problem.message.replace(/ Es wurde nichts verändert\.$/, '') : 'Die Prüfung ist fehlgeschlagen.' })
    } finally {
      if (this.requests.get(key) === controller) this.requests.delete(key)
    }
  }
}

function closed(pageId: string): SessionState {
  return { phase: { kind: 'closed' }, pageId, drafts: NONE, checks: NO_CHECKS, passed: null, restored: 0, canUndo: false, canRedo: false }
}

function finishQuestion(open: number): FinishQuestion {
  return {
    title: open === 1 ? 'Offene Änderung verwerfen?' : `${open} offene Änderungen verwerfen?`,
    message: open === 1
      ? 'Ein geänderter Absatz passt so nicht in die PDF und ist noch nicht übernommen. Beim Beenden geht diese Änderung verloren.'
      : `${open} geänderte Absätze passen so nicht in die PDF und sind noch nicht übernommen. Beim Beenden gehen diese Änderungen verloren.`,
    confirmLabel: 'Verwerfen und beenden', danger: true,
  }
}
