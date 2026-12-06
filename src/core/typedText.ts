// Text being typed into a textbox or comment that is not in the document yet (framework-free, ADR-004).
// The text reaches the store as one command when typing ends; until then the foil panel reads it from here,
// so it names the entry with what stands on the page. No history, no saving: it is only what is on screen.
export class TypedText {
  private texts = new Map<string, string>()
  private listeners = new Set<() => void>()
  private version = 0

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getVersion = (): number => this.version

  /** Overlay id → typed text; a new map after every change. */
  get current(): ReadonlyMap<string, string> {
    return this.texts
  }

  set(id: string, text: string): void {
    if (this.texts.get(id) === text) return
    this.texts = new Map(this.texts).set(id, text)
    this.changed()
  }

  clear(id: string): void {
    if (!this.texts.has(id)) return
    this.texts = new Map(this.texts)
    this.texts.delete(id)
    this.changed()
  }

  private changed() {
    this.version += 1
    this.listeners.forEach(listener => listener())
  }
}
