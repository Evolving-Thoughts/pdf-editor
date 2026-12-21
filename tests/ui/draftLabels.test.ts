import { expect, test } from 'vitest'
import type { DraftSummary } from '../../src/core/persistence/drafts'
import { draftDetails, draftNames, draftTime } from '../../src/ui/draftLabels'

const now = new Date(2026, 11, 3, 15, 0).getTime()
const draft = (id: string, name: string, createdAt: number, extra: Partial<DraftSummary> = {}): DraftSummary =>
  ({ id, name, createdAt, updatedAt: now, sizeBytes: 1, overlayCount: 0, ...extra })

test('times read as today, yesterday, a day, or a day with year', () => {
  expect(draftTime(new Date(2026, 11, 3, 10, 42).getTime(), now)).toBe('heute, 10:42')
  expect(draftTime(new Date(2026, 11, 2, 23, 5).getTime(), now)).toBe('gestern, 23:05')
  expect(draftTime(new Date(2026, 10, 28, 9, 0).getTime(), now)).toBe('28. Nov., 09:00')
  expect(draftTime(new Date(2025, 11, 24, 9, 0).getTime(), now)).toBe('24. Dez. 2025, 09:00')
})

test('drafts with the same name are numbered by age, the oldest keeps the plain name', () => {
  const names = draftNames([
    draft('c', 'Vertrag.pdf', 300), draft('a', 'Vertrag.pdf', 100), draft('x', 'Antrag.pdf', 200), draft('b', 'Vertrag.pdf', 200),
  ])
  expect(names.get('a')).toBe('Vertrag.pdf')
  expect(names.get('b')).toBe('Vertrag.pdf (2)')
  expect(names.get('c')).toBe('Vertrag.pdf (3)')
  expect(names.get('x')).toBe('Antrag.pdf')
})

test('a stored number names the draft, whatever was deleted before it; one held twice gets the next', () => {
  const names = draftNames([draft('b', 'Vertrag.pdf', 200, { number: 2 }), draft('c', 'Vertrag.pdf', 300, { number: 3 })])
  expect(names.get('b')).toBe('Vertrag.pdf (2)')
  expect(names.get('c')).toBe('Vertrag.pdf (3)')
  // Two tabs made a draft of the same name at once.
  const twice = draftNames([draft('d', 'A.pdf', 1, { number: 1 }), draft('e', 'A.pdf', 2, { number: 1 })])
  expect([twice.get('d'), twice.get('e')]).toEqual(['A.pdf', 'A.pdf (2)'])
})

test('details name the save time and the page count when the draft knows it', () => {
  expect(draftDetails(draft('a', 'A.pdf', 1, { updatedAt: new Date(2026, 11, 3, 10, 42).getTime(), pageCount: 3 }), now)).toBe('heute, 10:42 · 3 Seiten')
  expect(draftDetails(draft('a', 'A.pdf', 1, { pageCount: 1 }), now)).toBe('heute, 15:00 · 1 Seite')
  expect(draftDetails(draft('a', 'A.pdf', 1), now)).toBe('heute, 15:00')
})
