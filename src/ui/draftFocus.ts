/**
 * After a row is removed, focus goes to the row now in its place, the one above, or the fallback.
 * The removed row may still be in the document (the list re-renders later, under load even after the next frame), so it never
 * counts: focus on it would be lost with it.
 */
export function focusAfterRemoval(list: HTMLElement | null, removed: Element | null, index: number, fallback: () => HTMLElement | null | undefined) {
  const rows = list?.isConnected ? [...list.querySelectorAll<HTMLElement>('.draft-open')].filter(row => !removed?.contains(row)) : []
  ;(rows[index] ?? rows[index - 1] ?? fallback())?.focus()
}
