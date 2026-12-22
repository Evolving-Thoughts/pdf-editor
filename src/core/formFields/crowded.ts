// Touch: ✓ and ✕ stand right of each suggested field, 40 px each (08-seitenverwaltung-formulare.css).
import type { Rect, Suggestion } from './detect'

const GAP = 4, WIDTH = 82, HEIGHT = 40

const meet = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** The suggestions whose ✓ and ✕ would cover another suggestion or its buttons at this zoom. */
export function crowdedActions(suggestions: readonly Pick<Suggestion, 'id' | 'rect'>[], zoom: number): Set<string> {
  const places = suggestions.map(({ id, rect }) => {
    const box = { left: rect.left * zoom, top: rect.top * zoom, right: rect.right * zoom, bottom: rect.bottom * zoom }
    const middle = (box.top + box.bottom) / 2, left = box.right + GAP
    return { id, box, actions: { left, right: left + WIDTH, top: middle - HEIGHT / 2, bottom: middle + HEIGHT / 2 } }
  })
  return new Set(places.filter(own => places.some(other => other !== own && (meet(own.actions, other.actions) || meet(own.actions, other.box)))).map(({ id }) => id))
}
