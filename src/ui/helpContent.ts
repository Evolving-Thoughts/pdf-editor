import { helpSections, wordedSections, type HelpSection, type HelpTopic, type HelpWording } from '../core/help'
import { SHORTCUT_GROUPS } from './shortcuts'
import { isNamedTask, taskName } from './tools'

/** The guides from src/help, one file per section (T26.17), still with their placeholders; a broken file stops the build's tests, not the reader. */
export const HELP: HelpSection[] = helpSections(import.meta.glob<string>('../help/*.md', { query: '?raw', import: 'default', eager: true }))

/** How the help speaks on a device (T27.4), with the task names from `tools.ts`. */
export const helpWording = (phone: boolean, keys: boolean): HelpWording =>
  ({ phone, keys, name: task => isNamedTask(task) ? taskName(task, phone) : null })

/** The guides as this device reads them; the other layout's words are searched too, so „Unterschreiben“ finds „Signieren“. */
export const helpFor = (wording: HelpWording): HelpSection[] =>
  wordedSections(HELP, wording, [helpWording(!wording.phone, true)])

export const helpTitle = (topic: HelpTopic, wording: HelpWording): string =>
  wordedSections(HELP.filter(section => section.id === topic), { ...wording, keys: true })[0].title

/** What the key list shows, so a search for „Strg“ or „Rückgängig“ finds the section that lists it. */
export const HELP_EXTRA_TEXT: Partial<Record<HelpTopic, string>> = {
  tastenkuerzel: SHORTCUT_GROUPS.flatMap(group => [group.title, ...group.rows.map(row => `${row.keys.join(' ')} ${row.label}`)]).join(' '),
}
