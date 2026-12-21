// A state that is new fades in once (framework-free, ADR-004): „Geprüft · passt“ in „Text ändern“.

/** How a new state comes in: a short rise of a few pixels with the fade, or with reduced motion only the fade. */
export type AppearMotion = 'rise' | 'fade'
type AppearFrame = { opacity: number; transform?: string }

/** How far a new state rises into its place: barely, it only settles. */
export const APPEAR_RISE = 4

export function appearFrames(motion: AppearMotion): AppearFrame[] {
  return motion === 'rise'
    ? [{ opacity: 0, transform: `translateY(${APPEAR_RISE}px)` }, { opacity: 1, transform: 'none' }]
    : [{ opacity: 0 }, { opacity: 1 }]
}

/**
 * Which states have already come in. A state is an object made once when it happens (the session's `passed`, a head message):
 * the same one drawn again (another render, the page drawn anew, the label placed elsewhere) does not come in again.
 */
export class Appearances {
  private seen = new WeakSet<object>()
  /** True the first time `state` is asked for, so it is shown coming in exactly once. */
  first(state: object): boolean {
    if (this.seen.has(state)) return false
    this.seen.add(state)
    return true
  }
}
