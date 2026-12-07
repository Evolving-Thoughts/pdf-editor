import { expect, test } from 'vitest'
import { isLinked, linkTo, NO_LINK, unlink } from '../../src/ui/noteLink'

test('pointer and keyboard each light up one comment, pin and note together', () => {
  let link = linkTo('focus', 'a')(NO_LINK)
  link = linkTo('hover', 'b')(link)
  expect(isLinked(link, 'a')).toBe(true)
  expect(isLinked(link, 'b')).toBe(true)
  expect(isLinked(link, 'c')).toBe(false)
  // The pointer leaves b: the focus stays on a.
  link = unlink('hover', 'b')(link)
  expect(link).toEqual({ hover: null, focus: 'a' })
})

test('leaving a comment the pointer already moved on from changes nothing', () => {
  // From the pin straight onto its note: the note's enter can come before the pin's leave.
  const link = linkTo('hover', 'note')(linkTo('hover', 'pin')(NO_LINK))
  expect(unlink('hover', 'pin')(link)).toBe(link)
  expect(linkTo('hover', 'note')(link)).toBe(link)
})
