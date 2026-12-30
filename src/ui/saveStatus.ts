import type { AutoSave } from '../core/persistence/autoSave'
import { getLocale, intlLocale, t } from '../i18n'

const SAVE_TIME: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }
const SAVE_DAY_TIME: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }
/** „10:42“ for today, with the day for an older draft; in the chosen language. */
export const saveTime = (at: number) =>
  new Intl.DateTimeFormat(intlLocale(getLocale()), new Date(at).toDateString() === new Date().toDateString() ? SAVE_TIME : SAVE_DAY_TIME).format(at)

interface SaveStatusInput {
  /** A save the user asked for, while it is current. */
  manual: 'saving' | 'saved' | 'failed' | null
  auto: AutoSave
  /** Time of the last stored state, e.g. „10:42“. */
  time: string | null
  /** Saving waits for pages that could not be built (T35). */
  heldForPages?: boolean
  /** Something changed or was typed since the last write, which waits for its moment: nothing is called saved yet. */
  pending?: boolean
  /** Text in a field that no save covers until it is taken (a fragment in „Text ändern“). */
  loose?: boolean
  /** No open vault (T39.1): nothing is saved. `none` without a vault (said only once there is something to lose), `locked` with
   *  a locked one. */
  vault?: 'open' | 'none' | 'locked'
  /** The document differs from the file as opened (a reopened draft with edits, too): phones then do not say „Unverändert“. */
  edited?: boolean
}

export interface SaveStatusLine {
  text: string | null
  /** Automatic saving speaks only when something changes for the person. */
  quiet: boolean
  /** Said once as an alert, shown instead of the text. */
  problem: string | null
  icon: 'check' | 'device' | 'lock'
  /** Phones (T27.4): the word or two before „nur auf diesem Gerät“; null while a problem is shown. */
  brief: string | null
  /** Nothing is saved: phones say `brief` alone, whole, and not where a saved state would lie. */
  unsaved?: true
  /** The time the line names, which phones show behind ⓘ instead. */
  at: string | null
  /** The storage is full: „Zuletzt bearbeitet“, where older entries can go, helps; trying again does not. */
  full?: true
}

export const onDeviceWords = () => t.pages.save.onDevice
/** Ends every line about a stored state; phones always show it, after a shorter word (T27.4). */
export const onDevice = () => ` · ${onDeviceWords()}`

const PROBLEM = { text: null, quiet: false, icon: 'device', brief: null, at: null } as const

/** The footer line about saving: what the user asked for first, then the automatic save; a newer failure or pending write
 *  before an older „Gespeichert“. */
export function saveStatus({ manual, auto, time, heldForPages = false, pending = false, loose = false, vault = 'open', edited = false }: SaveStatusInput): SaveStatusLine {
  // Said in the line, not as an alert: it is the chosen state, not a failure.
  if (vault === 'none') return edited || loose
    ? { text: t.vault.lineNone, quiet: true, problem: null, icon: 'device', brief: t.vault.lineBriefNone, unsaved: true, at: null }
    : { text: t.pages.save.unchanged, quiet: true, problem: null, icon: 'device', brief: t.pages.save.unchanged, unsaved: true, at: null }
  if (vault === 'locked') return { text: t.vault.lineLocked, quiet: true, problem: null, icon: 'lock', brief: t.vault.lineBriefNone, unsaved: true, at: null }
  const at = time ? ` · ${time}` : '', words = t.pages.save, where = onDevice()
  if (heldForPages) return { ...PROBLEM, problem: words.heldForPages }
  // Every failed save also ends the automatic one, so the reason stands there.
  if (manual !== 'saving' && auto.kind === 'failed' && auto.full) return { ...PROBLEM, problem: words.full, full: true }
  if (manual === 'failed') return { ...PROBLEM, problem: words.manualFailed }
  if (manual === 'saving') return { text: words.saving, quiet: false, problem: null, icon: 'device', brief: words.savingBrief, at: null }
  if (auto.kind === 'failed') return { ...PROBLEM, problem: words.autoFailed }
  if (loose) return { text: words.loose, quiet: true, problem: null, icon: 'device', brief: t.vault.lineBriefNone, unsaved: true, at: null }
  // Typed or changed, not written yet: the time of an older save would claim too much (Claude 1).
  if (pending) return { text: `${words.active}${where}`, quiet: true, problem: null, icon: 'device', brief: edited ? words.edited : words.unchanged, at: null }
  // After a newer failure or what still waits: „Gespeichert“ speaks of an older state (Codex 8).
  if (manual === 'saved') return { text: `${words.saved(at)}${where}`, quiet: false, problem: null, icon: 'check', brief: words.savedBrief, at: time }
  if (auto.kind === 'saved' && auto.recovered) return { text: `${words.recovered(at)}${where}`, quiet: false, problem: null, icon: 'check', brief: words.savedBrief, at: time }
  if (auto.kind === 'saved' && time) return { text: `${words.auto(at)}${where}`, quiet: true, problem: null, icon: 'device', brief: words.savedBrief, at: time }
  return { text: `${words.active}${where}`, quiet: true, problem: null, icon: 'device', brief: edited ? words.edited : words.unchanged, at: null }
}
