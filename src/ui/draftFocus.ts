/** After a row is removed, focus goes to the row now in its place, the one above, or the fallback. */
export function focusAfterRemoval(list: HTMLElement | null, index: number, fallback: () => HTMLElement | null | undefined) {
  requestAnimationFrame(() => {
    const rows = list?.isConnected ? list.querySelectorAll<HTMLElement>('.draft-open') : []
    ;(rows[index] ?? rows[index - 1] ?? fallback())?.focus()
  })
}
