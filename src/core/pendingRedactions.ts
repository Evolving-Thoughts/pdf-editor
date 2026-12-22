// The pending redactions (T29.2): every edit of the areas as one named command (ADR-002), what lies under each area
// measured once per state of the areas, and the way from the confirmation through the dry run to applying and,
// from the export, back to a repair. Framework-free (ADR-004): the UI reads the snapshot and sends intents.
import type { Command } from './commands'
import type { EditorStore } from './editorStore'
import type { Bounds } from './images/geometry'
import { createId, type EditorState } from './model'
import { pageSize, type DocumentPage } from './pages'
import { ResidueError, type PreparedRedaction } from './pdf/redactDocument'
import { carryLabel } from './groupEdit'
import { carried, groupStep, type CarryTarget } from './objectGeometry'
import { redactionImpact, redactionImpactLines, redactionPlanLines } from './redactionImpact'
import { IDLE, publishable, redactionRun, type RedactionRun, type RedactionRunEvent, type RedactionStep, type TooltipChoice } from './redactionRun'
import { APPLY_REDACTION, applyRedactionResult, moveRedaction, replaceRedactions, type Redaction } from './redactions'
import type { LoadPageText, PageText } from './textCache'
import { coverLines, markCoverage, snapMark, type Cover, type Cut } from './textCover'
import { redactionMarks, type RedactionTarget } from './textRedaction'
import { APP_PART_MISSING, missingAppPart } from './pdf/appPart'
import { MessageError, msg, type Msg, type Text } from '../i18n'

/** What lies under a pending area, as far as known. `cut` is set exactly when `cover` is partial; `snapped`: the area grown over the lines and words it cuts. */
export type AreaText =
  | { kind: 'checking' }
  | { kind: 'unreadable' }
  | { kind: 'measured'; cover: Cover; cut: Cut | null; snapped: Redaction }

const CHECKING: AreaText = { kind: 'checking' }

/** One measurement of one state: the areas and the page text they were measured against. */
interface Measured { areas: Map<string, AreaText>; texts: Map<string, PageText> }

/** Reads the text of every page with areas; a page whose text cannot be read leaves its areas unreadable, the others still count. */
async function measureMarks(marks: readonly Redaction[], pages: readonly DocumentPage[], load: LoadPageText): Promise<Measured> {
  const areas = new Map<string, AreaText>(), texts = new Map<string, PageText>()
  await Promise.all([...new Set(marks.map(mark => mark.pageId))].map(async pageId => {
    const index = pages.findIndex(page => page.id === pageId), own = marks.filter(mark => mark.pageId === pageId)
    try {
      if (index < 0) throw new Error('Seite fehlt')
      const text = await load(index)
      texts.set(pageId, text)
      for (const mark of own) {
        const { cover, cut } = markCoverage(mark, text.glyphs, text.size.height, own)
        areas.set(mark.id, { kind: 'measured', cover, cut, snapped: snapMark(mark, text.glyphs, text.size) })
      }
    } catch {
      for (const mark of own) areas.set(mark.id, { kind: 'unreadable' })
    }
  }))
  return { areas, texts }
}

/** Where the confirmation, the apply and the repair stand. Measuring runs beside it for every state of the areas. */
type PendingPhase =
  | { kind: 'ready' }
  /** The confirmation is open; the dry run belongs to it (and starts again when the document changes). */
  | { kind: 'confirming'; run: RedactionRun }
  | { kind: 'applying' }
  /** Applying was undone from the export: waiting for the restored pages to cover the cut words. It belongs to the document
   *  of `generation` and waits for a text source newer than `from` (T35.2). */
  | { kind: 'repairing'; generation: number; from: LoadPageText | null }
  /** Undone and covered; said in the bar until the areas change. */
  | { kind: 'repaired'; marks: readonly Redaction[]; grown: number }

interface PendingSnapshot {
  readonly marks: readonly Redaction[]
  readonly phase: PendingPhase
  /** What lies under each area; `checking` until the current state is measured. */
  area(id: string): AreaText
  /** How many areas cut text, and whether all of them only end inside a word. */
  readonly cut: { count: number; kind: Cut }
  /** The dry run as the bar shows it (idle outside the confirmation). */
  readonly run: RedactionRun
  /** The dry run's sentences, once it is ready. */
  readonly plan: readonly Msg[]
  readonly impact: readonly Msg[]
  /** Said in place of the bar's hint after a repair. */
  readonly notice: Msg | undefined
}

type ApplyOutcome =
  | { kind: 'applied'; newText: readonly { id: string }[] }
  | { kind: 'failed'; message: Text }
  /** Nothing to apply right now (no ready dry run for this state, or already applying). */
  | { kind: 'skipped' }

export interface PendingPorts {
  /** The dry run on a copy (export worker and pdf.js); null when there is no document to work from. */
  prepare(state: EditorState, signal: AbortSignal, onStep: (step: RedactionStep) => void): Promise<PreparedRedaction> | null
  /** Starts the apply task of the document session; `sameState` says whether the document is still where it began. */
  begin(): { sameState(): boolean; finish(): void }
  /** Lays the command into the document together with the view of its pages. */
  applyWithView(command: Command, still: () => boolean): Promise<void>
  /** The document session (T35.2): another document or a failed page rebuild ends the confirmation and the repair. */
  documents?: PendingDocuments
}

/** What the pending redactions follow of the document session. */
interface PendingDocuments {
  readonly generation: number
  readonly pagesFailed: boolean
  onDocument(listener: () => void): () => void
  subscribe(listener: () => void): () => void
}

const repairSentence = (grown: number) => msg('export.repaired', grown)

/** Names of the steps on the stack, one per intent. */
export const PENDING_LABELS = {
  mark: msg('export.undo.mark'),
  remove: msg('export.undo.remove'),
  recolor: msg('export.undo.recolor'),
  clear: msg('export.undo.clear'),
  cover: msg('export.undo.cover'),
  move: msg('export.undo.move'),
  residues: msg('export.undo.residues'),
  resize: msg('export.undo.resize'),
}

const NO_MARKS: readonly Redaction[] = []
const STALE = msg('export.stale')

export class PendingRedactions {
  private readonly store: EditorStore
  private readonly ports: PendingPorts
  private listeners = new Set<() => void>()
  private version = 0
  private phaseNow: PendingPhase = { kind: 'ready' }
  private load: LoadPageText | null = null
  /** The measurement of exactly one state; replaced as soon as the areas, the pages or the text change. */
  private measuring: { marks: readonly Redaction[]; pages: readonly DocumentPage[] | undefined; load: LoadPageText; done: Promise<Measured>; result: Measured | null } | null = null
  private dryRun: AbortController | null = null
  private storeVersion: number
  private cache: PendingSnapshot | null = null

  constructor(store: EditorStore, ports: PendingPorts) {
    this.store = store
    this.ports = ports
    this.storeVersion = store.getVersion()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getVersion = (): number => this.version

  /** Follows the store; call once, the returned function stops it. */
  connect(): () => void {
    const documents = this.ports.documents
    const stops = [
      this.store.subscribe(() => this.storeChanged()),
      documents?.onDocument(() => this.reset()) ?? (() => undefined),
      documents?.subscribe(() => { if (documents.pagesFailed) this.pagesFailed() }) ?? (() => undefined),
    ]
    this.storeChanged()
    return () => { stops.forEach(stop => stop()); this.stopDryRun() }
  }

  /** Another document took over: nothing that was open or waiting for the old one goes on (T35.2). */
  private reset(): void {
    this.stopDryRun()
    this.measuring = null
    if (this.phaseNow.kind !== 'ready') this.setPhase({ kind: 'ready' })
    else this.changed()
  }

  /** The pages could not be rebuilt: a repair cannot see the restored text, a dry run has no shown pages to belong to. */
  private pagesFailed(): void {
    const kind = this.phaseNow.kind
    if (kind !== 'repairing' && kind !== 'confirming') return
    this.stopDryRun()
    this.setPhase({ kind: 'ready' })
  }

  /** The page text of the shown document, or null while its pages are not shown (none open, being rebuilt). */
  showText(load: LoadPageText | null): void {
    if (this.load === load) return
    this.load = load
    this.remeasure()
    this.tryRepair()
    this.changed()
  }

  get phase(): PendingPhase { return this.phaseNow }
  get marks(): readonly Redaction[] { return this.store.state.redactions ?? NO_MARKS }

  get snapshot(): PendingSnapshot {
    if (this.cache) return this.cache
    const marks = this.marks, phase = this.phaseNow
    const measured = this.current()?.result ?? null
    const area = (id: string) => measured?.areas.get(id) ?? CHECKING
    const cuts = marks.flatMap(mark => { const text = area(mark.id); return text.kind === 'measured' && text.cut ? [text.cut] : [] })
    const run = phase.kind === 'confirming' ? phase.run : IDLE
    const ready = run.phase === 'ready' ? run.result : null
    const state = this.store.state
    this.cache = {
      marks, phase, area, run,
      cut: { count: cuts.length, kind: cuts.every(cut => cut === 'word') ? 'word' : 'line' },
      plan: ready ? redactionPlanLines(ready.plans, (state.pages ?? []).map(page => page.id), new Set(ready.withFields)) : [],
      impact: ready && marks.length ? redactionImpactLines(redactionImpact({ ...state, redactions: ready.marks ?? state.redactions }, new Set(ready.burned))) : [],
      notice: phase.kind === 'repaired' && phase.marks === marks ? repairSentence(phase.grown) : undefined,
    }
    return this.cache
  }

  // ——— Intents: each one is one command with its own name ———

  /** Text from a selection or search hits becomes areas. Returns the areas added. */
  markText(targets: readonly RedactionTarget[], fill: Redaction['fill']): Redaction[] {
    const added = redactionMarks(this.marks, targets, fill)
    if (added.length) this.write(PENDING_LABELS.mark, [...this.marks, ...added])
    return added
  }

  /** Areas drawn as a frame (with the pieces of a word divided at a line end) or set by Enter. */
  add(marks: readonly Redaction[]): void {
    if (marks.length) this.write(PENDING_LABELS.mark, [...this.marks, ...marks])
  }

  remove(ids: readonly string[]): void {
    const gone = new Set(ids), next = this.marks.filter(mark => !gone.has(mark.id))
    if (next.length !== this.marks.length) this.write(PENDING_LABELS.remove, next)
  }

  recolor(ids: readonly string[], fill: Redaction['fill']): void {
    const chosen = new Set(ids)
    if (!this.marks.some(mark => chosen.has(mark.id) && mark.fill !== fill)) return
    this.write(PENDING_LABELS.recolor, this.marks.map(mark => chosen.has(mark.id) ? { ...mark, fill } : mark))
  }

  clear(): void {
    if (this.marks.length) this.write(PENDING_LABELS.clear, [])
  }

  /** One area moved or resized to `next`, as one step. */
  reshape(next: Redaction): void {
    const before = this.marks.find(mark => mark.id === next.id)
    if (!before || (before.x === next.x && before.y === next.y && before.width === next.width && before.height === next.height && before.fill === next.fill)) return
    const resized = before.width !== next.width || before.height !== next.height
    this.write(resized ? PENDING_LABELS.resize : PENDING_LABELS.move, this.marks.map(mark => mark.id === next.id ? next : mark))
  }

  /** Several areas move together and stop together at the page edge. Says whether they moved. */
  moveGroup(ids: readonly string[], step: { dx: number; dy: number }, page: Bounds): boolean {
    const wanted = new Set(ids), marks = this.marks
    const common = groupStep(marks.filter(mark => wanted.has(mark.id)), step, page)
    if (common.dx === 0 && common.dy === 0) return false
    this.write(PENDING_LABELS.move, marks.map(mark => wanted.has(mark.id) ? moveRedaction(mark, common.dx, common.dy, page) : mark))
    return true
  }

  /** Areas carried onto another page (T31.2), as one step; like any change they are measured again, now on their new page. */
  carry(ids: readonly string[], target: CarryTarget): boolean {
    const moved = carried(this.marks, ids, target)
    if (!moved) return false
    const byId = new Map(moved.map(mark => [mark.id, mark]))
    const number = (this.store.state.pages?.findIndex(page => page.id === target.pageId) ?? -1) + 1
    this.write(carryLabel(number), this.marks.map(mark => byId.get(mark.id) ?? mark))
    return true
  }

  /** „Zeile/Wort ganz abdecken“: every area that cuts text grows over its lines and words, from the measurement of this state.
   *  Resolves to how many grew; rejects when the page text cannot be read. */
  async cover(): Promise<number> {
    const marks = this.marks, measuring = this.current()
    if (!marks.length) return 0
    if (!measuring) throw new MessageError(msg('export.textNotReady'))
    const { texts } = await measuring.done
    if (this.marks !== marks) return 0
    if (marks.some(mark => !texts.has(mark.pageId))) throw new MessageError(msg('export.textUnreadable'))
    const next = coverLines(marks, texts), grown = marks.filter(mark => !next.includes(mark)).length
    if (grown) this.write(PENDING_LABELS.cover, next)
    return grown
  }

  /** The fields and comments the failed dry run named are redacted too, as one step; the dry run then starts again.
   *  Returns how many areas were added. */
  coverResidues(): number {
    const phase = this.phaseNow
    if (phase.kind !== 'confirming' || phase.run.phase !== 'failed' || !phase.run.residues) return 0
    const sizes = new Map((this.store.state.pages ?? []).map(page => [page.id, pageSize(page)]))
    const added = phase.run.residues.flatMap(residue => residue.places.flatMap((place): Redaction[] => {
      const size = sizes.get(place.pageId)
      if (!size) return []
      const x = Math.max(0, place.x), y = Math.max(0, place.y)
      const width = Math.min(size.width, place.x + place.width) - x, height = Math.min(size.height, place.y + place.height) - y
      return width >= 2 && height >= 2 ? [{ id: createId(), pageId: place.pageId, x, y, width, height, fill: 'black', origin: 'drawn' }] : []
    }))
    if (added.length) this.write(PENDING_LABELS.residues, [...this.marks, ...added])
    return added.length
  }

  // ——— Confirmation, dry run, apply, repair ———

  /** Opens or closes the confirmation; opening starts the dry run. */
  confirm(open: boolean): void {
    if (!open) {
      if (this.phaseNow.kind !== 'confirming') return
      this.stopDryRun()
      this.setPhase({ kind: 'ready' })
      return
    }
    if (this.phaseNow.kind !== 'ready' && this.phaseNow.kind !== 'repaired') return
    this.setPhase({ kind: 'confirming', run: IDLE })
    this.startDryRun()
  }

  /** What happens to tooltips that repeat a redacted word; the ready dry run holds both files. */
  chooseTooltips(choice: TooltipChoice): void { this.send({ type: 'tooltips', choice }) }

  /** „Jetzt endgültig schwärzen“: uses the ready dry run of this state and the measurement of this state (waiting for it
   *  if it still runs, never measuring again), and counts the areas that cut text per page. */
  async apply(): Promise<ApplyOutcome> {
    const phase = this.phaseNow
    if (phase.kind !== 'confirming') return { kind: 'skipped' }
    const result = publishable(phase.run, this.store.getVersion())
    const measuring = this.current()
    if (!result) return { kind: 'skipped' }
    this.stopDryRun()
    this.setPhase({ kind: 'applying' })
    const task = this.ports.begin()
    try {
      const marks = this.marks
      const measured = measuring ? (await measuring.done).areas : new Map<string, AreaText>()
      const cutByPage = new Map<string, number>()
      for (const mark of marks) {
        const text = measured.get(mark.id)
        if (text?.kind === 'measured') cutByPage.set(mark.pageId, (cutByPage.get(mark.pageId) ?? 0) + (text.cover === 'partial' ? 1 : 0))
      }
      for (const mark of marks) if (measured.get(mark.id)?.kind !== 'measured') cutByPage.delete(mark.pageId)
      if (!task.sameState()) throw new MessageError(STALE)
      await this.ports.applyWithView(applyRedactionResult(this.store.state, result, cutByPage), task.sameState)
      this.setPhase({ kind: 'ready' })
      return { kind: 'applied', newText: result.newText }
    } catch (problem) {
      this.setPhase({ kind: 'ready' })
      return { kind: 'failed', message: failure(problem, '') }
    } finally {
      task.finish()
    }
  }

  /** Whether the last step applied the redaction, so the export can offer to undo and repair it. */
  get canRepair(): boolean { return this.store.undoLabel === APPLY_REDACTION }

  /** From the export: undoes the redaction just applied; once the restored pages are shown, the cut words are covered in one more step. */
  repair(): boolean {
    if (!this.canRepair) return false
    this.stopDryRun()
    this.setPhase({ kind: 'repairing', generation: this.ports.documents?.generation ?? 0, from: this.load })
    this.store.undo()
    this.tryRepair()
    return true
  }

  // ——— Inside ———

  private write(label: Msg, next: readonly Redaction[]): void {
    this.store.dispatch(replaceRedactions(this.store.state, next, label))
  }

  private storeChanged(): void {
    const version = this.store.getVersion()
    if (version === this.storeVersion && this.cache) return
    this.storeVersion = version
    if (this.phaseNow.kind === 'confirming') {
      const run = redactionRun(this.phaseNow.run, { type: 'changed', version })
      if (run !== this.phaseNow.run) { this.stopDryRun(); this.phaseNow = { kind: 'confirming', run } }
      if (run.phase === 'idle') this.startDryRun()
    }
    if (this.phaseNow.kind === 'repaired' && this.phaseNow.marks !== this.marks) this.phaseNow = { kind: 'ready' }
    this.remeasure()
    this.changed()
  }

  /** The measurement of the current state, if there is a text source. */
  private current() {
    const m = this.measuring
    return m && m.marks === this.marks && m.pages === this.store.state.pages && m.load === this.load ? m : null
  }

  private remeasure(): void {
    const marks = this.marks, pages = this.store.state.pages, load = this.load
    if (this.current()) return
    if (!marks.length || !pages || !load) { this.measuring = null; return }
    const entry: NonNullable<PendingRedactions['measuring']> = { marks, pages, load, done: measureMarks(marks, pages, load), result: null }
    this.measuring = entry
    void entry.done.then(result => {
      entry.result = result
      if (this.measuring === entry) this.changed()
    })
  }

  private tryRepair(): void {
    const phase = this.phaseNow
    if (phase.kind !== 'repairing' || !this.load || this.load === phase.from) return
    // A repair begun in another document writes nothing into this one.
    if (phase.generation !== (this.ports.documents?.generation ?? 0)) { this.setPhase({ kind: 'ready' }); return }
    const marks = this.marks
    this.cover().catch(() => 0).then(grown => {
      if (this.phaseNow !== phase) return
      this.setPhase({ kind: 'repaired', marks: grown ? this.marks : marks, grown })
    })
  }

  private startDryRun(): void {
    if (this.phaseNow.kind !== 'confirming' || this.phaseNow.run.phase !== 'idle' || !this.marks.length) return
    const controller = new AbortController(), runId = createId(), version = this.store.getVersion()
    const work = this.ports.prepare(this.store.state, controller.signal, step => this.send({ type: 'step', runId, step }))
    if (!work) return
    this.dryRun = controller
    this.send({ type: 'start', runId, version })
    work.then(
      result => this.send({ type: 'ready', runId, result }),
      problem => { if (!controller.signal.aborted) this.send({ type: 'fail', runId, message: failure(problem, FAILED), ...(problem instanceof ResidueError ? { residues: problem.residues } : {}) }) },
    )
  }

  private send(event: RedactionRunEvent): void {
    if (this.phaseNow.kind !== 'confirming') return
    const run = redactionRun(this.phaseNow.run, event)
    if (run !== this.phaseNow.run) this.setPhase({ kind: 'confirming', run })
  }

  private stopDryRun(): void {
    this.dryRun?.abort()
    this.dryRun = null
  }

  private setPhase(phase: PendingPhase): void {
    this.phaseNow = phase
    this.changed()
  }

  private changed(): void {
    this.cache = null
    this.version += 1
    for (const listener of this.listeners) listener()
  }
}

const FAILED = msg('export.prepareFailed')

/** A caught failure as the bar says it: a core text by key, an engine or library sentence as it came, else `fallback`. */
function failure(problem: unknown, fallback: Text): Text {
  if (missingAppPart(problem)) return APP_PART_MISSING
  if (problem instanceof MessageError) return problem.msg
  return problem instanceof Error && problem.message ? problem.message : fallback
}
