import { say } from '../../src/i18n'
import { expect, test } from 'vitest'
import { pushPlan, pushShift } from '../../src/core/sourceText/pushDown'

const page = { left: 0, right: 600, bottom: 0, top: 800 }
const box = (left: number, bottom: number, right: number, top: number) => ({ left, right, bottom, top })
// Edited paragraph 700–740, leading 14; § 4 and § 5 follow in the same column.
const base = {
  block: box(50, 700, 300, 740),
  leading: 14,
  shift: 14,
  items: [{ id: 'p4', box: box(50, 650, 290, 690) }, { id: 'p5', box: box(50, 600, 300, 640) }],
  fixed: [] as ReturnType<typeof box>[],
  limits: [page],
}

test('the following paragraphs of the column move together when the page has room below', () => {
  const plan = pushPlan(base)
  expect(plan).toMatchObject({ ok: true, moved: ['p4', 'p5'], shift: 14 })
  expect(plan.room).toBeCloseTo(600, 6)
})

test('not enough room at the bottom of the page: refused with the room there is', () => {
  const plan = pushPlan({ ...base, limits: [box(0, 590, 600, 800)] })
  expect(plan.ok).toBe(false)
  expect(plan.room).toBeCloseTo(10, 6)
  if (!plan.ok) expect(say(plan.reason)).toMatch(/nicht genug Platz/)
})

test('a footer far below stays and is the floor', () => {
  const footer = box(280, 40, 320, 52)
  expect(pushPlan({ ...base, fixed: [footer] })).toMatchObject({ ok: true, moved: ['p4', 'p5'] })
  expect(pushPlan({ ...base, fixed: [footer] }).room).toBeCloseTo(600 - 52 - 3, 6)
  const near = pushPlan({ ...base, fixed: [box(50, 586, 300, 595)] })
  expect(near.ok).toBe(false)
})

test('something that cannot move between the paragraphs (image, line, unproved text) refuses', () => {
  const plan = pushPlan({ ...base, fixed: [box(60, 643, 280, 647)] })
  expect(plan.ok).toBe(false)
  if (!plan.ok) expect(say(plan.reason)).toMatch(/nicht mitrücken/)
})

test('the paragraph right below moves after a wider gap when the grown text reaches it; a footer after it stays', () => {
  // Three empty lines (56 pt) between the edited paragraph and the next one.
  const items = [{ id: 'next', box: box(50, 604, 300, 644) }, { id: 'footer', box: box(280, 40, 320, 52) }]
  expect(pushPlan({ ...base, items, shift: 28 })).toMatchObject({ ok: true, moved: ['next'] })
  expect(pushPlan({ ...base, items: [{ id: 'far', box: box(50, 500, 300, 540) }], shift: 14 }).ok).toBe(false)
})

test('nothing below the paragraph: nothing can move up the room', () => {
  const plan = pushPlan({ ...base, items: [] })
  expect(plan.ok).toBe(false)
  if (!plan.ok) expect(say(plan.reason)).toMatch(/kein Absatz/)
})

test('a neighbouring column neither moves nor blocks', () => {
  const plan = pushPlan({ ...base, items: [...base.items, { id: 'right', box: box(340, 600, 560, 740) }] })
  expect(plan).toMatchObject({ ok: true, moved: ['p4', 'p5'] })
})

test('a moved paragraph stays inside its own clip', () => {
  const plan = pushPlan({ ...base, items: [base.items[0], { ...base.items[1], clip: box(40, 595, 310, 700) }] })
  expect(plan.ok).toBe(false)
  expect(plan.room).toBeCloseTo(5, 6)
})

test('the push is whole lines, plus at most one more line in half points when ink needs the distance', () => {
  expect(pushShift(2, 14, () => true)).toBe(28)
  expect(pushShift(1, 14, s => s >= 16.2)).toBe(16.5)
  expect(pushShift(1, 14, () => false)).toBeNull()
})
