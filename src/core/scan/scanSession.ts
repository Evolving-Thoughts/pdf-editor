// The scan flow (T39.10) as one explicit state: where the next picture comes from, the picture being set straight, and the
// pages taken so far. The camera, the worker and the files stay outside (ports), so the flow is tested without a browser.
import { msg, type Msg } from '../../i18n'
import type { CornerGuess } from './findSheet'
import { fullQuad, isConvexQuad, type Point, type Quad } from './geometry'

/** Why the camera is not there; the dialog offers a picture file instead. */
export type CameraProblem = 'denied' | 'missing' | 'busy' | 'insecure' | 'unsupported' | 'failed'

/** Names what a failed `getUserMedia` means for the person. */
export function cameraProblemOf(error: unknown, context: { secure: boolean; supported: boolean }): CameraProblem {
  if (!context.secure) return 'insecure'
  if (!context.supported) return 'unsupported'
  const name = typeof error === 'object' && error && 'name' in error ? String((error as { name: unknown }).name) : ''
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'denied'
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'missing'
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'busy'
  return 'failed'
}

export interface Shot { width: number; height: number }

export type ScanStep<S extends Shot> =
  /** Choose where pictures come from: camera or a picture file. */
  | { kind: 'choose' }
  | { kind: 'opening' }
  | { kind: 'camera' }
  | { kind: 'analysing' }
  | { kind: 'corners'; shot: S; quad: Quad; guess: CornerGuess }
  | { kind: 'straightening'; shot: S; quad: Quad }
  | { kind: 'finishing' }
  | { kind: 'closed' }

export interface ScanState<S extends Shot, P> {
  step: ScanStep<S>
  pages: readonly P[]
  /** Where the last picture came from: after taking a page the flow returns there. */
  source: 'camera' | 'file'
  /** What went wrong last, said until the next step. */
  problem: Msg | null
  /** Why the camera could not be used, once it was tried; the file stays the way in. */
  cameraProblem: CameraProblem | null
}

export interface ScanPorts<S extends Shot, P> {
  openCamera(): Promise<void>
  closeCamera(): void
  guess(shot: S): Promise<CornerGuess>
  straighten(shot: S, quad: Quad): Promise<P>
  releaseShot(shot: S): void
  releasePage(page: P): void
  cameraProblem(error: unknown): CameraProblem
}

export class ScanSession<S extends Shot, P> {
  private current: ScanState<S, P> = { step: { kind: 'choose' }, pages: [], source: 'camera', problem: null, cameraProblem: null }
  private run = 0
  /** Whether the camera gives pictures: after taking a page the flow returns to it only then. */
  private cameraOn = false
  private listeners = new Set<() => void>()
  private readonly ports: ScanPorts<S, P>

  constructor(ports: ScanPorts<S, P>) { this.ports = ports }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  getState = () => this.current
  get state() { return this.current }

  private set(changes: Partial<ScanState<S, P>>) {
    const before = this.current.step, next = changes.step
    if (next && next !== before && (before.kind === 'corners' || before.kind === 'straightening')
      && !((next.kind === 'corners' || next.kind === 'straightening') && next.shot === before.shot))
      this.ports.releaseShot(before.shot)
    this.current = { ...this.current, ...changes }
    for (const listener of this.listeners) listener()
  }
  private live(run: number) { return run === this.run && this.current.step.kind !== 'closed' }

  /** „Kamera verwenden“: asks for the camera only now, when the person wants it. */
  async startCamera() {
    if (this.current.step.kind !== 'choose') return
    const run = ++this.run
    this.set({ step: { kind: 'opening' }, problem: null, source: 'camera', cameraProblem: null })
    try {
      await this.ports.openCamera()
      if (!this.live(run)) { this.ports.closeCamera(); return }
      this.cameraOn = true
      this.set({ step: { kind: 'camera' } })
    } catch (error) {
      if (!this.live(run)) return
      this.set({ step: { kind: 'choose' }, cameraProblem: this.ports.cameraProblem(error), source: 'file' })
    }
  }

  /** A picture arrived, from the camera or a file: its corners are looked for. */
  async took(shot: S, from: 'camera' | 'file') {
    const kind = this.current.step.kind
    if (kind !== 'camera' && kind !== 'choose') { this.ports.releaseShot(shot); return }
    // A photo instead of the camera: the camera stops, so its light goes out (Gemini 9); „Kamera verwenden“ starts it again.
    if (from === 'file') this.stopCamera()
    const run = ++this.run
    this.set({ step: { kind: 'analysing' }, problem: null, source: from })
    let guess: CornerGuess
    try { guess = await this.ports.guess(shot) } catch { guess = { kind: 'none', quad: fullQuad(shot.width, shot.height) } }
    if (!this.live(run)) { this.ports.releaseShot(shot); return }
    this.set({ step: { kind: 'corners', shot, quad: guess.quad, guess } })
  }
  /** The camera stopped on its own (screen lock, permission taken back, another app took it): it is said, the pages stay,
   *  and „Kamera verwenden“ starts it again (Codex 8). While a picture is worked on, the flow returns to the choice after it. */
  cameraLost() {
    if (!this.cameraOn) return
    this.stopCamera()
    if (this.current.step.kind === 'camera') {
      this.run++
      this.set({ step: { kind: 'choose' }, problem: msg('scan.cameraLost') })
    }
  }
  private stopCamera() {
    if (!this.cameraOn) return
    this.cameraOn = false
    this.ports.closeCamera()
  }

  /** A picture could not be read: said, and the person chooses again. */
  unreadable(problem: Msg) {
    this.set({ problem })
  }

  /** One corner (0 top left … 3 bottom right… clockwise) to a point, held inside the picture. */
  moveCorner(index: number, point: Point) {
    const step = this.current.step
    if (step.kind !== 'corners') return
    const at = { x: Math.max(0, Math.min(step.shot.width, point.x)), y: Math.max(0, Math.min(step.shot.height, point.y)) }
    const quad = step.quad.map((p, i) => i === index ? at : p) as unknown as Quad
    this.set({ step: { ...step, quad }, problem: null })
  }
  /** Back to the found edges, or the whole picture. */
  resetCorners(to: 'found' | 'whole') {
    const step = this.current.step
    if (step.kind !== 'corners') return
    this.set({ step: { ...step, quad: to === 'found' ? step.guess.quad : fullQuad(step.shot.width, step.shot.height) }, problem: null })
  }

  /** „Neu aufnehmen“: the picture is dropped. */
  retake() {
    const step = this.current.step
    if (step.kind !== 'corners') return
    this.run++
    this.set({ step: this.captureStep(), problem: null })
  }

  /** „Seite übernehmen“: the picture is straightened and becomes the next page. */
  async accept(): Promise<boolean> {
    const step = this.current.step
    if (step.kind !== 'corners') return false
    if (!isConvexQuad(step.quad)) { this.set({ problem: msg('scan.cornersCrossed') }); return false }
    const run = ++this.run
    this.set({ step: { kind: 'straightening', shot: step.shot, quad: step.quad }, problem: null })
    try {
      const page = await this.ports.straighten(step.shot, step.quad)
      if (!this.live(run)) { this.ports.releasePage(page); return false }
      this.set({ step: this.captureStep(), pages: [...this.current.pages, page] })
      return true
    } catch {
      if (!this.live(run)) return false
      this.set({ step: { kind: 'corners', shot: step.shot, quad: step.quad, guess: step.guess }, problem: msg('scan.straightenFailed') })
      return false
    }
  }

  removePage(index: number) {
    const page = this.current.pages[index]
    if (page === undefined || this.busy()) return
    this.ports.releasePage(page)
    this.set({ pages: this.current.pages.filter((_, i) => i !== index) })
  }

  /** „Fertig“: `deliver` hands the pages on (new PDF or inserted pages); a failure keeps them here and says so. `deliver`
   *  asks `stillWanted` right before it changes anything: closed meanwhile, the pages are not handed on (Codex 14). */
  async finish(deliver: (pages: readonly P[], stillWanted: () => boolean) => Promise<void>): Promise<boolean> {
    if (!this.current.pages.length || this.busy()) return false
    const before = this.current.step
    if (before.kind === 'corners') { this.set({ problem: msg('scan.pendingShot') }); return false }
    const run = ++this.run
    this.set({ step: { kind: 'finishing' }, problem: null })
    try {
      await deliver(this.current.pages, () => this.live(run))
      if (run !== this.run) return false
      this.close()
      return true
    } catch (error) {
      if (!this.live(run)) return false
      const said = typeof error === 'object' && error && 'msg' in error ? (error as { msg: Msg }).msg : msg('scan.finishFailed')
      this.set({ step: this.captureStep(), problem: said })
      return false
    }
  }

  /** The dialog is shown (again): a closed flow starts over, empty. */
  open() {
    if (this.current.step.kind !== 'closed') return
    this.current = { step: { kind: 'choose' }, pages: [], source: 'camera', problem: null, cameraProblem: null }
    for (const listener of this.listeners) listener()
  }

  /** The dialog goes: the camera stops and every picture is let go. */
  close() {
    if (this.current.step.kind === 'closed') return
    this.run++
    this.cameraOn = false
    this.ports.closeCamera()
    const step = this.current.step
    if (step.kind === 'corners' || step.kind === 'straightening') this.ports.releaseShot(step.shot)
    for (const page of this.current.pages) this.ports.releasePage(page)
    this.current = { ...this.current, step: { kind: 'closed' }, pages: [] }
    for (const listener of this.listeners) listener()
  }

  private busy() {
    const kind = this.current.step.kind
    return kind === 'analysing' || kind === 'straightening' || kind === 'finishing' || kind === 'opening' || kind === 'closed'
  }
  private captureStep(): ScanStep<S> {
    return this.current.source === 'camera' && this.cameraOn ? { kind: 'camera' } : { kind: 'choose' }
  }
}
