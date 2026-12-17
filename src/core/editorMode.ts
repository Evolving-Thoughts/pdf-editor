import type { EditorViews, MainView } from './editorViews'
import type { DocumentSwitch } from './documentSwitch'
import { isPlaceableTool } from './keyboardPlacement'
import { lockReason, type LockReason, type PageViewKind, type PendingPageChange } from './locks'
import { msg, type Msg } from '../i18n'
import type { ShapeKind } from './model'
import type { Signature } from './signature'
import type { ChosenStamp } from './stamps'

/** 'signature': a signature from the pad waits to be set by a click on a page or by Enter. */
export type Tool = 'redact' | 'select' | 'text' | 'comment' | 'symbol' | 'stamp' | 'pen' | 'eraser' | 'field' | ShapeKind
/** The three tasks and „Text ändern“ always stand in the bar. */
export type TaskId = 'text' | 'sign' | 'comment' | 'sourceText'
/** Everything else waits in „Mehr“; the last one used gets its own button. */
export type MoreItemId = 'rect' | 'ellipse' | 'line' | 'arrow' | 'image' | 'symbol' | 'stamp' | 'field' | 'marker' | 'pen' | 'eraser' | 'redact' | 'table' | 'ocr'
export type BarCommand = TaskId | MoreItemId

export const MORE_COMMANDS: readonly MoreItemId[] = ['rect', 'ellipse', 'line', 'arrow', 'image', 'symbol', 'stamp', 'field', 'marker', 'pen', 'eraser', 'redact', 'table', 'ocr']
export const isMoreItem = (value: unknown): value is MoreItemId => MORE_COMMANDS.includes(value as MoreItemId)

/** Commands that switch a placement tool; the rest open a view, dialog or file chooser. */
export const COMMAND_TOOL: Partial<Record<BarCommand, Tool>> = {
  text: 'text', sign: 'signature', pen: 'pen', comment: 'comment', rect: 'rect', ellipse: 'ellipse', line: 'line', arrow: 'arrow',
  symbol: 'symbol', stamp: 'stamp', field: 'field', marker: 'marker', eraser: 'eraser', redact: 'redact',
}

export function commandForTool(tool: Tool): BarCommand | null {
  const entry = Object.entries(COMMAND_TOOL).find(([, value]) => value === tool)
  return entry ? entry[0] as BarCommand : null
}

/** Commands that open another view instead of a tool on the page. */
const VIEW_COMMANDS = new Set<BarCommand>(['sourceText', 'table', 'ocr'])
export const opensView = (command: BarCommand) => VIEW_COMMANDS.has(command)

/** Tools with a bar of their own (Schwärzen) need no second button; the slot keeps the previous tool. */
export type RecentToolId = Exclude<MoreItemId, 'redact'>
export const takesRecentSlot = (id: MoreItemId): id is RecentToolId => id !== 'redact'

/** How long the hint after a tool key stays (T26.5). */
export const TOOL_HINT_MS = 4000
/** How long letters wait after a press on the page; each held letter starts it again. */
export const KEY_HOLD_MS = 2000

/** The hint under the bar after a single key (T26.5): a tool switched by its key, or letters held after a page press. */
export type ToolHint =
  | { kind: 'none' }
  | { kind: 'switched'; from: Tool; to: Tool }
  | { kind: 'held' }
export const NO_HINT: ToolHint = { kind: 'none' }

/** Whether letters wait: right after a press on the page a field or note may be about to take the focus. */
export type KeyHold = { kind: 'free' } | { kind: 'held'; until: number }
export const KEYS_FREE: KeyHold = { kind: 'free' }
export const holdAfterPagePress = (now: number): KeyHold => ({ kind: 'held', until: now + KEY_HOLD_MS })

/** A tool letter while held is text that found no field: it switches nothing and keeps the hold. */
export function keyWhileHeld(hold: KeyHold, now: number): { suppress: boolean; hold: KeyHold } {
  if (hold.kind === 'held' && now < hold.until) return { suppress: true, hold: holdAfterPagePress(now) }
  return { suppress: false, hold: KEYS_FREE }
}

/** What the person is looking at, which decides what the tools may do. */
export type ModeView =
  | { kind: 'document' }
  | { kind: 'lifted' }
  | { kind: 'pages'; change: PendingPageChange | null }
  | { kind: 'sourceText' }
  | { kind: 'table' }

/** The document facts the mode does not own. */
export interface ModeFacts {
  document: boolean
  /** A document is being opened or switched; the workspace is inert. */
  busy: boolean
  /** Whether the viewer shows the current pages, rebuilds them after a page operation, or failed to (T35.2). */
  pages: PageViewKind
  lifted: boolean
  redactionsPending: boolean
  hasPages: boolean
  /** Why the tool „Formularfeld“ may not add fields to this document (`fieldsRefusal`: signed, XFA); absent or null: it may. */
  fieldsRefused?: Msg | null
}

/** One answer for every tool control and key: `absent` means there are no tools to speak of (no document, the page manager),
 *  `locked` gives the reason a click on the button or its key shows. */
export type Availability = { kind: 'available' } | { kind: 'locked'; reason: Msg } | { kind: 'absent' }
const AVAILABLE: Availability = { kind: 'available' }
const ABSENT: Availability = { kind: 'absent' }

export function viewOf(main: MainView, facts: Pick<ModeFacts, 'lifted'>, change: PendingPageChange | null): ModeView {
  if (main === 'pages') return { kind: 'pages', change }
  if (main === 'sourceText' || main === 'table') return { kind: main }
  return facts.lifted ? { kind: 'lifted' } : { kind: 'document' }
}

/** Whether the bar's tools, or one command, can be used in this view; the same situation always reads the same. */
export function availability(view: ModeView, facts: ModeFacts, command?: BarCommand): Availability {
  if (!facts.document || facts.busy || view.kind === 'pages') return ABSENT
  const reason: LockReason = lockReason({
    pages: facts.pages, pendingPageChange: null, redactionsPending: facts.redactionsPending, pagesOpen: false,
    hasPages: facts.hasPages, lifted: view.kind === 'lifted',
  }, command && opensView(command) ? 'otherView' : 'tools')
  if (reason) return { kind: 'locked', reason }
  if (command === 'field' && facts.fieldsRefused) return { kind: 'locked', reason: facts.fieldsRefused }
  return AVAILABLE
}

export const reasonOf = (answer: Availability): LockReason => answer.kind === 'locked' ? answer.reason : null

/** What happens to an object that arrives (a picture picked or dropped, anything pasted, T36): it is set; with the foil only
 *  lifted, the foil is laid back first and then the object is set (no lock is said); any other lock is said, the page manager
 *  and a document without pages too. `absent`: no page to set it on (no document, one opening or busy, Text ändern, the table view). */
export type ObjectArrival = { kind: 'place' } | { kind: 'land' } | { kind: 'locked'; reason: Msg } | { kind: 'absent' }
export function objectArrival(view: ModeView, facts: ModeFacts): ObjectArrival {
  // Text ändern and the table view show no page to set it on.
  if (!facts.document || facts.busy || view.kind === 'sourceText' || view.kind === 'table') return { kind: 'absent' }
  if (view.kind === 'pages') return { kind: 'locked', reason: msg('lock.pagesOpen') }
  if (!facts.hasPages) return { kind: 'locked', reason: msg('lock.noPages') }
  if (view.kind === 'lifted') {
    const laid = availability({ kind: 'document' }, { ...facts, lifted: false }, 'image')
    return laid.kind === 'available' ? { kind: 'land' } : laid
  }
  const answer = availability(view, facts, 'image')
  return answer.kind === 'available' ? { kind: 'place' } : answer
}

/** What stands open next to the tool: a picker, or a step of the way to a signature. */
export type ModePanel =
  | { kind: 'none' }
  | { kind: 'picker'; picker: 'symbol' | 'stamp' }
  | { kind: 'signing'; step: 'menu' | 'pad' }
const NO_PANEL: ModePanel = { kind: 'none' }

/** The editor mode as one value. `tool` is 'stamp' only with a stamp chosen and 'signature' only with a signature ready. */
export interface ModeState {
  tool: Tool
  panel: ModePanel
  stamp: ChosenStamp | null
  signature: Signature | null
  pageChange: PendingPageChange | null
  hint: ToolHint
  recent: RecentToolId | null
}

/** What a command did, for the parts the mode leaves to the screen. */
export type CommandOutcome =
  | { kind: 'absent' }
  | { kind: 'locked'; reason: Msg }
  | { kind: 'leaving' }
  | { kind: 'opened'; view: 'sourceText'; byKey: boolean }
  | { kind: 'done' }

export interface ModeSettings {
  loadRecent(): RecentToolId | null
  saveRecent(id: RecentToolId): void
}

export interface ModePorts<Held> {
  views: Pick<EditorViews, 'main' | 'toggleSourceText' | 'openTable' | 'closeMain' | 'openDialog' | 'togglePages' | 'reset'>
  facts(): ModeFacts
  /** Selects one object, or nothing; tools that switch end a selection this way. */
  select(id: string | null): void
  /** The page in sight and where its top edge stands, for views that open there. */
  pageInView(): { index: number; top?: number }
  /** The text selected before „Ausfüllen“ takes the text layer away (T28.1). */
  holdTextSelection(): Held | null
  savedSignature(): boolean
  pickImage(): void
  /** Ends „Text ändern“ like its own finish button: resolves false when the person kept it open. */
  leaveSourceText(): Promise<boolean>
  settings: ModeSettings
  now(): number
  /** Dokument wechseln (T34.1): the mode starts over with every document. */
  documents?: Pick<DocumentSwitch, 'onDocument'>
}

/** The editor mode (T29.4): the active tool, what stands open beside it and the rules of the tool keys.
 *  Every bar click, „Mehr“ entry, single key and Enter goes through a transition here. */
export class EditorMode<Held = unknown> {
  private current: ModeState
  private hold: KeyHold = KEYS_FREE
  private held: Held | null = null
  private leaving = false
  private listeners = new Set<() => void>()
  private version = 0
  private readonly ports: ModePorts<Held>

  constructor(ports: ModePorts<Held>) {
    this.ports = ports
    this.current = {
      tool: 'select', panel: NO_PANEL, stamp: null, signature: null, pageChange: null, hint: NO_HINT,
      recent: ports.settings.loadRecent(),
    }
    ports.documents?.onDocument(() => this.reset())
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getVersion = (): number => this.version

  get state(): ModeState { return this.current }

  get view(): ModeView { return viewOf(this.ports.views.main, this.ports.facts(), this.current.pageChange) }

  availability(command?: BarCommand): Availability { return availability(this.view, this.ports.facts(), command) }

  objectArrival(): ObjectArrival { return objectArrival(this.view, this.ports.facts()) }

  /** The active tool sets an object where the person points, or by Enter in the middle of the visible page. */
  get placing(): boolean {
    const { tool } = this.current
    return this.view.kind === 'document' && this.availability().kind === 'available' && (isPlaceableTool(tool) || tool === 'stamp' || tool === 'signature')
  }

  private set(next: Partial<ModeState>) {
    const merged = { ...this.current, ...next }
    if (merged.tool === 'stamp' && !merged.stamp) merged.tool = 'select'
    if (merged.tool === 'signature' && !merged.signature) merged.tool = 'select'
    this.current = merged
    this.version += 1
    this.listeners.forEach(listener => listener())
  }

  /** A bar click, a „Mehr“ entry or a single key. */
  command(command: BarCommand, via: 'pointer' | 'key'): CommandOutcome {
    const answer = this.availability(command)
    if (answer.kind !== 'available') return answer
    const { views } = this.ports
    // Leaving Text ändern by a tool or its own button ends it like „Text ändern beenden“: nothing open is dropped unasked.
    if (views.main === 'sourceText') {
      if (!this.leaving) {
        this.leaving = true
        void this.ports.leaveSourceText().then(left => {
          this.leaving = false
          if (left && command !== 'sourceText' && views.main !== 'sourceText') this.command(command, via)
        }, () => { this.leaving = false })
      }
      return { kind: 'leaving' }
    }
    const { tool, panel, stamp } = this.current
    const recent = isMoreItem(command) && takesRecentSlot(command) ? command : this.current.recent
    if (recent !== this.current.recent && recent) this.ports.settings.saveRecent(recent)
    const seen = this.ports.pageInView()
    const otherView = views.main === 'table'
    const settle = (next: Partial<ModeState>) => this.set({ recent, hint: NO_HINT, ...next })
    if (command === 'sourceText') {
      views.toggleSourceText(seen.index, seen.top)
      this.ports.select(null)
      settle({ tool: 'select', panel: NO_PANEL })
      return { kind: 'opened', view: 'sourceText', byKey: via === 'key' }
    }
    if (command === 'table') {
      if (otherView) views.closeMain()
      else { views.openTable(seen.index); this.ports.select(null) }
      settle({ tool: otherView ? tool : 'select', panel: NO_PANEL })
      return { kind: 'done' }
    }
    if (command === 'ocr') { views.openDialog('ocr', seen.index); settle({}); return { kind: 'done' } }
    if (otherView) views.closeMain()
    if (command === 'image') { this.ports.pickImage(); settle({}); return { kind: 'done' } }
    if (command === 'sign') {
      this.ports.select(null)
      // Pressed again: a ready signature or the open menu is put away.
      const away = tool === 'signature' || (panel.kind === 'signing' && panel.step === 'menu')
      settle({ tool: 'select', panel: away ? NO_PANEL : { kind: 'signing', step: this.ports.savedSignature() ? 'menu' : 'pad' } })
      return { kind: 'done' }
    }
    const next = COMMAND_TOOL[command]!
    const picks = command === 'symbol' || command === 'stamp'
    if (!otherView && tool === next && !(picks && via === 'pointer')) {
      settle({ tool: 'select', panel: NO_PANEL, hint: via === 'key' ? { kind: 'switched', from: tool, to: 'select' } : NO_HINT })
      return { kind: 'done' }
    }
    if (command !== 'text') this.ports.select(null)
    if (command === 'stamp' && !stamp) { settle({ panel: { kind: 'picker', picker: 'stamp' } }); return { kind: 'done' } }
    this.held = next === 'text' ? this.ports.holdTextSelection() : null
    settle({
      tool: next, panel: picks && via === 'pointer' ? { kind: 'picker', picker: command } : NO_PANEL,
      hint: via === 'key' && tool !== next ? { kind: 'switched', from: tool, to: next } : NO_HINT,
    })
    return { kind: 'done' }
  }

  /** A tool letter or „?“ was pressed: right after a press on the page it is text that found no field. */
  letterPressed(): 'held' | 'free' {
    const result = keyWhileHeld(this.hold, this.ports.now())
    this.hold = result.hold
    if (!result.suppress) return 'free'
    this.set({ hint: { kind: 'held' } })
    return 'held'
  }

  /** Typing on keeps the hold; Esc and Tab free the letters, Esc also drops the hint and a held text selection. */
  keyTyped(key: string, plain: boolean) {
    if (key.length === 1 && plain) this.hold = keyWhileHeld(this.hold, this.ports.now()).hold
    if (key !== 'Escape' && key !== 'Tab') return
    this.hold = KEYS_FREE
    if (key === 'Escape') { this.held = null; this.clearHint() }
  }

  /** A press anywhere: on the page it may open a field, so letters wait; it also ends the hint and a held text selection. */
  pressed(onPage: boolean) {
    this.hold = onPage ? holdAfterPagePress(this.ports.now()) : KEYS_FREE
    this.held = null
    this.clearHint()
  }

  clearHint() {
    if (this.current.hint.kind !== 'none') this.set({ hint: NO_HINT })
  }

  /** The text selection held for the next textbox by Enter; taking it ends the hold. */
  takeHeldSelection(): Held | null {
    const held = this.held
    this.held = null
    return held
  }

  /** „Rückgängig“ in the hint: back to the tool before, while the chosen one is still active. Returns whether it switched. */
  undoSwitch(): boolean {
    const { hint, tool } = this.current
    const back = hint.kind === 'switched' && hint.to === tool ? hint.from : null
    this.clearHint()
    if (!back || this.view.kind !== 'document' || this.availability().kind !== 'available') return false
    if ((back === 'signature' && !this.current.signature) || (back === 'stamp' && !this.current.stamp)) return false
    this.set({ tool: back, panel: NO_PANEL })
    return true
  }

  /** Back to a tool without a command: after setting an object, a jump, Esc. `keep` stays if it is the active tool;
   *  `select` chooses an object (undefined leaves the selection as it is). */
  settle(tool: Tool, options: { keep?: Tool; select?: string | null } = {}) {
    if ('select' in options) this.ports.select(options.select ?? null)
    this.set({ tool: options.keep && this.current.tool === options.keep ? options.keep : tool, panel: NO_PANEL })
  }

  /** Back to the document from another view, with a tool and, if given, an object chosen. */
  backToDocument(tool: Tool, select: string | null) {
    this.ports.views.closeMain()
    this.settle(tool, { select })
  }

  openPicker(picker: 'symbol' | 'stamp' | null) {
    this.set({ panel: picker ? { kind: 'picker', picker } : NO_PANEL })
  }

  takeSymbol() {
    this.ports.select(null)
    this.set({ tool: 'symbol' })
  }

  takeStamp(stamp: ChosenStamp) {
    this.ports.select(null)
    this.set({ stamp, tool: 'stamp' })
  }

  /** A signature from the pad or the memory waits for a click on a page or Enter. */
  armSignature(signature: Signature) {
    this.ports.select(null)
    this.set({ signature, tool: 'signature', panel: NO_PANEL })
  }

  signStep(step: 'menu' | 'pad' | null) {
    this.set({ panel: step ? { kind: 'signing', step } : NO_PANEL })
  }

  /** The page manager opens or closes; an open crop, A4 preview or delete question goes with it. */
  togglePages() {
    this.ports.views.togglePages(this.ports.pageInView().index)
    this.ports.select(null)
    this.set({ pageChange: null, panel: NO_PANEL })
  }

  pageChange(change: PendingPageChange | null) {
    if (change !== this.current.pageChange) this.set({ pageChange: change })
  }

  /** Another document was opened. */
  reset() {
    this.ports.views.reset()
    this.ports.select(null)
    this.held = null
    this.hold = KEYS_FREE
    this.set({ tool: 'select', panel: NO_PANEL, signature: null, pageChange: null, hint: NO_HINT })
  }
}
