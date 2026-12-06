import { expect, test } from 'vitest'
import { donorsFor, glyphStep, NO_SEARCH, searchPhase, unsearched } from '../../src/core/sourceText/glyphSearch'
import type { EditFont } from '../../src/core/sourceText/editModel'

const font = (name: string): EditFont => ({ name, codeBytes: 2, bbox: [0, 0, 1, 1], advances: [], boxes: [], insertable: [], outlines: [] })
const pageA = new ArrayBuffer(1), pageB = new ArrayBuffer(1)

test('a missing character is searched once, then found or absent', () => {
  let s = glyphStep(NO_SEARCH, { type: 'scope', scope: pageA })
  expect(unsearched(s, 'p1', ['ß', '–'])).toEqual(['ß', '–'])
  s = glyphStep(s, { type: 'search', scope: pageA, block: 'p1', chars: ['ß', '–'] })
  const run = s.run
  expect(searchPhase(s, 'p1', ['ß', '–'])).toBe('searching')
  expect(unsearched(s, 'p1', ['ß', '–'])).toEqual([])
  s = glyphStep(s, { type: 'answer', scope: pageA, run, block: 'p1', fonts: new Map([['ß', font('B+Noto')], ['–', null]]) })
  expect(donorsFor(s, 'p1').map(f => f.name)).toEqual(['B+Noto'])
  expect(searchPhase(s, 'p1', ['–'])).toBe('absent')
  expect(donorsFor(s, 'p2')).toEqual([])
})
test('an answer for another page source or an older search is dropped', () => {
  let s = glyphStep(glyphStep(NO_SEARCH, { type: 'scope', scope: pageA }), { type: 'search', scope: pageA, block: 'p1', chars: ['ß'] })
  const old = s.run
  s = glyphStep(s, { type: 'scope', scope: pageB })
  expect(unsearched(s, 'p1', ['ß'])).toEqual(['ß'])
  s = glyphStep(s, { type: 'answer', scope: pageA, run: old, block: 'p1', fonts: new Map([['ß', font('B+Noto')]]) })
  expect(donorsFor(s, 'p1')).toEqual([])
  s = glyphStep(s, { type: 'search', scope: pageB, block: 'p1', chars: ['ß'] })
  s = glyphStep(s, { type: 'answer', scope: pageB, run: old, block: 'p1', fonts: new Map([['ß', font('B+Noto')]]) })
  expect(searchPhase(s, 'p1', ['ß'])).toBe('searching')
})
test('a failed search counts as absent, so the reason is shown instead of waiting forever', () => {
  let s = glyphStep(glyphStep(NO_SEARCH, { type: 'scope', scope: pageA }), { type: 'search', scope: pageA, block: 'p1', chars: ['ß'] })
  s = glyphStep(s, { type: 'failed', scope: pageA, run: s.run, block: 'p1', chars: ['ß'] })
  expect(searchPhase(s, 'p1', ['ß'])).toBe('absent')
})
test('the same lending font is kept once per paragraph', () => {
  const lend = font('B+Noto')
  let s = glyphStep(glyphStep(NO_SEARCH, { type: 'scope', scope: pageA }), { type: 'search', scope: pageA, block: 'p1', chars: ['ß', 'ü'] })
  s = glyphStep(s, { type: 'answer', scope: pageA, run: s.run, block: 'p1', fonts: new Map([['ß', lend], ['ü', lend]]) })
  expect(donorsFor(s, 'p1')).toHaveLength(1)
})
