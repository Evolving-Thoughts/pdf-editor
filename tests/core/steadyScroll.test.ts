import { expect, test } from 'vitest'
import { changesOutsideContent, followContent, placePageTop, scrollBefore, steadyTail, UNMEASURED } from '../../src/core/steadyScroll'

test('the first measurement only remembers where the content starts', () => {
  expect(followContent(UNMEASURED, 130)).toEqual({ origin: { kind: 'measured', top: 130 }, scrollBy: 0 })
})

test('a bar that pushes the content down is taken along by the scroll, so the reading point stays', () => {
  // Docking: the strip adds 74 px above the content.
  expect(followContent({ kind: 'measured', top: 130 }, 204)).toEqual({ origin: { kind: 'measured', top: 204 }, scrollBy: 74 })
  // Undocking gives the room back.
  expect(followContent({ kind: 'measured', top: 204 }, 130)).toEqual({ origin: { kind: 'measured', top: 130 }, scrollBy: -74 })
})

test('sub-pixel noise does not scroll', () => {
  expect(followContent({ kind: 'measured', top: 130 }, 130.3)).toEqual({ origin: { kind: 'measured', top: 130 }, scrollBy: 0 })
})

test('the same origin seen twice scrolls once: the change is followed right after the commit, the resize observer later finds nothing to do', () => {
  const docked = followContent({ kind: 'measured', top: 128 }, 178)
  expect(docked.scrollBy).toBe(50)
  expect(followContent(docked.origin, 178)).toEqual({ origin: docked.origin, scrollBy: 0 })
})

test('only changes outside the scrolled content can move where it starts', () => {
  const inside = (target: string) => target.startsWith('page')
  expect(changesOutsideContent(['page-1', 'page-1-shape'], inside)).toBe(false)
  expect(changesOutsideContent(['page-1', 'dock-strip'], inside)).toBe(true)
  expect(changesOutsideContent([], inside)).toBe(false)
})

test('a view that takes over puts the page where it stood: the scroll moves it from its own place to the one handed over', () => {
  // Text ändern: its head pushes the page to 171 px, in the document it stood at 80 px.
  expect(placePageTop(80, 171, { top: 0, max: 600 })).toEqual({ top: 91, tail: 0 })
  // Back in the document, which is scrolled already.
  expect(placePageTop(-80, 40, { top: 200, max: 3000 })).toEqual({ top: 320, tail: 0 })
})

test('without room to scroll that far, the content gets the missing room below it', () => {
  // A small page on a phone: the scroller can go 30 px, the page needs 197 px.
  expect(placePageTop(-32, 165, { top: 0, max: 30 })).toEqual({ top: 197, tail: 167 })
})

test('above the start of the content the page cannot go: it stays at the start, no room is added', () => {
  expect(placePageTop(171, 80, { top: 0, max: 900 })).toEqual({ top: 0, tail: 0 })
  expect(placePageTop(171, 80, { top: 40, max: 900 })).toEqual({ top: 0, tail: 0 })
})

test('a page shorter than the view needs the room up to the end of the view as well', () => {
  // The content ends 30 px above the end of the view.
  expect(placePageTop(128, 165, { top: 0, max: -30 })).toEqual({ top: 37, tail: 67 })
})

test('a view that grows past the end of the content has had its scroll cut back: following starts from where the reader had it', () => {
  // „Mehr dazu“ closes: the view grows by 213 px, the browser cuts the scroll from 304 to its new end, 162.
  expect(scrollBefore(162, 304, 162)).toBe(304)
  // Nothing was cut: the scroll is where it is.
  expect(scrollBefore(304, 304, 375)).toBe(304)
  // The reader scrolled up meanwhile, not to the end: that counts.
  expect(scrollBefore(100, 304, 375)).toBe(100)
  // Scrolled down further than known (set by the app before the scroll event came): the new place counts.
  expect(scrollBefore(91, 0, 162)).toBe(91)
})

test('following past the end of the content takes the missing room below it, and scrolling up gives it back', () => {
  // The head grows by 354 px on a phone; the content lets the view scroll 30 px.
  expect(steadyTail(354, 30)).toBe(324)
  // Back up: the room shrinks with the scroll, so the view never has to cut the scroll back.
  expect(steadyTail(200, 30)).toBe(170)
  expect(steadyTail(20, 30)).toBe(0)
})
