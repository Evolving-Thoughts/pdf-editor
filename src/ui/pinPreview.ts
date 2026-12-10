import type { Step } from '../core/objectGeometry'

/**
 * Where pins stand while they are dragged, before anything reaches the store (page points, y upwards): the notes beside the page
 * and the strip under it follow the preview (T27.7). A drag shows its pins and hides them when it ends.
 */
export class PinPreview {
  private steps = new Map<string, Step>()
  private version = 0
  private listeners = new Set<() => void>()

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  getVersion = () => this.version
  step = (id: string): Step | undefined => this.steps.get(id)

  show(ids: readonly string[], step: Step) {
    const changed = ids.filter(id => { const now = this.steps.get(id); return !now || now.dx !== step.dx || now.dy !== step.dy })
    if (!changed.length) return
    for (const id of changed) this.steps.set(id, step)
    this.bump()
  }

  hide(ids: readonly string[]) {
    if (!ids.filter(id => this.steps.delete(id)).length) return
    this.bump()
  }

  private bump() {
    this.version++
    for (const listener of this.listeners) listener()
  }
}
