/**
 * Tooltips of the app's own (T26.12): on hover after a short wait, at once on keyboard focus, on touch by a long press.
 * One tooltip at a time, for one control; the state says which and why it shows, so hover, focus and touch cannot mix.
 */

/** Why a tip shows: the pointer rests on the control, the keyboard focus is on it, a finger holds it, or let go of it a moment ago. */
export type TipCause = 'hover' | 'focus' | 'press' | 'release'

export type TipState<T> =
  | { kind: 'hidden' }
  /** The pointer rests on the control; the tip follows after `HOVER_DELAY_MS`. */
  | { kind: 'waiting'; target: T }
  /** A finger holds the control; after `LONG_PRESS_MS` it is a long press and the tip shows. */
  | { kind: 'pressing'; target: T }
  | { kind: 'shown'; target: T; cause: TipCause }
  /** The pointer left a hover tip; for `LEAVE_GRACE_MS` it may still reach the tip itself (WCAG 1.4.13 hoverable). */
  | { kind: 'leaving'; target: T }
  /** Clicked or dismissed (Esc, typing, scrolling, a popover opening): no tip for this control until pointer and focus have left it. */
  | { kind: 'quiet'; target: T }

export type TipEvent<T> =
  | { type: 'enter'; target: T }
  | { type: 'leave'; target: T }
  /** The pointer is on the tip itself. */
  | { type: 'onTip' }
  | { type: 'focus'; target: T; visible: boolean }
  | { type: 'blur'; target: T }
  | { type: 'press'; target: T; touch: boolean }
  /** The finger let go, moved away or the press was cancelled. */
  | { type: 'release' }
  /** The timer of the current state ran out (`tipTimer`). */
  | { type: 'elapsed' }
  | { type: 'dismiss' }
  /** The control left the page or can no longer have a tip. */
  | { type: 'gone' }

export const TIP_HIDDEN: TipState<never> = { kind: 'hidden' }
export const HOVER_DELAY_MS = 500
export const LONG_PRESS_MS = 500
export const LEAVE_GRACE_MS = 150
export const RELEASE_HOLD_MS = 1500

const targetOf = <T>(state: TipState<T>): T | null => state.kind === 'hidden' ? null : state.target

export function tipStep<T>(state: TipState<T>, event: TipEvent<T>): TipState<T> {
  const target = targetOf(state)
  switch (event.type) {
    case 'enter':
      if (target === event.target && (state.kind === 'quiet' || state.kind === 'waiting' || state.kind === 'shown')) return state
      if (state.kind === 'shown' && state.cause !== 'hover') return state
      if (state.kind === 'pressing') return state
      if (state.kind === 'leaving' || (state.kind === 'shown' && state.cause === 'hover')) return { kind: 'shown', target: event.target, cause: 'hover' }
      return { kind: 'waiting', target: event.target }
    case 'leave':
      if (target !== event.target) return state
      if (state.kind === 'waiting' || state.kind === 'quiet') return TIP_HIDDEN
      if (state.kind === 'shown' && state.cause === 'hover') return { kind: 'leaving', target: event.target }
      return state
    case 'onTip':
      return state.kind === 'leaving' ? { kind: 'shown', target: state.target, cause: 'hover' } : state
    case 'focus':
      // Focus only fires when it arrives, so even on a quiet control it is a new question.
      if (!event.visible) return state
      return { kind: 'shown', target: event.target, cause: 'focus' }
    case 'blur':
      if (target !== event.target) return state
      if ((state.kind === 'shown' && state.cause === 'focus') || state.kind === 'quiet') return TIP_HIDDEN
      return state
    case 'press':
      return event.touch ? { kind: 'pressing', target: event.target } : { kind: 'quiet', target: event.target }
    case 'release':
      if (state.kind === 'pressing') return TIP_HIDDEN
      if (state.kind === 'shown' && state.cause === 'press') return { kind: 'shown', target: state.target, cause: 'release' }
      return state
    case 'elapsed':
      if (state.kind === 'waiting') return { kind: 'shown', target: state.target, cause: 'hover' }
      if (state.kind === 'pressing') return { kind: 'shown', target: state.target, cause: 'press' }
      if (state.kind === 'leaving' || (state.kind === 'shown' && state.cause === 'release')) return TIP_HIDDEN
      return state
    case 'dismiss':
      return target === null ? TIP_HIDDEN : { kind: 'quiet', target }
    case 'gone':
      return TIP_HIDDEN
  }
}

/** The tip on screen, if any: a leaving tip still stands. */
export function tipShown<T>(state: TipState<T>): { target: T; cause: TipCause } | null {
  if (state.kind === 'shown') return { target: state.target, cause: state.cause }
  if (state.kind === 'leaving') return { target: state.target, cause: 'hover' }
  return null
}

/** How long the current state waits before `elapsed`; null when it waits for the person. */
export function tipTimer<T>(state: TipState<T>): number | null {
  if (state.kind === 'waiting') return HOVER_DELAY_MS
  if (state.kind === 'pressing') return LONG_PRESS_MS
  if (state.kind === 'leaving') return LEAVE_GRACE_MS
  if (state.kind === 'shown' && state.cause === 'release') return RELEASE_HOLD_MS
  return null
}

export interface Box { left: number; top: number; right: number; bottom: number }
export interface TipPlace {
  left: number
  top: number
  /** Below or beside the control; `above` when it had to go over it. */
  side: 'below' | 'right' | 'left'
  above: boolean
  /** Where the arrow points, from the tip's left edge (below/above) or top edge (beside). */
  arrow: number
}

const GAP = 8
const EDGE = 8
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/**
 * Where a tip stands: below the control, centred on it, above it when there is no room (phone tab bar). A control in a bar
 * keeps the tip outside the bar (`clear`), so it never covers the bar's other controls; in a menu or the page rail it stands
 * beside them (`beside`), at the height of the entry, else above or below the menu.
 */
export function placeTip(anchor: Box, size: { width: number; height: number }, view: { width: number; height: number },
  options: { clear?: Box; beside?: boolean } = {}): TipPlace {
  const room = options.clear ?? anchor
  if (options.beside) {
    const top = clamp((anchor.top + anchor.bottom) / 2 - size.height / 2, EDGE, view.height - EDGE - size.height)
    const arrow = clamp((anchor.top + anchor.bottom) / 2 - top, 12, size.height - 12)
    if (room.right + GAP + size.width <= view.width - EDGE) return { left: room.right + GAP, top, side: 'right', above: false, arrow }
    if (room.left - GAP - size.width >= EDGE) return { left: room.left - GAP - size.width, top, side: 'left', above: false, arrow }
  }
  const centre = (anchor.left + anchor.right) / 2
  const left = clamp(centre - size.width / 2, EDGE, view.width - EDGE - size.width)
  const arrow = clamp(centre - left, 12, size.width - 12)
  const below = room.bottom + GAP, above = room.top - GAP - size.height
  // A menu without room beside it is a sheet at the bottom (phones): over the entry itself, above the finger, never over the
  // tab bar under it nor away at the sheet's top (T26.13).
  const aboveEntry = anchor.top - GAP - size.height
  if (options.beside && aboveEntry >= EDGE) return { left, top: aboveEntry, side: 'below', above: true, arrow }
  if (below + size.height <= view.height - EDGE) return { left, top: below, side: 'below', above: false, arrow }
  if (above >= EDGE) return { left, top: above, side: 'below', above: true, arrow }
  return { left, top: clamp(below, EDGE, view.height - EDGE - size.height), side: 'below', above: false, arrow }
}

export const TIP_ID = 'app-tip'
/** A copy of the control's own `aria-description`, which `aria-describedby` would otherwise hide. */
export const TIP_MORE_ID = 'app-tip-more'

const ids = (value: string | null) => (value ?? '').split(/\s+/).filter(Boolean)

/** The control's `aria-describedby` with the tip added after what is there; a tip that only repeats the name stays unlinked. */
export function linkTip(control: { describedBy: string | null; description: string | null; name: string }, tip: string): { describedBy: string | null; more: string | null } {
  if (tip.trim() === control.name.trim()) return { describedBy: control.describedBy, more: null }
  const own = ids(control.describedBy).filter(id => id !== TIP_ID && id !== TIP_MORE_ID)
  const more = !own.length && control.description && control.description.trim() !== tip.trim() ? control.description : null
  return { describedBy: [...own, TIP_ID, ...(more ? [TIP_MORE_ID] : [])].join(' '), more }
}

/** Takes the tip out again; whatever the control set meanwhile stays. */
export function unlinkTip(describedBy: string | null): string | null {
  const own = ids(describedBy).filter(id => id !== TIP_ID && id !== TIP_MORE_ID)
  return own.length ? own.join(' ') : null
}
