import { keyRouter, KEY_ORDER } from './keyRouter'

/**
 * One request to move the focus after an action (T27.8, T37). It waits for the render that follows the action (a frame), then
 * focuses its element, or waits for it to be added or shown (how long depends on the PDF worker, so there is no limit).
 * From the moment it is made, a press of the person ends it (they point elsewhere: a double click into a textbox right after
 * closing a dialog keeps its field), and so does the next request. A key before the frame ends it only once the focus moves
 * after it (Tab, Enter into a field); one that leaves the focus where it is (Space, then a letter) lets it go where the action
 * sends it. A focus moved without a key before the frame belongs to the action itself (a closed dialog gives it back) and
 * leaves the request alone. While waiting for an element still coming, any key and any move of the focus end it: whatever
 * moved it there (Tab, a screen reader's cursor, the app after something else) decided later. A new document ends it too: its
 * element belonged to the old one. `onlyIfLost`: only while the focus lies on the page body, checked when it would move.
 */
export type FocusRequest =
  /** `keyed`: the person pressed a key since the request was made. */
  | { kind: 'afterRender'; onlyIfLost: boolean; keyed?: boolean }
  | { kind: 'waiting'; onlyIfLost: boolean }
  | { kind: 'focused' }
  | { kind: 'dropped'; why: 'press' | 'key' | 'moved' | 'superseded' | 'document' | 'notLost' }

export type FocusEvent =
  /** The frame after the action; `found` whether the element is there, `lost` whether the focus lies on the page body. */
  | { kind: 'frame'; found: boolean; lost: boolean }
  /** The element came (added or shown) while waiting. */
  | { kind: 'shown'; lost: boolean }
  | { kind: 'person'; how: 'press' | 'key' }
  /** The focus moved to an element. */
  | { kind: 'moved' }
  /** A newer request was made. */
  | { kind: 'superseded' }
  /** Another document was opened or loaded. */
  | { kind: 'document' }

export function nextFocus(state: FocusRequest, event: FocusEvent): FocusRequest {
  if (state.kind === 'focused' || state.kind === 'dropped') return state
  if (event.kind === 'person') {
    if (event.how === 'press' || state.kind === 'waiting') return { kind: 'dropped', why: event.how }
    return { ...state, keyed: true }
  }
  if (event.kind === 'moved') {
    if (state.kind === 'waiting') return { kind: 'dropped', why: 'moved' }
    return state.keyed ? { kind: 'dropped', why: 'key' } : state
  }
  if (event.kind === 'superseded' || event.kind === 'document') return { kind: 'dropped', why: event.kind }
  if (state.onlyIfLost && !event.lost) return { kind: 'dropped', why: 'notLost' }
  if (event.kind === 'shown') return state.kind === 'waiting' ? { kind: 'focused' } : state
  if (state.kind !== 'afterRender') return state
  return event.found ? { kind: 'focused' } : { kind: 'waiting', onlyIfLost: state.onlyIfLost }
}

/** The request still open, if any: the next one, or a new document, ends it. */
let pending: ((event: FocusEvent) => void) | null = null

/** Another document took over (`DocumentSession.onDocument`): a request still open was about the old one. */
export function documentReplaced() {
  pending?.({ kind: 'document' })
}

const lostNow = () => !document.activeElement || document.activeElement === document.body

/** Focuses `find()`'s element after the render that follows the action, as `FocusRequest` says; `then` runs once it has the
 *  focus (a caret to place). */
export function focusWhenShown<E extends HTMLElement>(find: () => E | null, options?: FocusOptions, onlyIfLost = false, then?: (element: E) => void) {
  pending?.({ kind: 'superseded' })
  let state: FocusRequest = { kind: 'afterRender', onlyIfLost }
  let observer: MutationObserver | null = null
  const step = (event: FocusEvent) => {
    if (state.kind === 'focused' || state.kind === 'dropped') return
    state = nextFocus(state, event)
    if (state.kind === 'focused') {
      stop()
      const element = find()
      element?.focus(options)
      if (element && then) then(element)
    }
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
    if (pending === step) pending = null
  }
  window.addEventListener('pointerdown', pressed, true)
  window.addEventListener('focusin', moved, true)
  pending = step
  showInDevServer(() => ({ state, open: pending === step }))
}

/** Only in the dev server, for the smokes: `window.__focusRequest()` says the newest request's state as it is now, and whether
 *  it is still the open one (not yet ended, its listeners, key entry, frame and observer not yet taken down). */
function showInDevServer(now: () => { state: FocusRequest; open: boolean }) {
  if (!import.meta.env.DEV) return
  ;(window as { __focusRequest?: typeof now }).__focusRequest = now
}
