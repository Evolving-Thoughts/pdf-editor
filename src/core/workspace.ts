// The Arbeitsplatz: every session of the editor, made once and wired to the document session (ADR-004). The screen makes one
// workspace, subscribes to its parts and lets it go with `dispose()`. Browser and worker access come in through the ports.
import { DocumentSession, type LoadPdf } from './documentSession'
import { EditorMode, type ModePorts } from './editorMode'
import { EditorStore } from './editorStore'
import { EditorViews } from './editorViews'
import { FoilLift, isLifted } from './foilLift'
import type { EditorState } from './model'
import { PageObjects } from './objectActions'
import { PagesSession, type PagesPorts } from './pagesSession'
import { PendingRedactions } from './pendingRedactions'
import { isSecure } from './pdf/documentOutput'
import type { PdfHandle } from './pdf/loadPdf'
import { composePages } from './pdf/pageOperations'
import type { PreparedRedaction } from './pdf/redactDocument'
import type { RedactionStep } from './redactionRun'
import { SearchSession, type SearchPorts } from './searchSession'
import { SourceTextSession } from './sourceText/session'
import { Viewport } from './viewport'
import { MessageError, msg, type Msg } from '../i18n'

/** What the editor mode asks of the screen; the rest of its ports the workspace answers itself. */
export interface ModeScreen<Held> extends Pick<ModePorts<Held>, 'select' | 'savedSignature' | 'pickImage' | 'settings' | 'now'> {
  /** The text selected before „Ausfüllen“ takes the text layer away (T28.1), measured at the zoom now. */
  holdTextSelection(zoom: number): Held | null
  /** Why no new form fields may be set in the shown document (signed, XFA), as the screen last knew it. */
  fieldsRefused(): Msg | null
}

export interface WorkspacePorts<Held> {
  /** Opens the shown document in the PDF worker. */
  load: LoadPdf
  /** Opens the earlier pages of changed pages for „Folie abheben“. */
  loadOriginal: LoadPdf
  /** The page manager's workers and files; `originalBytes` is read when a change is written. */
  pages(originalBytes: () => number): PagesPorts<PdfHandle>
  search: Pick<SearchPorts, 'measure' | 'wholeWords'>
  /** The dry run of the pending redactions on a copy of the draft's bytes. */
  prepareRedaction(bytes: Uint8Array, state: EditorState, signal: AbortSignal, onStep: (step: RedactionStep) => void): Promise<PreparedRedaction>
  mode: ModeScreen<Held>
}

export class Workspace<Held = unknown> {
  readonly views: EditorViews
  readonly store: EditorStore
  readonly session: DocumentSession
  /** The page flows (T33.5) for the whole app: the open page manager talks to them, else they report to the screen (a pasted PDF, T36). */
  readonly pagesSession: PagesSession<PdfHandle>
  readonly search: SearchSession
  /** „Text ändern“ (T29.5): its drafts and their checks. */
  readonly sourceText: SourceTextSession
  /** „Folie abheben“ shows changed pages as they were before: composed from their earlier source. */
  readonly lift: FoilLift
  /** The view onto the pages (T29.6); the screen connects it to its scroller. */
  readonly viewport: Viewport
  /** The editor mode (T29.4): tool, picker or signing step, ready stamp or signature, the tool keys' hint and hold. */
  readonly mode: EditorMode<Held>
  /** The pending redactions own every edit of the areas, their measurement, the dry run, applying and the repair (T29.2). */
  readonly pending: PendingRedactions
  /** What page objects can do (T32.2): every move, nudge, delete and carry, foil and pending areas alike. */
  readonly objects: PageObjects

  // The order of making is the order in which the sessions hear of another document: keep it.
  constructor(ports: WorkspacePorts<Held>) {
    const views = this.views = new EditorViews()
    const store = this.store = new EditorStore()
    const session = this.session = new DocumentSession(store, ports.load)
    this.pagesSession = new PagesSession<PdfHandle>(store, ports.pages(() => session.original?.byteLength ?? 0))
    this.search = new SearchSession({ store, measure: ports.search.measure, documents: session, wholeWords: ports.search.wholeWords })
    const sourceText = this.sourceText = new SourceTextSession(store, {
      original: () => session.original, now: () => Date.now(), documents: session, restored: () => session.takeSourceDrafts(),
    })
    const lift = this.lift = new FoilLift(async pages => {
      const original = session.original
      if (!original) throw new MessageError(msg('app.noDocument'))
      const bytes = await composePages(new Uint8Array(original), store.state.pageSources ?? [], pages, { secure: isSecure(store.state) })
      return ports.loadOriginal(session.draft?.name ?? 'Original', bytes)
    }, session)
    const viewport = this.viewport = new Viewport()
    const screen = ports.mode
    this.mode = new EditorMode<Held>({
      views,
      facts: () => ({
        document: !!session.pdf, busy: session.busy, pages: session.pageView.kind, lifted: isLifted(lift.state),
        redactionsPending: (store.state.redactions?.length ?? 0) > 0, hasPages: !!store.state.pages?.length,
        fieldsRefused: screen.fieldsRefused(),
      }),
      select: id => screen.select(id),
      pageInView: () => viewport.pageInView(),
      holdTextSelection: () => screen.holdTextSelection(viewport.zoom),
      savedSignature: () => screen.savedSignature(),
      pickImage: () => screen.pickImage(),
      leaveSourceText: () => sourceText.finish(),
      settings: screen.settings,
      now: () => screen.now(),
      documents: session,
    })
    const pending = this.pending = new PendingRedactions(store, {
      prepare: (state, signal, onStep) => session.draft ? ports.prepareRedaction(new Uint8Array(session.draft.bytes), state, signal, onStep) : null,
      begin: () => session.begin('redacting'),
      applyWithView: (command, still) => session.applyWithView(command, still),
      documents: session,
    })
    this.objects = new PageObjects(store, pending)
  }

  /** The app is going away: the lifted original and the worker document are released, and nothing running may publish. */
  dispose() {
    this.lift.reset()
    this.session.dispose()
  }
}
