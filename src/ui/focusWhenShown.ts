import { keyRouter, KEY_ORDER } from './keyRouter'

/**
 * One request to move the focus after an action (T27.8, T37). It waits for the render that follows the action (a frame), then
 * focuses its element, or waits for it to be added or shown (how long depends on the PDF worker, so there is no limit).
 * From the moment it is made, a press of the person ends it (they point elsewhere: a double click into a textbox right after
 * closing a dialog keeps its field), and so does the next request. A key before the frame ends it only once the focus moves
 * after it (Tab, Enter into a field); one that leaves the focus where it is (Space, then a letter) lets it go where the action
 * sends it. While waiting for an element still coming, any key ends it. `onlyIfLost`: only while the focus lies on the page
 * body, checked when it would move.
 */
export type FocusRequest =
  /** `keyed`: the person pressed a key since the request was made. */
  | { kind: 'afterRender'; onlyIfLost: boolean; keyed?: boolean }
  | { kind: 'waiting'; onlyIfLost: boolean }
  | { kind: 'focused' }
  | { kind: 'dropped'; why: 'press' | 'key' | 'superseded' | 'notLost' }

export type FocusEvent =
  /** The frame after the action; `found` whether the element is there, `lost` whether the focus lies on the page body. */
  | { kind: 'frame'; found: boolean; lost: boolean }
  /** The element came (added or shown) while waiting. */
  | { kind: 'shown'; lost: boolean }
  | { kind: 'person'; how: 'press' | 'key' }
  /** The focus moved to an element. */
  | { kind: 'moved' }
  | { kind: 'superseded' }

export function nextFocus(state: FocusRequest, event: FocusEvent): FocusRequest {
  if (state.kind === 'focused' || state.kind === 'dropped') return state
  if (event.kind === 'person') {
    if (event.how === 'press' || state.kind === 'waiting') return { kind: 'dropped', why: event.how }
    return { ...state, keyed: true }
  }
  if (event.kind === 'moved') return state.kind === 'afterRender' && state.keyed ? { kind: 'dropped', why: 'key' } : state
  if (event.kind === 'superseded') return { kind: 'dropped', why: 'superseded' }
  if (state.onlyIfLost && !event.lost) return { kind: 'dropped', why: 'notLost' }
  if (event.kind === 'shown') return state.kind === 'waiting' ? { kind: 'focused' } : state
  if (state.kind !== 'afterRender') return state
  return event.found ? { kind: 'focused' } : { kind: 'waiting', onlyIfLost: state.onlyIfLost }
}

let pending: (() => void) | null = null

const lostNow = () => !document.activeElement || document.activeElement === document.body

/** Focuses `find()`'s element after the render that follows the action, as `FocusRequest` says. */
export function focusWhenShown(find: () => HTMLElement | null, options?: FocusOptions, onlyIfLost = false) {
  pending?.()
  let state: FocusRequest = { kind: 'afterRender', onlyIfLost }
  let observer: MutationObserver | null = null
  const step = (event: FocusEvent) => {
    state = nextFocus(state, event)
    if (state.kind === 'focused') { stop(); find()?.focus(options) }
    else if (state.kind === 'dropped') stop()
    else if (state.kind === 'waiting' && !observer) {
      observer = new MutationObserver(() => { if (find()) step({ kind: 'shown', lost: lostNow() }) })
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'inert'] })
    }
  }
  const pressed = () => step({ kind: 'person', how: 'press' })
  const moved = () => step({ kind: 'moved' })
  const frame = requestAnimationFrame(() => step({ kind: 'frame', found: !!find(), lost: lostNow() }))
  const stopKeys = keyRouter.add({ phase: 'early', order: KEY_ORDER.wait, handle: () => { step({ kind: 'person', how: 'key' }) } })
  const stop = () => {
    cancelAnimationFrame(frame)
    observer?.disconnect()
    window.removeEventListener('pointerdown', pressed, true)
    window.removeEventListener('focusin', moved, true)
    stopKeys()
    if (pending === superseded) pending = null
  }
  const superseded = () => step({ kind: 'superseded' })
  window.addEventListener('pointerdown', pressed, true)
  window.addEventListener('focusin', moved, true)
  pending = superseded
}
