// „Folie abheben“: a pure view of the original under the foil (framework-free, ADR-004).
// One explicit state instead of loose flags; nothing here edits the document.
import type { DocumentPage } from './pages'
import type { DocumentSwitch } from './documentSwitch'
import type { PdfHandle } from './pdf/loadPdf'
import { msg, type Msg } from '../i18n'

/** The original of pages whose text was changed, as a document of its own. */
export interface OriginalPages {
  handle: PdfHandle
  /** Page id → 1-based page number in `handle`. */
  pageNumber: ReadonlyMap<string, number>
}

export type LiftState =
  | { kind: 'laid' }
  /** Edits are hidden; the original of changed pages is still being prepared. */
  | { kind: 'lifting' }
  /** `original` is null when no text was changed, or when it could not be prepared (`problem`). */
  | { kind: 'lifted'; original: OriginalPages | null; problem: Msg | null }

export const isLifted = (state: LiftState) => state.kind !== 'laid'

export class FoilLift {
  state: LiftState = { kind: 'laid' }
  private prepare: (pages: DocumentPage[]) => Promise<PdfHandle>
  private listeners = new Set<() => void>()
  private version = 0
  /** Prepared for exactly this page set of this document; kept while landed. */
  private cached: { pages: readonly DocumentPage[]; document: unknown; original: OriginalPages } | null = null
  /** Bumped by every new preparation and by reset: an older answer no longer counts. */
  private run = 0

  /** `prepare` composes the given pages into a document to look at. With `documents`, Dokument wechseln resets it. */
  constructor(prepare: (pages: DocumentPage[]) => Promise<PdfHandle>, documents?: Pick<DocumentSwitch, 'onDocument'>) {
    this.prepare = prepare
    documents?.onDocument(() => this.reset())
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getVersion = (): number => this.version

  private set(state: LiftState) {
    this.state = state
    this.version += 1
    this.listeners.forEach(listener => listener())
  }

  lift(pages: readonly DocumentPage[] | undefined, document: unknown) {
    if (this.state.kind !== 'laid') return
    const changed = (pages ?? []).filter(page => page.revisionOf)
    if (!changed.length) {
      this.set({ kind: 'lifted', original: null, problem: null })
      return
    }
    const cached = this.cached
    if (cached && cached.pages === pages && cached.document === document) {
      this.set({ kind: 'lifted', original: cached.original, problem: null })
      return
    }
    this.release()
    const run = ++this.run
    this.set({ kind: 'lifting' })
    const origins = changed.map(page => ({ ...page, sourceId: page.revisionOf!, revisionOf: undefined }))
    this.prepare(origins).then(handle => {
      if (run !== this.run) {
        void handle.destroy()
        return
      }
      const original = { handle, pageNumber: new Map(changed.map((page, index) => [page.id, index + 1])) }
      this.cached = { pages: pages!, document, original }
      if (this.state.kind === 'lifting') this.set({ kind: 'lifted', original, problem: null })
    }, () => {
      if (run === this.run && this.state.kind === 'lifting')
        this.set({ kind: 'lifted', original: null, problem: msg('pages.liftFailed') })
    })
  }

  private release() {
    void this.cached?.original.handle.destroy()
    this.cached = null
  }

  land() {
    if (this.state.kind !== 'laid') this.set({ kind: 'laid' })
  }

  /** Another document was opened or this one closed: back on the foil, and nothing prepared counts any more. */
  reset() {
    this.run += 1
    this.release()
    this.land()
  }
}
