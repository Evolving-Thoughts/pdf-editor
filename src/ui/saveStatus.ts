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
}

/** Ends every line about a stored state; on phones it steps back so the line stays one line. */
export const ON_DEVICE = ' · nur auf diesem Gerät'

export const AUTO_SAVE_FAILED = 'Nicht gespeichert – dieser Browser nimmt den Entwurf gerade nicht an. Neuer Versuch bei der nächsten Änderung.'
export const MANUAL_SAVE_FAILED = 'Der Entwurf konnte nicht gespeichert werden. Bitte erneut versuchen.'

/** The footer line about saving: what the user asked for first, then the automatic save. */
export function saveStatus({ manual, auto, time }: SaveStatusInput): SaveStatusLine {
  const at = time ? ` · ${time}` : ''
  if (manual === 'error') return { text: null, quiet: false, problem: MANUAL_SAVE_FAILED, icon: 'device' }
  if (manual === 'saving') return { text: 'Entwurf wird gespeichert …', quiet: false, problem: null, icon: 'device' }
  if (manual === 'saved') return { text: `Entwurf gespeichert${at} · nur auf diesem Gerät`, quiet: false, problem: null, icon: 'check' }
  if (auto.kind === 'failed') return { text: null, quiet: false, problem: AUTO_SAVE_FAILED, icon: 'device' }
  if (auto.kind === 'saved' && auto.recovered) return { text: `Wieder gespeichert${at} · nur auf diesem Gerät`, quiet: false, problem: null, icon: 'check' }
  return { text: auto.kind === 'saved' && time ? `Automatisch gespeichert${at}${ON_DEVICE}` : `Automatisches Speichern ist aktiv${ON_DEVICE}`, quiet: true, problem: null, icon: 'device' }
}
