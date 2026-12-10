// The one place where key presses enter the app (T29.3). It asks core/keyOwner.ts once per press who the key belongs
// to and hands it to its entries in a fixed order. `early` entries see the key before any element (capture), `late`
// entries after the elements' own handlers, which can keep a key to themselves by stopping it.
import { useEffect, useRef } from 'react'
import { keyOwner, type KeyOwner } from '../core/keyOwner'
import { focusFacts } from './focusPlace'

export interface KeyEntry {
  phase: 'early' | 'late'
  /** Lower runs first within its phase. */
  order: number
  type?: 'keydown' | 'keyup'
  /** `handled`: later entries do not see this press. */
  handle(event: KeyboardEvent, owner: KeyOwner): 'handled' | void
}

/** The order of the entries, in one list so their sequence is read in one place. */
export const KEY_ORDER = {
  /** Any key ends a wait for an element to focus (focusWhenShown) and a tooltip. */
  wait: 0, tooltip: 1,
  /** The pause after a press on the page in which letters are no tools (T26.5). */
  hold: 2,
  /** The search window takes Esc and Strg+F before anything else. */
  search: 3,
  /** Panels and menus that end themselves with Esc. */
  panelEscape: 10,
  /** Drawing: Alt switches between snapping and free while the pointer rests. */
  drawing: 11,
  /** Text ändern: its undo and its Esc. */
  sourceText: 20,
  /** The editor: copy, paste, select all, Esc, arrows, Delete, undo. */
  editor: 30,
  /** Tool keys, Enter to place, Strg+S, F1 and „?“. */
  shortcuts: 40,
} as const

class KeyRouter {
  private entries: KeyEntry[] = []
  private attached = new Set<string>()

  add(entry: KeyEntry): () => void {
    this.entries = [...this.entries, entry].sort((a, b) => a.order - b.order)
    this.attach(entry.type ?? 'keydown')
    return () => { this.entries = this.entries.filter(item => item !== entry) }
  }

  private attach(type: 'keydown' | 'keyup') {
    if (this.attached.has(type)) return
    this.attached.add(type)
    window.addEventListener(type, event => this.route(event, 'early'), true)
    window.addEventListener(type, event => this.route(event, 'late'))
  }

  private route(event: KeyboardEvent, phase: KeyEntry['phase']) {
    let owner: KeyOwner | null = null
    const target = event.target instanceof Element ? event.target : null
    for (const entry of this.entries) {
      if (entry.phase !== phase || (entry.type ?? 'keydown') !== event.type) continue
      owner ??= keyOwner(focusFacts(target))
      if (entry.handle(event, owner) === 'handled') return
    }
  }
}

export const keyRouter = new KeyRouter()

/** Registers an entry while the component is shown; the handler always sees the latest render. */
export function useKeys(phase: KeyEntry['phase'], order: number, handle: KeyEntry['handle'], options: { type?: KeyEntry['type']; on?: boolean } = {}) {
  const latest = useRef(handle)
  useEffect(() => { latest.current = handle })
  const { type, on = true } = options
  useEffect(() => {
    if (!on) return
    return keyRouter.add({ phase, order, type, handle: (event, owner) => latest.current(event, owner) })
  }, [phase, order, type, on])
}
