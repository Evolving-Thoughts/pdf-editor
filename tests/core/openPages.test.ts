import { expect, test } from 'vitest'
import { openElsewhere, pagesWithDrafts } from '../../src/core/sourceText/openPages'
import { keyOf } from '../../src/core/sourceText/session'

const drafts = [keyOf('p1', 'a'), keyOf('p1', 'b'), keyOf('p3', 'c')]

test('the pages holding open changes, each once', () => {
  expect(pagesWithDrafts(drafts)).toEqual(new Set(['p1', 'p3']))
  expect(pagesWithDrafts([])).toEqual(new Set())
})

test('open changes elsewhere: on any page but the one shown', () => {
  expect(openElsewhere(drafts, 'p2')).toBe(true)
  expect(openElsewhere(drafts, 'p1')).toBe(true)
  // Only the page shown holds them: nothing elsewhere.
  expect(openElsewhere([keyOf('p1', 'a'), keyOf('p1', 'b')], 'p1')).toBe(false)
  expect(openElsewhere([], 'p1')).toBe(false)
})
