import { MessageError, msg, type Msg } from '../i18n'
import type { EditorStore } from './editorStore'
import type { PendingPageChange } from './locks'
import type { Overlay } from './model'
import { cropPage, deletePages, insertionPageSize, insertPages, replacePageDocument, type CropMargins, type DocumentPage, type PageSource } from './pages'
import { selectDocument, type DocumentSnapshot } from './pdf/documentOutput'
import type { PreflightReport } from './pdf/preflight'
import { reviewExtraction } from './exportClearance'

/** Pages made ready for the document: what an import, a text page or the A4 change hands over. */
export interface PreparedPages { pages: DocumentPage[]; source: PageSource; overlays: Overlay[] }
/** What „Einfügen“ makes pages from. */
export type InsertFrom = { kind: 'text'; text: string } | { kind: 'file'; file: File }
/** A loaded preview document: it has to be let go. */
export interface PreviewDocument { destroy(): Promise<void> }
export interface A4Preview<P extends PreviewDocument = PreviewDocument> { pdf: P; prepared: PreparedPages; version: number }

/** What the page manager asks outside itself (T33.5): workers, files, the original's size. */
export interface PagesPorts<P extends PreviewDocument = PreviewDocument> {
  normalizeA4(snapshot: DocumentSnapshot): Promise<PreparedPages>
  loadPreview(bytes: Uint8Array): Promise<P>
  preflight(snapshot: DocumentSnapshot): Promise<PreflightReport>
  extract(snapshot: DocumentSnapshot, ids: readonly string[]): Promise<Uint8Array>
  /** Pages from a file or a text, as big as the page before the gap. */
  importPages(from: InsertFrom, size: { width: number; height: number }): Promise<PreparedPages>
  /** The original's own size, which the state does not hold. */
  originalBytes: number
}
/** The open manager the session talks to while it is attached. */
export interface PagesScreen {
  snapshot(): DocumentSnapshot
  download(bytes: Uint8Array, ids: readonly string[]): void
  /** The running page change, for the rest of the app (EditorMode). */
  pending(change: PendingPageChange | null): void
  /** What came of an intent: the manager says it. */
  told(outcome: PagesOutcome): void
}

export type PagesFlow = 'crop' | 'a4' | 'delete' | 'extract' | 'insert'
export type PagesOutcome =
  | { kind: 'done'; what: PagesFlow; count: number; first?: string }
  /** `byKey`: Esc, which keeps the page as it was; otherwise „Abbrechen“. */
  | { kind: 'cancelled'; what: PagesFlow; byKey: boolean }
  | { kind: 'ready'; what: 'a4' | 'crop' }
  /** The document changed while the flow ran or waited: nothing was done. */
  | { kind: 'changed'; what: PagesFlow }
  | { kind: 'rejected'; reason: Msg }
  | { kind: 'failed'; what: PagesFlow; error: unknown }

/** Everything the page manager can be in: one at a time. */
export type PagesState<P extends PreviewDocument = PreviewDocument> =
  | { kind: 'free' }
  | { kind: 'crop'; id: string; margins: CropMargins }
  | { kind: 'a4'; step: 'preparing' }
  | { kind: 'a4'; step: 'preview'; preview: A4Preview<P> }
  | { kind: 'delete'; ids: readonly string[]; version: number }
  | { kind: 'extract'; step: 'checking' | 'saving'; ids: readonly string[]; version: number }
  | { kind: 'extract'; step: 'confirm'; ids: readonly string[]; version: number; messages: readonly Msg[] }
  | { kind: 'insert'; step: 'working' }

const ZERO: CropMargins = { left: 0, top: 0, right: 0, bottom: 0 }

/** The change the rest of the app waits on. */
export function pendingOf(state: PagesState<PreviewDocument>): PendingPageChange | null {
  return state.kind === 'free' ? null : state.kind
}
/** A worker answer is awaited. */
export const isWorking = (state: PagesState<PreviewDocument>) =>
  (state.kind === 'a4' && state.step === 'preparing') || ((state.kind === 'extract') && state.step !== 'confirm') || state.kind === 'insert'
/** Page actions wait while anything is open or running. */
export const isLocked = (state: PagesState<PreviewDocument>) => state.kind !== 'free'

/** The page manager's flows: crop, A4, delete, extract and insert, with one rule for stale answers: an answer for a flow
 *  that was cancelled or replaced is dropped silently, and one that arrives after the document changed is refused. */
export class PagesSession<P extends PreviewDocument = PreviewDocument> {
  private current: PagesState<P> = { kind: 'free' }
  private run = 0
  private listeners = new Set<() => void>()
  private screen: PagesScreen | null = null
  private readonly store: EditorStore
  private readonly ports: PagesPorts<P>

  constructor(store: EditorStore, ports: PagesPorts<P>) {
    this.store = store
    this.ports = ports
  }

  get state() { return this.current }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  getState = () => this.current

  private set(next: PagesState<P>) {
    const before = this.current
    if (before.kind === 'a4' && before.step === 'preview' && !(next.kind === 'a4' && next.step === 'preview' && next.preview === before.preview))
      void before.preview.pdf.destroy().catch(() => undefined)
    this.current = next
    if (pendingOf(before) !== pendingOf(next)) this.screen?.pending(pendingOf(next))
    for (const listener of this.listeners) listener()
  }
  private start() { return ++this.run }
  private live(run: number) { return !!this.screen && run === this.run }
  /** The one rule for every answer and every confirmation: one for a cancelled or replaced flow (`run` no longer current)
   *  is dropped without a word; one that comes after the document changed refuses, and the flow ends. */
  private stillValid(what: PagesFlow, version: number, run?: number): boolean {
    if (run !== undefined && !this.live(run)) return false
    if (this.store.getVersion() === version) return true
    this.set({ kind: 'free' })
    this.tell({ kind: 'changed', what })
    return false
  }
  private tell(outcome: PagesOutcome) { this.screen?.told(outcome) }
  private snapshot() {
    if (!this.screen) throw new Error('page manager closed')
    return this.screen.snapshot()
  }

  /** The manager is shown: it gets the outcomes and says the running change to the app. */
  attach(screen: PagesScreen) {
    this.screen = screen
    screen.pending(pendingOf(this.current))
  }
  /** The manager goes away: nothing runs on, what was open is dropped, the rest of the app is free again. */
  detach(screen: PagesScreen) {
    if (this.screen !== screen) return
    this.start()
    if (this.current.kind !== 'free') this.set({ kind: 'free' })
    this.screen = null
  }

  crop(id: string) {
    if (isLocked(this.current)) return
    this.set({ kind: 'crop', id, margins: ZERO })
    this.tell({ kind: 'ready', what: 'crop' })
  }
  cropMargins(margins: CropMargins) {
    if (this.current.kind === 'crop') this.set({ ...this.current, margins })
  }
  /** Another page was chosen: an open crop is dropped without a word of its own. */
  dropCrop() {
    if (this.current.kind === 'crop') this.set({ kind: 'free' })
  }
  applyCrop() {
    const state = this.current
    if (state.kind !== 'crop') return
    try {
      this.store.dispatch(cropPage(this.store.state, state.id, state.margins))
      this.set({ kind: 'free' })
      this.tell({ kind: 'done', what: 'crop', count: 1 })
    } catch (error) { this.tell({ kind: 'failed', what: 'crop', error }) }
  }

  askDelete(ids: readonly string[]) {
    if (isLocked(this.current) || !ids.length) return
    this.set({ kind: 'delete', ids: [...ids], version: this.store.getVersion() })
  }
  confirmDelete() {
    const state = this.current
    if (state.kind !== 'delete') return
    if (!this.stillValid('delete', state.version)) return
    try {
      this.store.dispatch(deletePages(this.store.state, state.ids))
      this.set({ kind: 'free' })
      this.tell({ kind: 'done', what: 'delete', count: state.ids.length })
    } catch (error) { this.tell({ kind: 'failed', what: 'delete', error }) }
  }

  async openA4() {
    if (isLocked(this.current) || !this.store.state.pages?.length) return
    const run = this.start(), version = this.store.getVersion()
    this.set({ kind: 'a4', step: 'preparing' })
    try {
      const prepared = await this.ports.normalizeA4(this.snapshot())
      if (!this.live(run)) return
      const pdf = await this.ports.loadPreview(new Uint8Array(prepared.source.bytes))
      if (!this.stillValid('a4', version, run)) { await pdf.destroy(); return }
      this.set({ kind: 'a4', step: 'preview', preview: { pdf, prepared, version } })
      this.tell({ kind: 'ready', what: 'a4' })
    } catch (error) {
      if (!this.live(run)) return
      this.set({ kind: 'free' })
      this.tell({ kind: 'failed', what: 'a4', error })
    }
  }
  applyA4() {
    const state = this.current
    if (state.kind !== 'a4' || state.step !== 'preview') return
    const { prepared, version } = state.preview
    if (!this.stillValid('a4', version)) return
    try {
      this.store.dispatch(replacePageDocument(this.store.state, prepared.pages, prepared.source, prepared.overlays))
      this.set({ kind: 'free' })
      this.tell({ kind: 'done', what: 'a4', count: prepared.pages.length })
    } catch (error) { this.tell({ kind: 'failed', what: 'a4', error }) }
  }

  async extract(ids: readonly string[]) {
    if (isLocked(this.current) || !ids.length) return
    // Pending areas (an applied redaction undone in the page manager) never leave, as with the export (Codex r4 1).
    if (this.store.state.redactions?.length) { this.tell({ kind: 'rejected', reason: msg('export.redactionsPending') }); return }
    const chosen = [...ids]
    // Chosen before the check starts: a page gone meanwhile fails here and locks nothing (Codex r5 3).
    let selected: ReturnType<typeof selectDocument>
    try { selected = selectDocument(this.snapshot(), chosen) } catch (error) { this.tell({ kind: 'failed', what: 'extract', error }); return }
    const run = this.start(), version = this.store.getVersion()
    this.set({ kind: 'extract', step: 'checking', ids: chosen, version })
    let messages: readonly Msg[]
    try {
      const review = reviewExtraction(await this.ports.preflight(selected), selected.state.pages)
      if (!this.live(run)) return
      if (review.rejected) { this.set({ kind: 'free' }); this.tell({ kind: 'rejected', reason: review.rejected }); return }
      messages = review.confirm
    } catch {
      if (!this.live(run)) return
      // What is known without the check still counts: the cut areas of the chosen pages (Codex r4 2).
      messages = reviewExtraction(null, selected.state.pages).confirm
    }
    if (messages.length) this.set({ kind: 'extract', step: 'confirm', ids: chosen, version, messages })
    else await this.save(run, chosen, version)
  }
  /** „Trotzdem speichern“ after the check's questions. */
  async confirmExtract() {
    const state = this.current
    if (state.kind !== 'extract' || state.step !== 'confirm') return
    await this.save(this.start(), state.ids, state.version)
  }
  private async save(run: number, ids: readonly string[], version: number) {
    if (!this.stillValid('extract', version)) return
    this.set({ kind: 'extract', step: 'saving', ids, version })
    try {
      const bytes = await this.ports.extract(this.snapshot(), ids)
      if (!this.stillValid('extract', version, run)) return
      this.screen?.download(bytes, ids)
      this.set({ kind: 'free' })
      this.tell({ kind: 'done', what: 'extract', count: ids.length })
    } catch (error) {
      if (!this.live(run)) return
      this.set({ kind: 'free' })
      this.tell({ kind: 'failed', what: 'extract', error })
    }
  }

  /** Pages from a file or a text before page `gap` (0: at the start). One command, refused when the document changed meanwhile. */
  async insert(from: InsertFrom, gap: number): Promise<boolean> {
    if (isLocked(this.current)) return false
    const run = this.start(), version = this.store.getVersion()
    this.set({ kind: 'insert', step: 'working' })
    try {
      const size = insertionPageSize(this.store.state.pages ?? [], gap)
      const made = await this.ports.importPages(from, size)
      if (!this.stillValid('insert', version, run)) return false
      if (!made.pages.length) throw new MessageError(msg('pages.fileNoPages'))
      this.store.dispatch(insertPages(this.store.state, gap, made.pages, made.source, made.overlays, this.ports.originalBytes))
      this.set({ kind: 'free' })
      this.tell({ kind: 'done', what: 'insert', count: made.pages.length, first: made.pages[0].id })
      return true
    } catch (error) {
      if (!this.live(run)) return false
      this.set({ kind: 'free' })
      this.tell({ kind: 'failed', what: 'insert', error })
      return false
    }
  }

  /** Cancel what is open or running (Esc, „Abbrechen“): its answer, if one still comes, is dropped. */
  cancel(via: 'key' | 'button' = 'button') {
    const state = this.current
    if (state.kind === 'free') return
    this.start()
    this.set({ kind: 'free' })
    this.tell({ kind: 'cancelled', what: state.kind, byKey: via === 'key' })
  }
}

