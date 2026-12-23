// Speichern auf dem Gerät (T34.2, framework-free, ADR-004): the list „Zuletzt bearbeitet“, the outcome of automatic and
// manual saving, „Jetzt speichern“, and the answer whether the shown document may be left. What is typed but not yet in
// the document comes from TypedText, which can also commit it; nothing is guessed from blur or input events.
import type { DocumentSwitch, LeaveGuard, LeaveReason } from '../documentSwitch'
import type { PageViewKind } from '../locks'
import type { EditorStore } from '../editorStore'
import { autoSaveStep, NO_AUTO_SAVE, type AutoSave, type AutoSaveEvent } from './autoSave'
import { DraftSaver, saveBeforeLeaving, UnsavedDraftError, type PreviewPort } from './draftSaver'
import type { VaultHandle } from '../vault/vaultDb'
import { draftSizeBytes, numberOf, readDraftList, revisionOf, type DraftRecord, type DraftSummary } from './drafts'

interface OpenDraft { id: string; name: string; createdAt: number; bytes: ArrayBuffer; madeHere?: boolean }

/** The save the person asked for, as long as it concerns the draft it was asked for. */
type ManualSave =
  | { kind: 'none' }
  | { kind: 'saving'; draftId: string }
  /** Shown while the document, the typed text and the „Text ändern“ drafts stay as they were saved (`moment`). */
  | { kind: 'saved'; draftId: string; moment: number }
  /** Until a save begun after it (`at`, counted by `persist`) works: that one covers the same state or a newer one. */
  | { kind: 'failed'; draftId: string; at: number }

/** What went wrong with the list or a save, for the line the person reads. */
export type RecentProblem =
  | 'unavailable' | 'listFailed' | 'saveFailed' | 'saveFailedRetry' | 'keptBeside' | 'storageFull'
  | 'previousNotSaved' | 'newNotSaved' | 'notSaved' | 'notDeleted'

interface DeviceSaveState {
  /** „Zuletzt bearbeitet“, newest first. */
  recent: DraftSummary[]
  /** Stored entries the list leaves out because they do not open; they stay stored. */
  unreadable: number
  /** The first list from the database has arrived (or failed), so an empty list really is empty. */
  loaded: boolean
  problem: RecentProblem | null
  auto: AutoSave
  manual: ManualSave
  /** A save is held back because the pages could not be built (T35): the footer says so instead of an old time. */
  heldForPages: boolean
  /** Changed or typed since the last write, and the write waits for its moment: the line does not say „gespeichert“. */
  pending: boolean
  /** Text in a field that no save covers: the line does not say „gespeichert“ over it, and closing the tab asks. */
  loose: boolean
}

interface DeviceSavePorts {
  /** The open vault; throws VaultClosedError while it is not open (T39.1). `fresh`: the connection failed, open it again. */
  open(fresh?: boolean): Promise<VaultHandle>
  store: Pick<EditorStore, 'state' | 'getVersion' | 'subscribe' | 'canUndo' | 'canRedo' | 'typed'>
  draft(): OpenDraft | null
  /** Asked when the document is left with changes that are not saved: its last save failed, or there is no open vault to save
   *  into (T39.1). True loses the changes. */
  confirmUnsaved(why: 'failed' | 'noVault'): Promise<boolean>
  warn(problem: unknown, kind: RecentProblem): void
  /** What the viewer shows of the pages (T35.2). A page state that was never shown is not saved: if its pages cannot be
   *  built, „Zuletzt bearbeitet“ keeps the last state that could, so the entry still opens. Saved once the pages show;
   *  leaving the document waits while they are still being built. */
  pages?: { view(): PageViewKind; subscribe(listener: () => void): () => void }
  /** Whether the vault is open (T39.1). While it is not, nothing is saved and the list is empty; nothing counts as a failure. */
  vault: { isOpen(): boolean; subscribe(listener: () => void): () => void
    /** The vault this browser holds, also while locked (null: none, or reset). What was saved into it stays there. */
    id?(): string | null }
  /** Another tab had saved the open draft since: this tab's state was saved as a new entry, which the document now is. */
  moved?(draft: OpenDraft, id: string): void
  /** The page is put away or left (`visibilitychange` to hidden, `pagehide`): a phone may end the tab without another word. */
  hidden?(listener: () => void): () => void
  /** Told whenever it changes whether closing the tab now would lose something (`beforeunload`, Claude 3). */
  unsaved?(unsaved: boolean): void
  /** Open paragraph drafts of „Text ändern“ (ADR-006): no edit, but typed work that is saved beside the document. */
  sourceDrafts?: { current(): Readonly<Record<string, string>> | undefined
    /** Text in a field there that no save covers (a fragment typed and not taken yet). */
    loose?(): boolean
    subscribe(listener: () => void): () => void }
  /** The shown document's first page, for the picture in „Zuletzt bearbeitet“. */
  preview?: PreviewPort['source']
}

/** No document; nothing to save; all of it in the vault; being written; only in this tab. */
export type Standing = 'none' | 'unchanged' | 'saved' | 'saving' | 'kept'

const NO_DRAFTS: Readonly<Record<string, string>> = {}
const draftCount = (drafts: Readonly<Record<string, string>> | undefined) => Object.keys(drafts ?? NO_DRAFTS).length

const NO_MANUAL: ManualSave = { kind: 'none' }

/** The browser's storage for this site is full: deleting older drafts helps, trying again does not (Gemini 5). */
const storageFull = (problem: unknown) => problem instanceof Error && problem.name === 'QuotaExceededError'
const WRITES: readonly RecentProblem[] = ['saveFailed', 'saveFailedRetry', 'previousNotSaved', 'newNotSaved', 'notSaved']

function draftSummary(record: DraftRecord): DraftSummary {
  return {
    id: record.id, name: record.name, createdAt: record.createdAt, updatedAt: record.updatedAt,
    sizeBytes: draftSizeBytes(record), overlayCount: record.overlays.length, pageCount: record.pages?.length, revision: revisionOf(record),
    ...(numberOf(record) === undefined ? {} : { number: numberOf(record) }),
  }
}

/** The manual save as far as it concerns the shown draft. */
export const manualFor = (manual: ManualSave, draftId: string | null): ManualSave =>
  manual.kind !== 'none' && manual.draftId === draftId ? manual : NO_MANUAL

export class DeviceSave implements LeaveGuard {
  readonly saver: DraftSaver
  state: DeviceSaveState = { recent: [], unreadable: 0, loaded: false, problem: null, auto: NO_AUTO_SAVE, manual: NO_MANUAL, heldForPages: false, pending: false, loose: false }
  /** Rises with every manual save and every pause: an answer for an older one no longer counts. */
  private request = 0
  /** A save was left out while the pages were not shown: it follows once they are. */
  private waitingForPages = false
  private listeners = new Set<() => void>()
  private version = 0
  /** Counts the automatic and manual writes begun. */
  private persists = 0
  /** The last state written into the vault, and which vault: closing the tab after locking loses nothing of it. */
  private saved: { draft: OpenDraft; moment: number; vault: string | null } | null = null
  /** Rises with every change that asks for a save: a write that began before the last one does not end `pending`. */
  private asked = 0
  /** The „Text ändern“ drafts last seen, and how often they changed: part of the moment a save describes. */
  private sourceDrafts: Readonly<Record<string, string>> | undefined
  private sourceVersion = 0
  /** They changed since this document was opened: a reason to write, like an edit. */
  private sourceChanged = false
  /** What `unsaved` was last told. */
  private told = false
  private readonly ports: DeviceSavePorts
  /** The picture of an entry not in the list yet. */
  private picture: { id: string; image: string } | null = null
  private wasOpen: boolean

  constructor(ports: DeviceSavePorts) {
    this.ports = ports
    this.wasOpen = this.vaultOpen()
    const { store } = ports
    // What is typed is saved as typed, without ending the typing: the field and its focus stay (Claude 1, Codex 1, Gemini 1).
    this.sourceDrafts = ports.sourceDrafts?.current()
    const preview = ports.preview
    this.saver = new DraftSaver(ports.open, () => store.typed.apply(store.state), ports.draft,
      () => this.moment(), ports.moved, () => ({ sourceDrafts: ports.sourceDrafts?.current() }),
      preview ? { source: preview, stored: (id, image) => this.pictured(id, image) } : null)
  }

  /** What a save describes: the document, the typed text and the „Text ändern“ drafts. Each only rises, so does the sum. */
  private moment() {
    const { store } = this.ports
    return store.getVersion() + store.typed.getVersion() + this.sourceVersion
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getVersion = (): number => this.version

  private set(next: Partial<DeviceSaveState>) {
    this.state = { ...this.state, ...next }
    this.version += 1
    this.listeners.forEach(listener => listener())
  }

  private autoStep(event: AutoSaveEvent) {
    const auto = autoSaveStep(this.state.auto, event)
    if (auto !== this.state.auto) this.set({ auto })
  }

  /** Follows the document: every change and typed text is saved soon, typed text ends „Gespeichert“, Dokument wechseln pauses, and
   *  leaving asks this holder. Loads the list once. Returns how to let go. */
  connect(documents: DocumentSwitch): () => void {
    const { store } = this.ports
    const stops = [
      store.subscribe(() => this.storeChanged()),
      store.typed.subscribe(() => { if (store.typed.current.size) this.outdated(); this.saveSoon() }),
      this.ports.pages?.subscribe(() => this.pagesChanged()) ?? (() => undefined),
      this.ports.vault.subscribe(() => this.vaultChanged()),
      this.ports.sourceDrafts?.subscribe(() => this.sourceDraftsChanged()) ?? (() => undefined),
      this.ports.hidden?.(() => this.flush()) ?? (() => undefined),
      this.subscribe(() => this.review()), store.subscribe(() => this.review()), store.typed.subscribe(() => this.review()),
      // Also without a vault, where no save follows a change (Codex 5, Gemini 4).
      this.ports.sourceDrafts?.subscribe(() => this.review()) ?? (() => undefined),
      this.ports.vault.subscribe(() => this.review()),
      documents.onDocument(() => this.review()),
      documents.onDocument(() => this.tookOver()),
      documents.guard(this),
    ]
    void this.load()
    this.review()
    return () => {
      stops.forEach(stop => stop())
      if (this.told) { this.told = false; this.ports.unsaved?.(false) }
      this.saver.stop()
    }
  }

  /** What waited for the old document is dropped; the new one is saved soon, so a new file joins „Zuletzt bearbeitet“.
   *  A draft opened unchanged stays as stored: opening alone writes nothing another tab could take for a change. */
  private tookOver() {
    this.sourceDrafts = this.ports.sourceDrafts?.current()
    this.sourceChanged = false
    this.pause()
    this.saveSoon()
  }

  private vaultOpen() { return this.ports.vault.isOpen() }
  private vaultId() { return this.ports.vault.id?.() ?? null }

  /** Opened: the list is read and the shown document saved. Locked or reset: what waited is dropped and the list is empty,
   *  because its names are sealed too. */
  private vaultChanged() {
    const open = this.vaultOpen()
    if (open === this.wasOpen) return
    this.wasOpen = open
    if (open) {
      void this.load()
      this.saveSoon()
    } else {
      this.saver.pause()
      this.saver.forget()
      this.picture = null
      this.waitingForPages = false
      this.set({ recent: [], unreadable: 0, loaded: true, problem: null, auto: NO_AUTO_SAVE, manual: NO_MANUAL, heldForPages: false, pending: false })
    }
  }

  private saveSoon() {
    // Persistence must never break editing (e.g. private browsing). Without an open vault nothing is saved (T39.1).
    if (!this.vaultOpen() || !this.ports.draft()) return
    this.asked += 1
    if (!this.state.pending) this.set({ pending: true })
    this.saver.saveSoon(() => void this.persist().catch(problem => this.report(problem, 'saveFailed')))
  }

  /** Whether closing the tab now would lose something: changes without an open vault (a scan made here even unchanged), a save
   *  that waits or runs, or the last one failed (Claude 3). */
  get unsaved(): boolean {
    const draft = this.ports.draft()
    if (!draft) return false
    if (this.state.loose) return true
    const { store } = this.ports, { auto, manual } = this.state
    if (!this.vaultOpen()) {
      // Saved before the vault was locked, and nothing since: it is all in the vault (Gemini 8.3).
      const saved = this.saved
      if (saved && saved.draft === draft && saved.moment === this.moment() && saved.vault !== null && saved.vault === this.vaultId()) return false
      return store.canUndo || store.canRedo || store.typed.current.size > 0 || draftCount(this.ports.sourceDrafts?.current()) > 0 || !!draft.madeHere
    }
    return this.state.pending || this.state.heldForPages || manual.kind === 'saving' || manual.kind === 'failed' || auto.kind === 'failed'
  }

  /** Where the changes of the shown document are, in one word. */
  get standing(): Standing {
    if (!this.ports.draft()) return 'none'
    const { auto, manual, pending, heldForPages, loose } = this.state
    if (!this.unsaved) return this.vaultOpen() || (this.saved?.draft === this.ports.draft() && this.saved?.vault !== null && this.saved?.vault === this.vaultId()) ? 'saved' : 'unchanged'
    return this.vaultOpen() && (pending || manual.kind === 'saving') && !loose && !heldForPages && this.pagesShown() && auto.kind !== 'failed' && manual.kind !== 'failed'
      ? 'saving' : 'kept'
  }

  private review() {
    const unsaved = this.unsaved
    if (unsaved === this.told) return
    this.told = unsaved
    this.ports.unsaved?.(unsaved)
  }

  /** The page goes out of sight: a save that waits for its pause is written now, with what is typed (Claude 2, Codex 1,
   *  Gemini 1). Only into the open vault and only a page state that is shown; best effort, the browser may end it meanwhile. */
  flush() {
    if (!this.vaultOpen() || !this.ports.draft() || !this.pagesShown()) return
    if (!this.state.pending && !this.saver.waiting) return
    void this.persist().catch(problem => this.report(problem, 'saveFailed'))
  }

  /** The write that began at `asked` is over: nothing newer waits, so the line may speak of it. */
  private settled(asked: number) {
    if (asked === this.asked && this.state.pending) this.set({ pending: false })
  }

  private pagesShown() { return (this.ports.pages?.view() ?? 'shown') === 'shown' }

  /** Resolves once the pages are no longer being built: shown (then saved) or failed (then the last good save stays). */
  private pagesBuilt(): Promise<void> {
    const pages = this.ports.pages
    if (!pages || pages.view() !== 'building') return Promise.resolve()
    return new Promise(done => {
      const stop = pages.subscribe(() => { if (pages.view() !== 'building') { stop(); done() } })
    })
  }

  private pagesChanged() {
    const failed = this.ports.pages?.view() === 'failed'
    if (this.state.heldForPages && !failed) this.set({ heldForPages: false })
    // A save that waited for a rebuild that failed is held back from now on, as if it had found the pages failed (Codex r5 5).
    else if (this.waitingForPages && failed && !this.state.heldForPages) this.set({ heldForPages: true })
    if (this.waitingForPages && this.pagesShown()) { this.waitingForPages = false; this.saveSoon() }
  }

  private storeChanged() {
    if (this.state.manual.kind === 'saved' && this.state.manual.moment !== this.moment()) this.outdated()
    this.saveSoon()
  }

  private sourceDraftsChanged() {
    const loose = this.ports.sourceDrafts?.loose?.() ?? false
    if (loose !== this.state.loose) this.set({ loose })
    const now = this.ports.sourceDrafts?.current()
    if (now === this.sourceDrafts || (!draftCount(now) && !draftCount(this.sourceDrafts))) { this.sourceDrafts = now; return }
    this.sourceDrafts = now
    this.sourceVersion += 1
    this.sourceChanged = true
    this.outdated()
    this.saveSoon()
  }

  /** „Gespeichert“ no longer describes what is on screen. */
  private outdated() {
    if (this.state.manual.kind === 'saved') this.set({ manual: NO_MANUAL })
  }

  async load(): Promise<void> {
    if (!this.vaultOpen()) {
      if (!this.state.loaded || this.state.recent.length || this.state.unreadable) this.set({ recent: [], unreadable: 0, loaded: true })
      return
    }
    try {
      const { drafts: recent, unreadable } = await this.saver.queue(open => readDraftList(open))
      // Locked or reset while the list was read: its names stay sealed (Gemini 15).
      if (this.vaultOpen()) this.set({ recent, unreadable })
    } catch (problem) {
      if (this.vaultOpen()) this.report(problem, 'unavailable')
    } finally {
      if (!this.state.loaded) this.set({ loaded: true })
    }
  }

  /** Saves still waiting for the shown draft will not happen anymore, and its outcome is forgotten. */
  pause() {
    this.request += 1
    this.waitingForPages = false
    if (this.state.heldForPages) this.set({ heldForPages: false })
    this.saver.pause()
    if (this.state.auto !== NO_AUTO_SAVE || this.state.manual !== NO_MANUAL || this.state.pending) this.set({ auto: NO_AUTO_SAVE, manual: NO_MANUAL, pending: false })
  }

  report(problem: unknown, kind: RecentProblem) {
    const said = WRITES.includes(kind) && storageFull(problem) ? 'storageFull' : kind
    this.ports.warn(problem, said)
    this.set({ problem: said })
  }

  /** The entry keeps its number and picture: a later save of a draft does not know them. */
  remember(record: DraftRecord) {
    const before = this.state.recent.find(item => item.id === record.id), made = draftSummary(record)
    const early = this.picture?.id === record.id ? this.picture.image : undefined
    this.picture = null
    const summary: DraftSummary = { ...made, number: made.number ?? before?.number, preview: early ?? before?.preview }
    if (summary.number === undefined) delete summary.number
    if (summary.preview === undefined) delete summary.preview
    this.set({ recent: [summary, ...this.state.recent.filter(item => item.id !== summary.id)].sort((a, b) => b.updatedAt - a.updatedAt), problem: null })
  }

  /** A new picture of the first page lies stored for this entry. */
  private pictured(id: string, image: string) {
    if (!this.vaultOpen()) return
    // Drawn before the save that made the entry was taken into the list: it waits for it.
    if (!this.state.recent.some(item => item.id === id)) { this.picture = { id, image }; return }
    this.set({ recent: this.state.recent.map(item => item.id === id ? { ...item, preview: image } : item) })
  }

  /** An entry is gone; a save that found the storage full tries again in the room it left. */
  forget(id: string) {
    this.set({ recent: this.state.recent.filter(item => item.id !== id), problem: null })
    if (this.state.auto.kind === 'failed' && this.state.auto.full) this.saveSoon()
  }

  /** The automatic write of the shown draft. Throws when it fails; the outcome line says so either way. Null while the pages
   *  are not shown (T35.2): the last save that had its pages stays. */
  async persist(): Promise<DraftRecord | null> {
    const started = ++this.persists
    if (!this.vaultOpen()) return null
    if (!this.pagesShown()) {
      this.waitingForPages = true
      if (this.ports.pages?.view() === 'failed' && !this.state.heldForPages) this.set({ heldForPages: true })
      return null
    }
    // The pages show again, even without a word from them (Gemini 8.2).
    if (this.state.heldForPages) this.set({ heldForPages: false })
    const draftId = this.ports.draft()?.id, asked = this.asked
    // Opening starts with an empty history: anything in it is a change the person made since, and so is text being typed.
    const { store } = this.ports
    const changed = store.canUndo || store.canRedo || store.typed.current.size > 0 || this.sourceChanged
    const shown = this.ports.draft(), moment = this.moment(), vault = this.vaultId()
    let record: DraftRecord | null
    try {
      record = await this.saver.save({ unchanged: !changed })
    } catch (problem) {
      if (draftId) this.autoStep({ type: 'failed', draftId, full: storageFull(problem) })
      this.settled(asked)
      throw problem
    }
    this.settled(asked)
    if (record && this.vaultOpen()) {
      if (shown) this.saved = { draft: shown, moment, vault }
      // A failed manual save is covered by this one, begun after it (Codex 7, Gemini 8.1).
      const { manual } = this.state
      if (manual.kind === 'failed' && manual.draftId === draftId && started > manual.at) this.set({ manual: NO_MANUAL })
      this.remember(record)
      this.autoStep({ type: 'saved', draftId: record.id, changed })
      if (draftId && record.id !== draftId) this.report(new Error('changed in another tab'), 'keptBeside')
    }
    return record
  }

  /** „Jetzt speichern“ and Strg+S: what is being typed is committed first and saved with the rest. */
  async saveNow(): Promise<void> {
    const draft = this.ports.draft()
    if (!draft || !this.vaultOpen() || manualFor(this.state.manual, draft.id).kind === 'saving') return
    const { store } = this.ports
    store.typed.commitAll()
    const request = ++this.request, generation = this.saver.generation, moment = this.moment()
    const current = () => request === this.request && this.ports.draft()?.id === draft.id && this.saver.generation === generation
    this.set({ manual: { kind: 'saving', draftId: draft.id } })
    // The number `persist` gives the save it begins now.
    const at = this.persists + 1
    try {
      const record = await this.persist()
      if (!current()) return
      // Anything changed meanwhile, a „Text ändern“ draft too, is not what was saved (Codex 8).
      const unchanged = this.moment() === moment && store.typed.current.size === 0
      this.set({ manual: record && unchanged ? { kind: 'saved', draftId: draft.id, moment } : NO_MANUAL })
    } catch (problem) {
      if (!current()) return
      this.report(problem, 'saveFailedRetry')
      this.set({ manual: { kind: 'failed', draftId: draft.id, at } })
    }
  }

  /** The list for the menu: the shown draft is saved first, so it stands there as it is now. A save that fails (a full storage)
   *  does not keep the list from being read: deleting older entries is the way out (Gemini 5). */
  async refresh(): Promise<void> {
    if (!this.vaultOpen()) return
    let unsaved: unknown = null
    try {
      await this.persist()
    } catch (problem) {
      unsaved = problem ?? new Error('not saved')
    }
    try {
      const { drafts: recent, unreadable } = await this.saver.queue(open => readDraftList(open))
      if (!this.vaultOpen()) return
      this.set({ recent, unreadable, problem: null })
    } catch (problem) {
      this.report(problem, 'listFailed')
      return
    }
    if (unsaved) this.report(unsaved, 'saveFailed')
  }

  /** Dokument wechseln: the shown draft is saved first, with what is being typed. If that fails, only the person can decide to
   *  lose the changes. A draft being deleted is gone anyway. */
  async mayLeave(why: LeaveReason): Promise<boolean> {
    if (why === 'delete') return true
    this.ports.store.typed.commitAll()
    if (!this.vaultOpen()) return this.leaveUnsaved('noVault')
    await this.pagesBuilt()
    let record: DraftRecord | null = null, discarded = false
    try {
      await saveBeforeLeaving(async () => { record = await this.persist() }, problem => {
        this.report(problem, 'previousNotSaved')
        discarded = true
        return this.ports.confirmUnsaved('failed')
      })
    } catch (problem) {
      if (problem instanceof UnsavedDraftError) return false
      throw problem
    }
    if (record || discarded) return true
    // Nothing was written: the vault was locked or reset (another tab) while leaving waited (Codex review 4), or the pages could
    // not be built, so the last good save stays and what came after it would be lost (Codex review 5).
    return this.leaveUnsaved(this.vaultOpen() ? 'failed' : 'noVault')
  }

  /** Another tab takes this PDF over („Hier übernehmen“): what is here is saved without asking anyone, since the person is
   *  in the other tab. False: it could not be saved, so it stays here and the other tab says so. */
  async handOver(): Promise<boolean> {
    if (!this.ports.draft()) return true
    // Typed into a field that no save covers: closing here would lose it.
    if (this.state.loose) return false
    const { store } = this.ports
    store.typed.commitAll()
    const changed = () => store.canUndo || store.canRedo || !!this.ports.draft()?.madeHere || this.sourceChanged
    if (!this.vaultOpen()) return !changed()
    // Whatever comes in while it is written is written too; a document that keeps changing stays here.
    for (let round = 0; round < 3; round += 1) {
      const moment = this.moment()
      await this.pagesBuilt()
      try {
        if (await this.persist() === null && changed()) return false
      } catch (problem) {
        this.report(problem, 'previousNotSaved')
        return false
      }
      store.typed.commitAll()
      if (this.moment() === moment) return true
    }
    return false
  }

  /** Leaving with changes that are not saved: only the person can decide to lose them. */
  private async leaveUnsaved(why: 'failed' | 'noVault'): Promise<boolean> {
    const draft = this.ports.draft()
    // „Text ändern“ asks about its drafts itself, but not while they wait without it (after a display error). Those agreed to go are none.
    const drafts = this.sourceChanged && draftCount(this.ports.sourceDrafts?.current()) > 0
    // A PDF made here (a scan) is lost entirely, even without edits (Gemini review 2).
    const changed = this.ports.store.canUndo || this.ports.store.canRedo || !!draft?.madeHere || drafts
    return !changed || !draft || this.ports.confirmUnsaved(why)
  }
}
