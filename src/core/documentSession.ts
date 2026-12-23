// The open document's lifecycle (framework-free, ADR-004): which file is open, which
// long activity holds it, whether a running activity still belongs to it, and Dokument wechseln (T34.1).
import type { EditorStore } from './editorStore'
import type { Command } from './commands'
import { copyEditorState, createId, type EditorState } from './model'
import type { DocumentPage } from './pages'
import type { OpenedPage } from './exportName'
import { assertFileBudget, DocumentProblem } from './pdf/documentBudget'
import { previewDocument, snapshotDocument, type DocumentSnapshot } from './pdf/documentOutput'
import type { PdfHandle } from './pdf/loadPdf'
import { inspectPages } from './pdf/pageOperations'
import { IncorrectPasswordError, PasswordRequiredError, preparePdf, unlockPdf } from './pdf/unlockPdf'
import { hasUsableFields, withoutXfa } from './pdf/xfa'
import type { DraftRecord } from './persistence/drafts'
import { LeaveFailedError, type DocumentSwitch, type LeaveGuard, type LeaveReason } from './documentSwitch'
import { unreadableReason } from './pdf/openFailure'
import { MessageError, msg, say } from '../i18n'

/** Reading the file: a failure without a known reason gets the one cause that fits these bytes. */
async function readable<T>(input: Uint8Array, read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (problem) {
    if (problem instanceof DocumentProblem || problem instanceof IncorrectPasswordError) throw problem
    throw new DocumentProblem(unreadableReason(input), { cause: problem })
  }
}

/** The opening's work, ended at once when cancelled: whatever it still opens afterwards is released, never shown. */
function cancellable<T extends { next: PdfHandle } | null>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = () => {
      reject(signal.reason)
      work.then(late => { void late?.next.destroy() }, () => undefined)
    }
    signal.addEventListener('abort', stop, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

/** Aborts as soon as one of them does. */
function either(a: AbortSignal, b: AbortSignal): AbortSignal {
  const both = new AbortController()
  for (const signal of [a, b]) {
    if (signal.aborted) both.abort(signal.reason)
    else signal.addEventListener('abort', () => both.abort(signal.reason), { once: true })
  }
  return both.signal
}

interface ActiveDraft {
  id: string
  name: string
  createdAt: number
  bytes: ArrayBuffer
  /** The file's own pages as it was opened; absent when they could not be read. A restored draft compares its pages with them (T26.14). */
  asOpened?: readonly OpenedPage[]
  /** Made in the app (a scan opened as a new PDF): it exists nowhere else, so leaving it unsaved asks even without edits. */
  madeHere?: boolean
  /** Open „Text ändern“ drafts saved with it, until „Text ändern“ opens and takes them (ADR-006). */
  sourceDrafts?: Readonly<Record<string, string>>
}

const openedPages = (pages: readonly DocumentPage[]): OpenedPage[] => pages.map(({ box, unit, rotation }) => ({ box, unit, rotation }))

/** Long work on the document. While any of it runs, the editor is locked. */
type Activity = 'opening' | 'loadingDraft' | 'redacting' | 'exporting'

/** Answers whether the moment a watch was taken still holds. */
interface Watch {
  /** No other document was opened or closed since. */
  sameDocument(): boolean
  /** The same document in the same editing state. */
  sameState(): boolean
  /** Ends when `sameDocument` turns false: hand it to work for this document, and it stops instead of answering late. */
  signal: AbortSignal
}
interface Task extends Watch { finish(): void }
/** An opening that replaces the shown document: `replaced` once it did; finishing without it, the document stays. */
interface Opening extends Task { replaced(): void }

export interface FilePorts {
  askPassword(fileName: string, problem: string | null): Promise<string | null>
  /** The form also carries XFA: whether the working copy goes without it, so that its fields can be filled in. Absent: as it is. */
  askFillable?(fileName: string): Promise<boolean>
  /** The file was made in the app and is not on the device (a scan). */
  madeHere?: boolean
}
export interface DraftPorts {
  read(): Promise<DraftRecord | null>
  /** Whether the vault it was read from is still open as it was (not locked, reset or unlocked anew): asked again right before
   *  the draft shows (Codex 3, Gemini 15). */
  still?(): boolean
}

interface DeletePorts {
  pauseSaving(): void
  remove(): Promise<unknown>
  /** Runs when the draft stays after all. */
  save(): void
}

export type LoadPdf = (name: string, bytes: Uint8Array, signal?: AbortSignal) => Promise<PdfHandle>

/** What the viewer shows of the page set (T35.2). `building`: a page change waits for its pages; `failed`: they could not be
 *  built, said with its problem until undo leads back or a retry succeeds. */
type PageView = { kind: 'shown' } | { kind: 'building' } | { kind: 'failed'; problem: unknown }
const SHOWN: PageView = { kind: 'shown' }, BUILDING: PageView = { kind: 'building' }

export class DocumentSession implements DocumentSwitch {
  pdf: PdfHandle | null = null
  draft: ActiveDraft | null = null
  /** Stays while the draft is being deleted; only closing ends the document. */
  activeDraftId: string | null = null
  original: ArrayBuffer | null = null
  private renderedPages: DocumentPage[] | undefined
  /** The one rebuild that may still reach the viewer, and the page state whose rebuild failed. */
  private rebuild: { pages: DocumentPage[]; onProblem: (problem: unknown) => void } | null = null
  private failedPages: { pages: DocumentPage[]; view: PageView; onProblem: (problem: unknown) => void } | null = null
  private activities = new Map<Activity, { draftId?: string }>()
  /** The shown document's scope: aborted, and replaced, when another document opens or the shown one closes. */
  private scope = new AbortController()
  private listeners = new Set<() => void>()
  private version = 0
  private guards: LeaveGuard[] = []
  private documentListeners = new Set<() => void>()
  private stayListeners = new Set<() => void>()
  /** Rises with every opening that was asked for: one asked for later wins over one still asking. */
  private openings = 0
  /** Ends the file opening under way (Claude r3 3): „Abbrechen“ while a part of the app or a large file is still on its way. */
  private openingCancel: AbortController | null = null
  /** The one question „may the shown document be left?“ while it is open: a later choice waits for it instead of asking again. */
  private asking: { why: LeaveReason; answer: Promise<boolean> } | null = null
  /** Rises each time another document takes over or the shown one closes. */
  generation = 0
  private store: EditorStore
  private load: LoadPdf

  constructor(store: EditorStore, load: LoadPdf) {
    this.store = store
    this.load = load
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getVersion = (): number => this.version

  guard = (guard: LeaveGuard): (() => void) => {
    this.guards = [...this.guards, guard]
    return () => { this.guards = this.guards.filter(other => other !== guard) }
  }

  onDocument = (listener: () => void): (() => void) => {
    this.documentListeners.add(listener)
    return () => { this.documentListeners.delete(listener) }
  }

  onStay = (listener: () => void): (() => void) => {
    this.stayListeners.add(listener)
    return () => { this.stayListeners.delete(listener) }
  }

  /** Leaving was asked about, but the shown document stays: what its holders agreed to let go counts again (Codex 4). */
  stay = (): void => {
    this.stayListeners.forEach(listener => listener())
  }

  /** „Darf das Dokument verlassen werden?“: each holder of unsaved work answers in turn; the first no keeps it. Only one
   *  such question runs: asked again meanwhile, the same answer counts. A holder that fails throws `LeaveFailedError`. */
  mayLeave(why: LeaveReason): Promise<boolean> {
    if (!this.draft && !this.pdf) return Promise.resolve(true)
    const open = this.asking
    if (open?.why === why) return open.answer
    const answer = (open ? open.answer.catch(() => false).then(() => this.askGuards(why)) : this.askGuards(why))
      .finally(() => { if (this.asking?.answer === answer) this.asking = null })
    this.asking = { why, answer }
    return answer
  }

  private async askGuards(why: LeaveReason): Promise<boolean> {
    try {
      for (const guard of this.guards) if (!await guard.mayLeave(why)) return false
      return true
    } catch (problem) {
      throw new LeaveFailedError(problem)
    }
  }

  /** Everything per document starts over. */
  private tookOver() {
    this.generation += 1
    this.documentListeners.forEach(listener => listener())
  }

  private changed() {
    this.version += 1
    this.listeners.forEach(listener => listener())
  }

  get busy(): boolean { return this.activities.size > 0 }
  /** No export, redaction or page rebuild runs: what arrived meanwhile may be decided (T36). */
  get free(): boolean { return !this.running('exporting') && !this.running('redacting') && this.pageView.kind !== 'building' }
  /** Resolves once `free`, at once if it is. */
  whenFree(): Promise<void> {
    return new Promise(resolve => {
      const stop = () => { offSession(); offStore() }
      const check = () => { if (this.free) { stop(); resolve() } }
      const offSession = this.subscribe(check), offStore = this.store.subscribe(check)
      check()
    })
  }
  running(activity: Activity): boolean { return this.activities.has(activity) }
  get loadingDraftId(): string | null { return this.activities.get('loadingDraft')?.draftId ?? null }
  /** The viewer does not show the current page set: it is being rebuilt, or that failed. */
  get pagesStale(): boolean { return this.pageView.kind !== 'shown' }
  get pageView(): PageView {
    const pages = this.store.state.pages
    if (!pages?.length || this.renderedPages === pages) return SHOWN
    return this.failedPages?.pages === pages ? this.failedPages.view : BUILDING
  }
  get pagesFailed(): boolean { return this.pageView.kind === 'failed' }

  watch(): Watch {
    const { draft, scope: { signal } } = this, version = this.store.getVersion()
    const sameDocument = () => !signal.aborted
    return { signal, sameDocument, sameState: () => sameDocument() && this.draft === draft && this.store.getVersion() === version }
  }

  private endScope() {
    this.scope.abort()
    this.scope = new AbortController()
  }

  /** Opening or loading replaces the document, so everything running before is outdated. */
  begin(activity: Activity, draftId?: string): Task {
    if (activity === 'opening' || activity === 'loadingDraft') this.endScope()
    const finish = this.hold(activity, draftId)
    return { ...this.watch(), finish }
  }

  private hold(activity: Activity, draftId?: string): () => void {
    const entry = { draftId }
    this.activities.set(activity, entry)
    this.changed()
    return () => {
      if (this.activities.get(activity) !== entry) return
      this.activities.delete(activity)
      this.changed()
    }
  }

  /** Dokument wechseln: the activity shows at once, but the document only counts as replaced once every holder of unsaved
   *  work agreed, so a „no“ leaves everything running as it was. 'kept': the document stays; 'outdated': a later opening took over. */
  private async replacing(activity: 'opening' | 'loadingDraft', draftId?: string): Promise<Opening | 'kept' | 'outdated'> {
    const opening = ++this.openings
    const finish = this.hold(activity, draftId)
    let answer: 'left' | 'kept' | 'outdated' = 'kept'
    try {
      const left = await this.mayLeave('switch')
      answer = opening !== this.openings ? 'outdated' : left ? 'left' : 'kept'
    } finally {
      if (answer !== 'left') finish()
      if (answer === 'kept') this.stay()
    }
    if (answer !== 'left') return answer
    this.endScope()
    let replaced = false
    return {
      ...this.watch(), replaced: () => { replaced = true },
      // The shown document stays: no later opening is under way to decide about it.
      finish: () => { finish(); if (!replaced && opening === this.openings) this.stay() },
    }
  }

  /** Returns whether the file is now open. Throws only while the opening still counts. */
  async openFile(file: File, ports: FilePorts): Promise<boolean> {
    const task = await this.replacing('opening')
    if (typeof task === 'string') return false
    const cancel = new AbortController()
    this.openingCancel = cancel
    try {
      assertFileBudget(file.size)
      const opened = await cancellable(cancel.signal, (async () => {
        const input = new Uint8Array(await file.arrayBuffer())
        if (!task.sameDocument()) return null
        return readable(input, async () => {
          const unlocked = await this.unlocked(input, file.name, task, ports)
          if (!unlocked || !task.sameDocument()) return null
          const fillable = ports.askFillable && await hasUsableFields(unlocked) && task.sameDocument() && await ports.askFillable(file.name)
          if (!task.sameDocument() || cancel.signal.aborted) return null
          const bytes = fillable ? await withoutXfa(unlocked) : unlocked
          return { bytes, pages: await inspectPages(bytes, file.name), next: await this.load(file.name, bytes, either(cancel.signal, task.signal)) }
        })
      })())
      if (!opened) return false
      const { bytes, pages, next } = opened
      const buffer = bytes.slice().buffer as ArrayBuffer
      if (!task.sameDocument()) {
        void next.destroy()
        return false
      }
      this.replace(next, { id: createId(), name: file.name, createdAt: Date.now(), bytes: buffer, asOpened: openedPages(pages), ...(ports.madeHere ? { madeHere: true } : {}) }, { overlays: [], pages })
      task.replaced()
      return true
    } catch (problem) {
      if (task.sameDocument() && !cancel.signal.aborted) throw problem
      return false
    } finally {
      if (this.openingCancel === cancel) this.openingCancel = null
      task.finish()
    }
  }

  /** Ends the file opening under way at once; the shown document, if any, stays. Nothing to end: nothing happens. */
  cancelOpening(): void {
    this.openingCancel?.abort()
  }

  private async unlocked(input: Uint8Array, name: string, task: Watch, ports: FilePorts) {
    try {
      return await preparePdf(input)
    } catch (problem) {
      if (!(problem instanceof PasswordRequiredError)) throw problem
    }
    let message: string | null = null
    for (;;) {
      if (!task.sameDocument()) return null
      const password = await ports.askPassword(name, message)
      if (password === null || !task.sameDocument()) return null
      try {
        return await unlockPdf(input, password)
      } catch (error) {
        if (!(error instanceof IncorrectPasswordError)) throw error
        message = say(error.msg)
      }
    }
  }

  /** 'outdated' means another document took over meanwhile; 'kept': the shown document may not be left. */
  async openDraft(id: string, ports: DraftPorts): Promise<'opened' | 'missing' | 'outdated' | 'kept'> {
    const task = await this.replacing('loadingDraft', id)
    if (typeof task === 'string') return task
    try {
      const record = await ports.read()
      if (!task.sameDocument() || ports.still?.() === false) return 'outdated'
      if (!record) return 'missing'
      const bytes = record.pdfBytes.slice(0)
      const inspected = record.pages ? null : await inspectPages(new Uint8Array(bytes), record.name)
      const pages = record.pages ?? inspected!
      const asOpened = inspected ?? await inspectPages(new Uint8Array(bytes), record.name).catch(() => undefined)
      const state = { ...record, pages, pageSources: record.pageSources ?? [] }
      const base = pages.length ? await previewDocument({ original: new Uint8Array(bytes), state }) : new Uint8Array(bytes)
      const next = await this.load(record.name, base, task.signal)
      if (!task.sameDocument() || ports.still?.() === false) {
        void next.destroy()
        return 'outdated'
      }
      this.replace(next, {
        id: record.id, name: record.name, createdAt: record.createdAt, bytes,
        ...(asOpened ? { asOpened: openedPages(asOpened) } : {}), ...(record.sourceDrafts ? { sourceDrafts: record.sourceDrafts } : {}),
      }, state)
      task.replaced()
      return 'opened'
    } catch (problem) {
      // The vault was locked or reset meanwhile: the read failing for it is no failure of the draft (Gemini 3).
      if (task.sameDocument() && ports.still?.() !== false) throw problem
      return 'outdated'
    } finally {
      task.finish()
    }
  }

  private replace(next: PdfHandle, draft: ActiveDraft, state: EditorState) {
    this.endScope()
    const previous = this.pdf
    this.pdf = next
    this.draft = draft
    this.activeDraftId = draft.id
    this.original = draft.bytes
    this.store.restore(state)
    this.renderedPages = this.store.state.pages
    this.rebuild = null
    this.failedPages = null
    void previous?.destroy()
    this.tookOver()
    this.changed()
  }

  /** The open draft is saved under another id from now on (another tab had changed the stored one): same document, same state. */
  moveDraft(draft: ActiveDraft, id: string) {
    // Also while a deletion holds the draft: if it fails, the draft goes on under the id its copy was saved as.
    draft.id = id
    if (this.draft !== draft) return
    this.activeDraftId = id
    this.changed()
  }

  /** „Text ändern“ opens: the drafts saved with the document go to it, once. */
  takeSourceDrafts(): Readonly<Record<string, string>> | undefined {
    const drafts = this.draft?.sourceDrafts
    if (this.draft) delete this.draft.sourceDrafts
    return drafts
  }

  /** The document as it is right now, for everything that leaves the editor. */
  snapshot(): DocumentSnapshot {
    if (!this.original) throw new MessageError(msg('pages.noDocument'))
    return snapshotDocument(new Uint8Array(this.original), this.store.state)
  }

  /** Rebuilds the viewer after a page change. Returns how to abandon that rebuild. A failure is kept as the page view
   *  (`failed`) until undo leads to other pages or `retryPages` succeeds; undo stays possible meanwhile (T35.2). */
  refreshPages(onProblem: (problem: unknown) => void): () => void {
    const pages = this.store.state.pages, draft = this.draft
    if (this.failedPages && this.failedPages.pages !== pages) this.failedPages = null
    if (!pages || !draft || this.renderedPages === pages) return () => undefined
    if (!pages.length) {
      this.renderedPages = pages
      return () => undefined
    }
    const entry = { pages, onProblem }
    this.rebuild = entry
    // Only the newest rebuild of the page state the store still holds reaches the viewer (a retry has no one to cancel it).
    const mine = () => this.rebuild === entry && this.draft === draft && this.store.state.pages === pages
    void previewDocument(this.snapshot()).then(bytes => this.load(draft.name, bytes)).then(next => {
      if (!mine()) {
        void next.destroy()
        return
      }
      this.rebuild = null
      const old = this.pdf
      this.pdf = next
      this.renderedPages = pages
      void old?.destroy()
      this.changed()
    }).catch(problem => {
      if (!mine()) return
      this.rebuild = null
      this.failedPages = { pages, view: { kind: 'failed', problem }, onProblem }
      this.changed()
      onProblem(problem)
    })
    return () => {
      if (this.rebuild === entry) this.rebuild = null
    }
  }

  /** „Erneut versuchen“ after a failed rebuild: the same page state is built once more. */
  retryPages(): void {
    const failed = this.failedPages, pages = this.store.state.pages
    if (!failed || failed.pages !== pages || failed.view.kind !== 'failed') return
    this.failedPages = null
    this.changed()
    this.refreshPages(failed.onProblem)
  }

  /** Applies a page change together with the view that shows it: the old pages stay on screen until the new
   * ones are ready, and the document never shows a state without its pages. `still` re-checks the moment. */
  async applyWithView(command: Command, still: () => boolean): Promise<void> {
    const draft = this.draft
    if (!draft || !this.original) throw new MessageError(msg('pages.noDocument'))
    const next = copyEditorState(this.store.state)
    command.apply(next)
    const view = await this.load(draft.name, await previewDocument(snapshotDocument(new Uint8Array(this.original), next)))
    if (!still() || this.draft !== draft) {
      void view.destroy()
      throw new MessageError(msg('pages.stateChanged'))
    }
    const old = this.pdf
    this.store.dispatch(command)
    this.pdf = view
    this.renderedPages = this.store.state.pages
    this.failedPages = null
    void old?.destroy()
    this.changed()
  }

  /** Asks first like every Dokument wechseln; false when the document stays. Saving is off while the open draft is
   * deleted, and the view stays. If that fails, the same draft continues; otherwise the document closes. */
  async deleteDraft(ports: DeletePorts): Promise<boolean> {
    let left = false
    try {
      left = await this.mayLeave('delete')
    } finally {
      if (!left) this.stay()
    }
    if (!left) return false
    const draft = this.draft
    this.endScope()
    this.draft = null
    ports.pauseSaving()
    try {
      await ports.remove()
    } catch (problem) {
      this.draft = draft
      if (draft && this.activeDraftId !== draft.id) {
        this.activeDraftId = draft.id
        this.changed()
      }
      this.stay()
      ports.save()
      throw problem
    }
    this.close()
    return true
  }

  close() {
    // An opening still asking whether it may leave was asked before this: it no longer counts (Astra 3).
    this.openings += 1
    this.endScope()
    const previous = this.pdf
    this.pdf = null
    this.draft = null
    this.activeDraftId = null
    this.original = null
    this.renderedPages = undefined
    this.rebuild = null
    this.failedPages = null
    this.store.reset()
    void previous?.destroy()
    this.tookOver()
    this.changed()
  }

  /** The app is going away: nothing running may publish, and the worker document is released. */
  dispose() {
    this.openings += 1
    this.endScope()
    void this.pdf?.destroy()
  }
}
