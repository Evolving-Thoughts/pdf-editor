// „Absätze darunter nachrücken“ and why it fails at an edit (`pushWay`, the explanation `pushBlockedBy`).
import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { pushInputs, pushWay, type PushWay } from '../../src/core/sourceText/paragraphCheck'
import { editsNamed, type EditArea } from '../../src/core/sourceText/paragraphLocks'
import { pushPlan } from '../../src/core/sourceText/pushDown'
import type { EditModel } from '../../src/core/sourceText/editModel'
import type { PageRect } from '../../src/core/rects'
import { say, t } from '../../src/i18n'

const LEADING = 16
const PAGE: PageRect = { left: 0, right: 595, bottom: 0, top: 842 }
/** Three paragraphs, 18 pt apart: the edited one at the top, two that move with it. Page space, y up. */
const rects: PageRect[] = [
  { left: 60, right: 300, bottom: 690, top: 712 },
  { left: 60, right: 300, bottom: 650, top: 672 },
  { left: 60, right: 300, bottom: 610, top: 632 },
]
const model = (id: string, own: number): EditModel =>
  ({ id, leading: LEADING, space: { own: [own], limits: [PAGE], leading: LEADING, bandBottom: -3, bandTop: 11 } }) as unknown as EditModel
const models = [model('a', 0), model('b', 1), model('c', 2)]
const edit = (id: string, box: PageRect, kind: EditArea['kind'] = 'comment', number = 1): EditArea =>
  ({ id, kind, box, name: kind === 'comment' ? { kind, number, excerpt: 'Hier' } : { kind } })

const way = (areas: readonly EditArea[], fits = () => true, lines = 1) => pushWay(models[0], models, rects, lines, areas, fits)
/** The sentence the panel shows for a blocked push. */
const blockedText = (found: PushWay) => {
  if (found.kind !== 'blocked') return null
  const named = editsNamed(found.by)
  return found.by.length ? t.sourceText.ways.pushBlockedBy(say(named.text), named.many) : t.sourceText.ways.pushBlockedByEdits
}
const failsAlone = (area: EditArea, shift = LEADING) => !pushPlan(pushInputs(models[0], models, rects, shift, [area])!).ok

test('without edits the two paragraphs below move down together', () => {
  expect(way([])).toEqual({ kind: 'offer', shift: 16, moved: ['b', 'c'], free: 38 })
})

test('a comment close below the last paragraph that moves blocks the push, and the sentence names it', () => {
  const pin = edit('pin', { left: 60, right: 80, bottom: 590, top: 602 })
  const found = way([pin])
  expect(found).toEqual({ kind: 'blocked', by: [pin] })
  expect(blockedText(found)).toBe('Auf oder unter den folgenden Absätzen liegt Kommentar #1 „Hier“. Darunter rückt nichts.')
})

test('an edit far enough below leaves room, and the offer counts the free lines above it', () => {
  const found = way([edit('pin', { left: 60, right: 80, bottom: 560, top: 580 })])
  expect(found).toMatchObject({ kind: 'offer', shift: 16, moved: ['b', 'c'], free: 1 })
})

test('an edit on a paragraph that would move blocks it', () => {
  const sign = edit('sign', { left: 150, right: 250, bottom: 655, top: 668 }, 'signature')
  const found = way([sign])
  expect(found).toEqual({ kind: 'blocked', by: [sign] })
  expect(blockedText(found)).toBe('Auf oder unter den folgenden Absätzen liegt eine Unterschrift. Darunter rückt nichts.')
})

test('of several edits only those that alone block are named; one beside the paragraphs is not', () => {
  const beside = edit('beside', { left: 400, right: 450, bottom: 600, top: 700 }, 'image')
  const box = edit('box', { left: 100, right: 200, bottom: 600, top: 606 }, 'textbox')
  const pin = edit('pin', { left: 60, right: 80, bottom: 590, top: 602 }, 'comment', 2)
  const found = way([beside, box, pin])
  expect(found).toEqual({ kind: 'blocked', by: [box, pin] })
  expect(blockedText(found)).toBe('Auf oder unter den folgenden Absätzen liegen ein Textfeld und Kommentar #2 „Hier“. Darunter rückt nichts.')
  expect(way([beside])).toMatchObject({ kind: 'offer' })
})

test('more than two blocking edits are counted', () => {
  const pins = [70, 120, 170].map((x, i) => edit(`pin${i}`, { left: x, right: x + 20, bottom: 590, top: 602 }, 'comment', i + 1))
  expect(blockedText(way(pins))).toBe('Auf oder unter den folgenden Absätzen liegen 3 Kommentare (#1, #2 und #3). Darunter rückt nichts.')
})

test('when the paragraphs could not move even without the edits, the push plan says why, not the edits', () => {
  const last = pushWay(models[2], models, rects, 1, [edit('pin', { left: 60, right: 80, bottom: 590, top: 602 })], () => true)
  expect(last.kind).toBe('refused')
  expect(last.kind === 'refused' && say(last.reason)).toBe('Unter dem Absatz folgt kein Absatz, der nachrücken kann.')
})

test('room enough but the text still does not fit with the paragraphs moved: not enough, no edit named', () => {
  expect(way([], () => false)).toEqual({ kind: 'notEnough' })
})

test('the English sentence names the edits as well', () => {
  const named = editsNamed([edit('pin', { left: 60, right: 80, bottom: 590, top: 602 })])
  expect(say(named.text, 'en')).toBe('comment #1 “Hier”')
})

// Edits anywhere on the page, upright boxes of a few points to a third of the page.
const areaArb = fc.record({
  left: fc.integer({ min: 0, max: 560 }), bottom: fc.integer({ min: 0, max: 800 }),
  width: fc.integer({ min: 2, max: 200 }), height: fc.integer({ min: 2, max: 120 }),
  kind: fc.constantFrom<EditArea['kind']>('comment', 'textbox', 'image', 'signature', 'field', 'ink'),
})
const areasArb = fc.array(areaArb, { maxLength: 6 }).map(list => list.map(({ left, bottom, width, height, kind }, i) =>
  edit(`e${i}`, { left, right: left + width, bottom, top: bottom + height }, kind, i + 1)))

test('property: a blocked push names exactly the edits that alone block it, never none', () => {
  fc.assert(fc.property(areasArb, areas => {
    const found = way(areas)
    if (found.kind === 'offer') return areas.every(area => !failsAlone(area, found.shift))
    expect(found.kind).toBe('blocked')
    if (found.kind !== 'blocked') return
    // The push plan fails at edits one by one: if each alone leaves it, all together do too. So „Ergänzungen“ unnamed never shows.
    expect(found.by.length).toBeGreaterThan(0)
    expect(found.by).toEqual(areas.filter(area => failsAlone(area)))
  }), { numRuns: 400 })
})

test('property: the explanation does not depend on the order of the edits, and another edit never frees the push', () => {
  fc.assert(fc.property(areasArb, areaArb, fc.nat(), (areas, extraBox, turn) => {
    const k = areas.length ? turn % areas.length : 0, shuffled = [...areas.slice(k), ...areas.slice(0, k)].reverse()
    const found = way(areas), again = way(shuffled)
    const ids = (w: PushWay) => (w.kind === 'blocked' ? w.by.map(a => a.id).sort() : w.kind)
    expect(ids(again)).toEqual(ids(found))
    const extra = edit('extra', { left: extraBox.left, right: extraBox.left + extraBox.width, bottom: extraBox.bottom, top: extraBox.bottom + extraBox.height }, extraBox.kind)
    const more = way([...areas, extra])
    if (found.kind === 'blocked') {
      expect(more.kind).toBe('blocked')
      if (more.kind === 'blocked') expect(more.by.map(a => a.id)).toEqual(expect.arrayContaining(found.by.map(a => a.id)))
    }
  }), { numRuns: 300 })
})
