// The running number of drafts sharing a file name (framework-free, ADR-004): „Vertrag.pdf“, „Vertrag.pdf (2)“. It is fixed when
// a draft is made and stored with it, so deleting another entry changes no number. Number 1 shows the plain name.

export interface Numbered { id: string; name: string; createdAt: number; number?: number }

/** The number of a new draft beside these: one above the highest, so a number never names two drafts while the group lives. */
export function nextNumber(taken: Iterable<number | undefined>): number {
  let highest = 0
  for (const number of taken) if (number !== undefined && number > highest) highest = number
  return highest + 1
}

const byAge = (a: Numbered, b: Numbered) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)

/**
 * Numbers for drafts saved before numbers were stored. Each keeps the number it was shown with until now, its place by age among
 * all drafts of its name, unless another draft holds that number already; then it gets the next one.
 */
export function missingNumbers(drafts: readonly Numbered[]): Map<string, number> {
  const groups = new Map<string, Numbered[]>()
  for (const draft of drafts) groups.set(draft.name, [...(groups.get(draft.name) ?? []), draft])
  const numbers = new Map<string, number>()
  for (const group of groups.values()) {
    const taken = new Set(group.flatMap(draft => draft.number === undefined ? [] : [draft.number]))
    for (const [place, draft] of [...group].sort(byAge).entries()) {
      if (draft.number !== undefined) continue
      const number = taken.has(place + 1) ? nextNumber(taken) : place + 1
      taken.add(number)
      numbers.set(draft.id, number)
    }
  }
  return numbers
}

/** The number each draft is shown with: its stored one; one missing or held twice (two tabs made a draft at once) gets the next. */
export function shownNumbers(drafts: readonly Numbered[]): Map<string, number> {
  const filled = missingNumbers(drafts)
  const groups = new Map<string, Numbered[]>()
  for (const draft of drafts) groups.set(draft.name, [...(groups.get(draft.name) ?? []), draft])
  const shown = new Map<string, number>()
  for (const group of groups.values()) {
    const used = new Set<number>(), all = group.map(draft => draft.number ?? filled.get(draft.id)!)
    for (const draft of [...group].sort(byAge)) {
      let number = draft.number ?? filled.get(draft.id)!
      if (used.has(number)) number = nextNumber([...all, ...used])
      used.add(number)
      shown.set(draft.id, number)
    }
  }
  return shown
}
