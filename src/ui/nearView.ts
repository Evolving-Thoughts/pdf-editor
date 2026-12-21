type Observer = Pick<IntersectionObserver, 'observe' | 'disconnect'>
type ObserverClass = new (callback: IntersectionObserverCallback, options: IntersectionObserverInit) => Observer

/** Reports whether `element` is near the view of `root`. A busy page may get several changes in one
 * callback (out, then back in after a resize); only the last one is the current state. */
export function watchNear(element: Element, root: Element | null, rootMargin: string, onChange: (near: boolean) => void,
  Observer: ObserverClass = IntersectionObserver): () => void {
  const observer = new Observer(entries => {
    const current = entries.filter(entry => entry.target === element).at(-1)
    if (current) onChange(current.isIntersecting)
  }, { root, rootMargin })
  observer.observe(element)
  return () => observer.disconnect()
}
