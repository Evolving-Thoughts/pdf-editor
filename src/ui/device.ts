import { useSyncExternalStore } from 'react'
import { PHONE_WIDTH } from './foilPanelPreference'
import { helpWording } from './helpContent'
import type { HelpWording } from '../core/help'
import { taskName, type NamedTask } from './tools'

/** Phone layout: the tab bar with its short words, the head of one row (T26.10). */
export const phoneQuery = () => window.matchMedia(`(max-width: ${PHONE_WIDTH}px)`)
export const isPhoneLayout = () => phoneQuery().matches
/** A mouse or trackpad is there, which usually comes with a keyboard: only then do key overviews help on a phone-sized screen. */
const FINE_POINTER = '(any-hover: hover) and (any-pointer: fine)'
/** Keys are worth naming: on every wider layout, and on a phone with a mouse or trackpad. */
export const keysAtHand = () => !isPhoneLayout() || window.matchMedia(FINE_POINTER).matches

const follow = (queries: string[]) => (change: () => void) => {
  const lists = queries.map(query => window.matchMedia(query))
  lists.forEach(list => list.addEventListener('change', change))
  return () => lists.forEach(list => list.removeEventListener('change', change))
}
const followPhone = follow([`(max-width: ${PHONE_WIDTH}px)`])
const followKeys = follow([`(max-width: ${PHONE_WIDTH}px)`, FINE_POINTER])

export const usePhoneLayout = () => useSyncExternalStore(followPhone, isPhoneLayout)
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
