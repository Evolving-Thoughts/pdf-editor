// Saving the open draft (framework-free, ADR-004). Vault work runs strictly in turn,
// so delete-after-autosave and document switches stay deterministic even with a save in flight.
// Each step asks for the vault again: it may have been locked or reset since the last one (T39.1).
import { copyEditorState, createId, type EditorState } from '../model'
import { deleteDraft, DraftConflictError, loadDraft, readPreview, revisionOf, saveDraft, savePreview, type DraftRecord, type DraftRevision } from './drafts'

/** What a draft keeps beside the document state: open „Text ändern“ drafts, which are no edit (ADR-006). */
type Aside = Pick<DraftRecord, 'sourceDrafts'>
import { VaultChangedError, type VaultHandle } from '../vault/vaultDb'
import { lostConnection } from '../vault/vault'

/** The picture of the shown document's first page for „Zuletzt bearbeitet“. */
export interface PreviewPort {
  /** The first page as the shown document has it now: `key` names what it shows, `make` draws it (a data URL, null: none). */
  source(): { key: string; make(): Promise<string | null> } | null
  /** A new picture lies stored for this draft. */
  stored(id: string, image: string): void
}

const SAVE_DELAY_MS = 500
/** Typing on and on still saves this often: a pause may never come before the phone puts the tab away. */
const SAVE_AT_LEAST_EVERY_MS = 3000

interface OpenDraft { id: string; name: string; createdAt: number; bytes: ArrayBuffer }

/** One state of one draft: the same moment needs only one write. */
interface Moment { draft: OpenDraft; version: number; generation: number }

/** The last write the saver started, so asking again for the same moment waits for it instead of writing twice. */
type LastWrite =
  | { kind: 'none' }
  | { kind: 'writing'; moment: Moment; done: Promise<DraftRecord | null> }
  | { kind: 'written'; moment: Moment; record: DraftRecord | null }

const sameMoment = (a: Moment, b: Moment) => a.draft === b.draft && a.version === b.version && a.generation === b.generation

/** The user chose to keep the document that could not be saved. */
export class UnsavedDraftError extends Error {}

/** Leaving a document saves it first. If that fails, only the user can decide to lose the changes. */
export async function saveBeforeLeaving(save: () => Promise<unknown>, discard: (problem: unknown) => boolean | Promise<boolean>) {
  try {
    await save()
  } catch (problem) {
    if (!await discard(problem)) throw new UnsavedDraftError()
  }
}

/** Only drafts that are there: an empty list is stored as none. */
const asideOf = ({ sourceDrafts }: Aside): Aside => sourceDrafts && Object.keys(sourceDrafts).length ? { sourceDrafts: { ...sourceDrafts } } : {}

export class DraftSaver {
  private tail: Promise<unknown> = Promise.resolve()
  private timer: ReturnType<typeof setTimeout> | null = null
  /** When the save asked for first since the last one is due at the latest. */
  private dueAt: number | null = null
  private open: (fresh?: boolean) => Promise<VaultHandle>
  private state: () => EditorState
  private draft: () => OpenDraft | null
  private version: () => number
  private aside: () => Aside
  private last: LastWrite = { kind: 'none' }
  /** Counts the writes begun, and the last of them. */
  private started = 0
  private newest: Promise<DraftRecord | null> = Promise.resolve(null)
  /** The stored state of each draft as this tab last read or wrote it: a save never writes over another tab's newer one. */
  private readonly revisions = new Map<string, DraftRevision>()
  /** The draft as this tab opened it, until it writes it: opening alone writes nothing, so another tab working on the same
   *  draft does not find it changed. Only the shown draft's, because it holds the whole decrypted PDF (Codex 4); dropped on a
   *  switch, a lock and a reset. */
  private readonly opened = new Map<string, DraftRecord>()
  /** Drafts opened and not written since, also once their record is dropped (a lock): unchanged, they are not written. */
  private readonly untouched = new Set<string>()
  /** Rises with every lock and reset: a read begun before one keeps nothing. */
  private forgotten = 0
  /** A save found the draft changed in another tab: this tab's state went into a new entry, and the open draft goes on there. */
  private moved: (draft: OpenDraft, id: string) => void
  /** Rises with every pause: a save from before it no longer counts. */
  generation = 0
  private readonly preview: PreviewPort | null
  /** What the stored picture of each draft shows, as far as this tab knows, and the pictures being made. */
  private readonly previewed = new Map<string, string>()
  private readonly previewing = new Map<string, string>()

  constructor(open: (fresh?: boolean) => Promise<VaultHandle>, state: () => EditorState, draft: () => OpenDraft | null, version: () => number,
    moved: (draft: OpenDraft, id: string) => void = (draft, id) => { draft.id = id }, aside: () => Aside = () => ({}), preview: PreviewPort | null = null) {
    this.open = open
    this.preview = preview
    this.aside = aside
    this.state = state
    this.draft = draft
    this.version = version
    this.moved = moved
  }

  /** Reads a draft to open it, and remembers which stored state it is. */
  load(id: string): Promise<DraftRecord | null> {
    const forgotten = this.forgotten
    return this.queue(async vault => {
      const record = await loadDraft(vault, id)
      // Locked or reset while it was read: nothing decrypted is kept (Codex 6, Gemini 3); the opening does not show it.
      if (forgotten !== this.forgotten) return record
      const revision = record && revisionOf(record)
      if (revision) this.revisions.set(id, revision)
      this.opened.clear()
      if (record) { this.opened.set(id, record); this.untouched.add(id) }
      return record
    })
  }

  /** Deletes a draft, but only the stored state the person decided on: `'own'` for the open draft, as this tab last read or
   *  wrote it when its turn comes (a save in flight counts), otherwise the state the list showed. A draft another tab saved
   *  since stays: `DraftConflictError` (Codex review 4). */
  remove(id: string, expected: 'own' | DraftRevision | undefined): Promise<void> {
    return this.queue(async vault => {
      await deleteDraft(vault, id, expected === 'own' ? this.revisions.get(id) : expected)
      this.revisions.delete(id)
      this.opened.delete(id)
      this.untouched.delete(id)
      this.previewed.delete(id)
    })
  }

  /** Runs after everything queued so far. A failure reaches only this caller. Other work may change
   * what is stored, so the next save writes again. */
  queue<T>(work: (vault: VaultHandle) => Promise<T>): Promise<T> {
    this.last = { kind: 'none' }
    return this.enqueue(work)
  }

  private enqueue<T>(work: (vault: VaultHandle) => Promise<T>): Promise<T> {
    const queued = this.tail.then(async () => {
      try {
        return await work(await this.open())
      } catch (problem) {
        // The connection was closed or lost (a phone suspending the tab): once more with a connection opened again. A failed
        // transaction wrote nothing, so trying again writes nothing twice (Claude 4, Codex 13, Gemini 6).
        if (!lostConnection(problem) && !(problem instanceof VaultChangedError)) throw problem
        return work(await this.open(true))
      }
    })
    this.tail = queued.catch(() => undefined)
    return queued
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.dueAt = null
  }

  /** Saves still waiting for the current draft will not happen anymore. Another draft shown now: the one opened before is let go. */
  pause() {
    this.generation += 1
    this.clearTimer()
    const shown = this.draft()?.id
    for (const id of this.opened.keys()) if (id !== shown) this.opened.delete(id)
  }

  /** The vault was locked or reset: nothing decrypted stays here. */
  forget() {
    this.forgotten += 1
    this.opened.clear()
    this.previewed.clear()
  }

  /** Stores a picture of the shown draft's first page when the stored one shows something else or there is none. Beside the
   *  draft, not in it: no new state of the draft, so another tab working on it finds nothing changed. Never fails a save. */
  private previewSoon(id: string) {
    const source = this.preview && this.draft()?.id === id ? this.preview.source() : null
    if (!source || this.previewed.get(id) === source.key || this.previewing.get(id) === source.key) return
    const port = this.preview!, forgotten = this.forgotten
    this.previewing.set(id, source.key)
    void (async () => {
      const stored = await this.enqueue(vault => readPreview(vault, id))
      if (stored?.key !== source.key) {
        const image = await source.make()
        // Locked or reset meanwhile: what was drawn is not stored.
        if (!image || forgotten !== this.forgotten) return
        if (!await this.enqueue(vault => savePreview(vault, id, { key: source.key, image }))) return
        port.stored(id, image)
      }
      if (forgotten === this.forgotten) this.previewed.set(id, source.key)
    })().catch(problem => console.warn('No picture of the first page', problem))
      .finally(() => { if (this.previewing.get(id) === source.key) this.previewing.delete(id) })
  }

  /** Describes this moment, even if editing goes on while the write waits. Null when nothing was saved.
   * A moment already written, or being written, is not written again (autosave and „Entwurf jetzt speichern“).
   * `unchanged`: nothing was changed since opening; a draft this tab opened stays as it is stored. */
  async save({ unchanged = false }: { unchanged?: boolean } = {}): Promise<DraftRecord | null> {
    this.clearTimer()
    const draft = this.draft()
    if (!draft) return null
    const stored = this.opened.get(draft.id)
    if (unchanged && this.last.kind === 'none') {
      if (stored) { this.previewSoon(draft.id); return stored }
      if (this.untouched.has(draft.id)) return null
    }
    const moment: Moment = { draft, version: this.version(), generation: this.generation }
    const last = this.last
    if (last.kind === 'written' && sameMoment(last.moment, moment)) return last.record
    const snapshot = { ...copyEditorState(this.state()), ...asideOf(this.aside()) }
    if (last.kind === 'writing' && sameMoment(last.moment, moment)) {
      const started = this.started
      // Tried again only while no newer write began: one queued behind it would be overwritten (Codex 3). That newer write
      // covers this moment and more, so its outcome is the answer.
      return last.done.catch(() => started === this.started ? this.write(moment, snapshot) : this.newest)
    }
    return this.write(moment, snapshot)
  }

  private write(moment: Moment, snapshot: EditorState & Aside): Promise<DraftRecord | null> {
    this.started += 1
    const { draft, generation } = moment
    const done = this.enqueue(async vault => {
      if (generation !== this.generation) return null
      const record = { id: draft.id, name: draft.name, createdAt: draft.createdAt, pdfBytes: draft.bytes, ...snapshot }
      let saved: DraftRecord
      try {
        saved = await saveDraft(vault, record, { expected: this.revisions.get(draft.id) })
      } catch (problem) {
        if (!(problem instanceof DraftConflictError)) throw problem
        // Both versions stay: the other tab's in its entry, this one's beside it as a new entry (Codex review 1).
        saved = await saveDraft(vault, { ...record, id: createId() }, { onlyNew: true })
        this.moved(draft, saved.id)
      }
      const revision = revisionOf(saved)
      if (revision) this.revisions.set(saved.id, revision)
      this.opened.delete(draft.id)
      this.untouched.delete(draft.id)
      return saved
    })
    this.last = { kind: 'writing', moment, done }
    this.newest = done
    done.then(
      record => {
        if (this.last.kind === 'writing' && this.last.done === done) this.last = { kind: 'written', moment, record }
        if (record) this.previewSoon(record.id)
      },
      () => { if (this.last.kind === 'writing' && this.last.done === done) this.last = { kind: 'none' } },
    )
    return done
  }

  /** Gestures like dragging or typing end up as one save, after a short pause or at the latest a few seconds after the first. */
  saveSoon(save: () => void) {
    const now = Date.now(), dueAt = this.dueAt ?? now + SAVE_AT_LEAST_EVERY_MS
    this.clearTimer()
    this.dueAt = dueAt
    this.timer = setTimeout(() => {
      this.timer = null
      this.dueAt = null
      save()
    }, Math.max(0, Math.min(SAVE_DELAY_MS, dueAt - now)))
  }

  /** Whether a save waits for its moment. */
  get waiting(): boolean { return this.timer !== null }

  stop() {
    this.clearTimer()
  }
}
