import type { DraftSummary } from '../core/persistence/drafts'
import { getLocale, intlLocale, t } from '../i18n'

export const pageCountText = (count: number) => t.common.pages(count)

const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(intlLocale(getLocale()), options)
const TIME = { hour: '2-digit', minute: '2-digit' } as const
const DAY = { day: 'numeric', month: 'short' } as const
const DAY_YEAR = { day: 'numeric', month: 'short', year: 'numeric' } as const
const startOfDay = (at: number) => new Date(at).setHours(0, 0, 0, 0)

/** „heute, 10:42“, „gestern, 10:42“, „3. Dez., 10:42“, and the year once it is not this year. */
export function draftTime(at: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000)
  const time = format(TIME).format(at)
  if (days === 0) return t.drafts.today(time)
  if (days === 1) return t.drafts.yesterday(time)
  const day = new Date(at).getFullYear() === new Date(now).getFullYear() ? DAY : DAY_YEAR
  return `${format(day).format(at)}, ${time}`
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
