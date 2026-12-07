import { helpSections, type HelpSection, type HelpTopic } from '../core/help'
import { SHORTCUT_GROUPS } from './shortcuts'

/** The guides from src/help, one file per section (T26.17); a broken file stops the build's tests, not the reader. */
export const HELP: HelpSection[] = helpSections(import.meta.glob<string>('../help/*.md', { query: '?raw', import: 'default', eager: true }))

export const helpSection = (topic: HelpTopic): HelpSection => HELP.find(section => section.id === topic)!

/** What the key list shows, so a search for „Strg“ or „Rückgängig“ finds the section that lists it. */
export const HELP_EXTRA_TEXT: Partial<Record<HelpTopic, string>> = {
  tastenkuerzel: SHORTCUT_GROUPS.flatMap(group => [group.title, ...group.rows.map(row => `${row.keys.join(' ')} ${row.label}`)]).join(' '),
}
