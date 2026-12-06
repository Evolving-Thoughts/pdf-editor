import type { DraftSummary } from '../core/persistence/drafts'

export const pageCountText = (count: number) => `${count} ${count === 1 ? 'Seite' : 'Seiten'}`

const TIME = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' })
const DAY = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' })
const DAY_YEAR = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short', year: 'numeric' })
const startOfDay = (at: number) => new Date(at).setHours(0, 0, 0, 0)

/** „heute, 10:42“, „gestern, 10:42“, „3. Dez., 10:42“, and the year once it is not this year. */
export function draftTime(at: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000)
  const time = TIME.format(at)
  if (days === 0) return `heute, ${time}`
  if (days === 1) return `gestern, ${time}`
  const day = new Date(at).getFullYear() === new Date(now).getFullYear() ? DAY : DAY_YEAR
  return `${day.format(at)}, ${time}`
}

/**
 * The name each draft is shown with. Drafts sharing a file name get a running number
 * by age, the oldest keeps the plain name: „Vertrag.pdf“, „Vertrag.pdf (2)“.
 */
export function draftNames(drafts: readonly DraftSummary[]): Map<string, string> {
  const byName = new Map<string, DraftSummary[]>()
  for (const draft of drafts) byName.set(draft.name, [...(byName.get(draft.name) ?? []), draft])
  const names = new Map<string, string>()
  for (const [name, group] of byName) {
    const byAge = [...group].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    byAge.forEach((draft, index) => names.set(draft.id, index === 0 ? name : `${name} (${index + 1})`))
  }
  return names
}

/** When it was last saved and how long it is: „heute, 10:42 · 3 Seiten“. */
export function draftDetails(draft: DraftSummary, now = Date.now()): string {
  const when = draftTime(draft.updatedAt, now)
  return draft.pageCount === undefined ? when : `${when} · ${pageCountText(draft.pageCount)}`
}
