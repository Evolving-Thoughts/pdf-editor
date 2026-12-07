import type { AutoSave } from '../core/persistence/autoSave'

export interface SaveStatusInput {
  /** A save the user asked for, while it is current. */
  manual: 'saving' | 'saved' | 'error' | null
  auto: AutoSave
  /** Time of the last stored state, e.g. „10:42“. */
  time: string | null
}

export interface SaveStatusLine {
  text: string | null
  /** Automatic saving speaks only when something changes for the person. */
  quiet: boolean
  /** Said once as an alert, shown instead of the text. */
  problem: string | null
  icon: 'check' | 'device'
  /** Phones (T27.4): the word or two before „nur auf diesem Gerät“; null while a problem is shown. */
  brief: string | null
  /** The time the line names, which phones show behind ⓘ instead. */
  at: string | null
}

export const ON_DEVICE_WORDS = 'nur auf diesem Gerät'
/** Ends every line about a stored state; phones always show it, after a shorter word (T27.4). */
export const ON_DEVICE = ` · ${ON_DEVICE_WORDS}`

export const AUTO_SAVE_FAILED = 'Nicht gespeichert – dieser Browser nimmt den Entwurf gerade nicht an. Neuer Versuch bei der nächsten Änderung.'
export const MANUAL_SAVE_FAILED = 'Der Entwurf konnte nicht gespeichert werden. Bitte erneut versuchen.'

const PROBLEM = { text: null, quiet: false, icon: 'device', brief: null, at: null } as const

/** The footer line about saving: what the user asked for first, then the automatic save. */
export function saveStatus({ manual, auto, time }: SaveStatusInput): SaveStatusLine {
  const at = time ? ` · ${time}` : ''
  if (manual === 'error') return { ...PROBLEM, problem: MANUAL_SAVE_FAILED }
  if (manual === 'saving') return { text: 'Entwurf wird gespeichert …', quiet: false, problem: null, icon: 'device', brief: 'Speichert …', at: null }
  if (manual === 'saved') return { text: `Entwurf gespeichert${at}${ON_DEVICE}`, quiet: false, problem: null, icon: 'check', brief: 'Gespeichert', at: time }
  if (auto.kind === 'failed') return { ...PROBLEM, problem: AUTO_SAVE_FAILED }
  if (auto.kind === 'saved' && auto.recovered) return { text: `Wieder gespeichert${at}${ON_DEVICE}`, quiet: false, problem: null, icon: 'check', brief: 'Gespeichert', at: time }
  if (auto.kind === 'saved' && time) return { text: `Automatisch gespeichert${at}${ON_DEVICE}`, quiet: true, problem: null, icon: 'device', brief: 'Gespeichert', at: time }
  return { text: `Automatisches Speichern ist aktiv${ON_DEVICE}`, quiet: true, problem: null, icon: 'device', brief: 'Speichern an', at: null }
}
