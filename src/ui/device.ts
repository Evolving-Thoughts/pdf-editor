import { useSyncExternalStore } from 'react'
import { NARROW_PHONE_QUERY, PHONE_QUERY, TOUCH_OR_PHONE_QUERY } from './breakpoints'
import { helpWording } from './helpContent'
import type { HelpWording } from '../core/help'
import { taskName, type NamedTask } from './tools'

/** Phone layout: the tab bar with its short words, the head of one row (T26.10). */
const phoneQuery = () => window.matchMedia(PHONE_QUERY)
export const isPhoneLayout = () => phoneQuery().matches
/** A mouse or trackpad is there, which usually comes with a keyboard: only then do key overviews help on a phone-sized screen. */
const FINE_POINTER = '(any-hover: hover) and (any-pointer: fine)'
/** Keys are worth naming: on every wider layout, and on a phone with a mouse or trackpad. */
const keysAtHand = () => !isPhoneLayout() || window.matchMedia(FINE_POINTER).matches

const follow = (queries: string[]) => (change: () => void) => {
  const lists = queries.map(query => window.matchMedia(query))
  lists.forEach(list => list.addEventListener('change', change))
  return () => lists.forEach(list => list.removeEventListener('change', change))
}
const followPhone = follow([PHONE_QUERY])
const followKeys = follow([PHONE_QUERY, FINE_POINTER])

/** The narrowest phones (320–383 px, T28.5): bars move what is rare into „Mehr“ so that their row fits, as app.css does below 384. */
const isNarrowPhone = () => window.matchMedia(NARROW_PHONE_QUERY).matches
const followNarrow = follow([NARROW_PHONE_QUERY])

export const usePhoneLayout = () => useSyncExternalStore(followPhone, isPhoneLayout)
export const useNarrowPhone = () => useSyncExternalStore(followNarrow, isNarrowPhone)
export const useKeysAtHand = () => useSyncExternalStore(followKeys, keysAtHand)

/** The name a task carries on this device (T27.4), from the one source in `tools.ts`. */
export function useTaskName(): (task: NamedTask) => string {
  const phone = usePhoneLayout()
  return task => taskName(task, phone)
}

export function useHelpWording(): HelpWording {
  const phone = usePhoneLayout(), keys = useKeysAtHand()
  return helpWording(phone, keys)
}

/** Pins are drawn bigger on touch and narrow screens (`.comment-pin`): the size a new pin keeps off the others by. */
export const touchPins = () => window.matchMedia(TOUCH_OR_PHONE_QUERY).matches
const followTouchPins = follow([TOUCH_OR_PHONE_QUERY])
/** The same, followed across a resize or a change of pointer. */
export const useTouchPins = () => useSyncExternalStore(followTouchPins, touchPins)
