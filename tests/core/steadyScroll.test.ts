import { expect, test } from 'vitest'
import { changesOutsideContent, followContent, followAboveStart, handBack, leadFrames, placePageTop, scrollBefore, settleLead, steadyTail, UNMEASURED } from '../../src/core/steadyScroll'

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
  expect(placePageTop(80, 171, { top: 0, max: 600 })).toEqual({ top: 91, lead: 0, tail: 0 })
  // Back in the document, which is scrolled already.
  expect(placePageTop(-80, 40, { top: 200, max: 3000 })).toEqual({ top: 320, lead: 0, tail: 0 })
})

test('without room to scroll that far, the content gets the missing room below it', () => {
  // A small page on a phone: the scroller can go 30 px, the page needs 197 px.
  expect(placePageTop(-32, 165, { top: 0, max: 30 })).toEqual({ top: 197, lead: 0, tail: 167 })
})

test('a page handed over lower than the start of the content gets the missing room above it, so it does not jump up (T27.3)', () => {
  // The critique at 390 px: in the document the second page began at 368 px, Text ändern starts its page at 117 px.
  expect(placePageTop(368, 117, { top: 0, max: 160 })).toEqual({ top: 0, lead: 251, tail: 0 })
  // Measured while the view was scrolled: the start of the content is where the page stands at scroll 0.
  expect(placePageTop(171, 80, { top: 40, max: 900 })).toEqual({ top: 0, lead: 51, tail: 0 })
  // Exactly at the start: no room.
  expect(placePageTop(117, 117, { top: 0, max: 900 })).toEqual({ top: 0, lead: 0, tail: 0 })
})

test('room above that is there already counts as part of the start: placing again keeps what is needed', () => {
  // 251 px above the page already, the page at 368 px: placed at 300 px, 68 px less room above.
  expect(placePageTop(300, 368, { top: 0, max: 411, lead: 251 })).toEqual({ top: 0, lead: 183, tail: 0 })
  // Placed higher than the start: the room above goes, the scroll does the rest.
  expect(placePageTop(-100, 368, { top: 0, max: 411, lead: 251 })).toEqual({ top: 217, lead: 0, tail: 57 })
})

test('following a head that shrinks above a page with room above it: the room grows by what the scroll cannot do (T27.3)', () => {
  // „Absätze werden erkannt …“ leaves the phone's head: 25 px less head, the view stands at 0 with 251 px above the page.
  expect(followAboveStart(-25, 251)).toEqual({ top: 0, lead: 276 })
  // Without room above, the page stands at the start of the content and moves with it, as before.
  expect(followAboveStart(-25, 0)).toEqual({ top: 0, lead: 0 })
  // The scroll can do it: nothing changes above.
  expect(followAboveStart(40, 251)).toEqual({ top: 40, lead: 251 })
})

test('a page shorter than the view needs the room up to the end of the view as well', () => {
  // The content ends 30 px above the end of the view.
  expect(placePageTop(128, 165, { top: 0, max: -30 })).toEqual({ top: 37, lead: 0, tail: 67 })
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

test('once the page stood where the document showed it, the room above it goes: the page moves up to the start of the content (T28.2)', () => {
  // The critique at 390 px: 251 px above the page, the view at 0. The page rises by all of it, the scroll stays.
  expect(settleLead(251, 0)).toEqual({ top: 0, by: 251 })
  // The head grew meanwhile and the view followed by 25 px: the scroll goes back to the start, the page rises by the rest.
  expect(settleLead(251, 25)).toEqual({ top: 0, by: 226 })
  // Scrolled past the room: it goes with the scroll, the page does not move on screen.
  expect(settleLead(100, 300)).toEqual({ top: 200, by: 0 })
  // No room: nothing to do.
  expect(settleLead(0, 80)).toEqual({ top: 80, by: 0 })
})

test('the page rides up from where it stood, or with reduced motion fades out there and in at its place (T28.2)', () => {
  expect(leadFrames(251, 'ride')).toEqual([{ transform: 'translateY(251px)' }, { transform: 'none' }])
  expect(leadFrames(251, 'fade')).toEqual([
    { transform: 'translateY(251px)', opacity: 1 }, { transform: 'translateY(251px)', opacity: 0.2, offset: 0.5 },
    { transform: 'none', opacity: 0.2, offset: 0.5 }, { transform: 'none', opacity: 1 },
  ])
  // A move of less than a pixel is no move.
  expect(leadFrames(0.3, 'ride')).toEqual([])
  expect(leadFrames(0, 'fade')).toEqual([])
})

test('a page laid out lower than it was seen rides down from there (back from „Text ändern“, T28.2)', () => {
  expect(leadFrames(-251, 'ride')).toEqual([{ transform: 'translateY(-251px)' }, { transform: 'none' }])
  expect(leadFrames(-251, 'fade')[0]).toEqual({ transform: 'translateY(-251px)', opacity: 1 })
  expect(leadFrames(-0.3, 'ride')).toEqual([])
})

test('„Beenden“ gives the place from before the page rode up under the head, and says where it is seen now (T28.2)', () => {
  // The page stood at 380 px, rode up 251 px to 129 px under the head: back to 380, riding down from 129.
  expect(handBack(129, 251)).toEqual({ top: 380, from: 129 })
  // Scrolled meanwhile: the same distance is given back, so what was read stays in the same relation.
  expect(handBack(-300, 251)).toEqual({ top: -49, from: -300 })
  // No ride (or another page shown since): the page stays where „Text ändern“ shows it.
  expect(handBack(129, 0)).toEqual({ top: 129 })
})

test('„Beenden“ during the ride gives the same place: the page counts where it is laid out, it rides back from where it is seen', () => {
  // Laid out at 129 px, but still drawn 200 px lower on its way up: back to 380 as after the ride, riding down from 329.
  expect(handBack(129, 251, 329)).toEqual({ top: 380, from: 329 })
})
