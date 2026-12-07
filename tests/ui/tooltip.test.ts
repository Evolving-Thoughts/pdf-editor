import { describe, expect, test } from 'vitest'
import {
  HOVER_DELAY_MS, LEAVE_GRACE_MS, linkTip, LONG_PRESS_MS, placeTip, RELEASE_HOLD_MS, TIP_HIDDEN, TIP_ID, TIP_MORE_ID,
  tipShown, tipStep, tipTimer, unlinkTip, type TipState,
} from '../../src/ui/tooltip'

const run = (events: Parameters<typeof tipStep<string>>[1][], from: TipState<string> = TIP_HIDDEN) =>
  events.reduce((state, event) => tipStep(state, event), from)

describe('when a tooltip shows', () => {
  test('hover waits, then shows; leaving before that shows nothing', () => {
    const waiting = run([{ type: 'enter', target: 'a' }])
    expect(waiting).toEqual({ kind: 'waiting', target: 'a' })
    expect(tipShown(waiting)).toBeNull()
    expect(tipTimer(waiting)).toBe(HOVER_DELAY_MS)
    expect(tipShown(run([{ type: 'elapsed' }], waiting))).toEqual({ target: 'a', cause: 'hover' })
    expect(run([{ type: 'leave', target: 'a' }], waiting)).toEqual(TIP_HIDDEN)
  })

  test('moving on from a shown tip to the next control shows it at once (scanning a bar)', () => {
    const shown = run([{ type: 'enter', target: 'a' }, { type: 'elapsed' }, { type: 'leave', target: 'a' }, { type: 'enter', target: 'b' }])
    expect(tipShown(shown)).toEqual({ target: 'b', cause: 'hover' })
  })

  test('leaving keeps the tip a moment, so the pointer can move onto it; on it, it stays', () => {
    const leaving = run([{ type: 'enter', target: 'a' }, { type: 'elapsed' }, { type: 'leave', target: 'a' }])
    expect(leaving).toEqual({ kind: 'leaving', target: 'a' })
    expect(tipShown(leaving)).toEqual({ target: 'a', cause: 'hover' })
    expect(tipTimer(leaving)).toBe(LEAVE_GRACE_MS)
    expect(run([{ type: 'elapsed' }], leaving)).toEqual(TIP_HIDDEN)
    const onTip = run([{ type: 'onTip' }], leaving)
    expect(tipShown(onTip)).toEqual({ target: 'a', cause: 'hover' })
    expect(tipTimer(onTip)).toBeNull()
    expect(run([{ type: 'enter', target: 'a' }], leaving)).toEqual({ kind: 'shown', target: 'a', cause: 'hover' })
  })

  test('keyboard focus shows at once and goes with the focus; focus by a click shows nothing', () => {
    const focused = run([{ type: 'focus', target: 'a', visible: true }])
    expect(tipShown(focused)).toEqual({ target: 'a', cause: 'focus' })
    expect(tipTimer(focused)).toBeNull()
    expect(run([{ type: 'blur', target: 'a' }], focused)).toEqual(TIP_HIDDEN)
    expect(run([{ type: 'focus', target: 'a', visible: false }])).toEqual(TIP_HIDDEN)
    expect(tipShown(run([{ type: 'focus', target: 'b', visible: true }], focused))).toEqual({ target: 'b', cause: 'focus' })
  })

  test('a focus tip outlasts the pointer passing over and out', () => {
    const focused = run([{ type: 'focus', target: 'a', visible: true }, { type: 'enter', target: 'a' }, { type: 'leave', target: 'a' }])
    expect(tipShown(focused)).toEqual({ target: 'a', cause: 'focus' })
  })

  test('a long press on touch shows the tip; a short tap does not, and the tip goes a moment after letting go', () => {
    const pressing = run([{ type: 'press', target: 'a', touch: true }])
    expect(pressing).toEqual({ kind: 'pressing', target: 'a' })
    expect(tipTimer(pressing)).toBe(LONG_PRESS_MS)
    expect(run([{ type: 'release' }], pressing)).toEqual(TIP_HIDDEN)
    const held = run([{ type: 'elapsed' }], pressing)
    expect(tipShown(held)).toEqual({ target: 'a', cause: 'press' })
    expect(tipTimer(held)).toBeNull()
    const released = run([{ type: 'release' }], held)
    expect(tipShown(released)).toEqual({ target: 'a', cause: 'release' })
    expect(tipTimer(released)).toBe(RELEASE_HOLD_MS)
    expect(run([{ type: 'elapsed' }], released)).toEqual(TIP_HIDDEN)
  })

  test('a click hides the tip and keeps it away until the pointer has left', () => {
    const clicked = run([{ type: 'enter', target: 'a' }, { type: 'elapsed' }, { type: 'press', target: 'a', touch: false }])
    expect(clicked).toEqual({ kind: 'quiet', target: 'a' })
    expect(tipShown(clicked)).toBeNull()
    expect(run([{ type: 'enter', target: 'a' }, { type: 'elapsed' }], clicked)).toEqual(clicked)
    expect(run([{ type: 'leave', target: 'a' }], clicked)).toEqual(TIP_HIDDEN)
    expect(tipShown(run([{ type: 'enter', target: 'b' }, { type: 'elapsed' }], clicked))).toEqual({ target: 'b', cause: 'hover' })
  })

  test('Esc, typing, scrolling or an opening popover dismiss the tip until the control is left', () => {
    for (const from of [run([{ type: 'focus', target: 'a', visible: true }]), run([{ type: 'enter', target: 'a' }, { type: 'elapsed' }]), run([{ type: 'enter', target: 'a' }])]) {
      const dismissed = run([{ type: 'dismiss' }], from)
      expect(dismissed).toEqual({ kind: 'quiet', target: 'a' })
      expect(run([{ type: 'enter', target: 'a' }, { type: 'elapsed' }], dismissed)).toEqual(dismissed)
      expect(run([{ type: 'blur', target: 'a' }], dismissed)).toEqual(TIP_HIDDEN)
    }
    // Keyboard focus that arrives anew (Tab back onto it) is a new question and shows the tip.
    expect(tipShown(run([{ type: 'dismiss' }, { type: 'focus', target: 'a', visible: true }], run([{ type: 'enter', target: 'a' }, { type: 'elapsed' }]))))
      .toEqual({ target: 'a', cause: 'focus' })
    expect(run([{ type: 'dismiss' }])).toEqual(TIP_HIDDEN)
  })

  test('a control that leaves the page takes its tip with it', () => {
    expect(run([{ type: 'focus', target: 'a', visible: true }, { type: 'gone' }])).toEqual(TIP_HIDDEN)
    expect(run([{ type: 'press', target: 'a', touch: true }, { type: 'gone' }])).toEqual(TIP_HIDDEN)
  })

  test('events about another control leave the shown tip alone', () => {
    const focused = run([{ type: 'focus', target: 'a', visible: true }])
    expect(run([{ type: 'blur', target: 'b' }, { type: 'leave', target: 'b' }], focused)).toEqual(focused)
    const waiting = run([{ type: 'enter', target: 'a' }])
    expect(run([{ type: 'leave', target: 'b' }], waiting)).toEqual(waiting)
  })
})

describe('where a tooltip stands', () => {
  const view = { width: 1280, height: 800 }
  const size = { width: 200, height: 40 }

  test('below the control, centred on it, the arrow at its middle', () => {
    expect(placeTip({ left: 500, top: 6, right: 544, bottom: 50 }, size, view)).toEqual({ left: 422, top: 58, above: false, side: 'below', arrow: 100 })
  })

  test('kept inside the window, the arrow still at the control', () => {
    const near = placeTip({ left: 4, top: 6, right: 48, bottom: 50 }, size, view)
    expect(near.left).toBe(8)
    expect(near.arrow).toBe(18)
    expect(placeTip({ left: 1250, top: 6, right: 1278, bottom: 50 }, size, view).left).toBe(1072)
  })

  test('above when there is no room below (phone tab bar)', () => {
    expect(placeTip({ left: 100, top: 760, right: 160, bottom: 800 }, size, view)).toMatchObject({ top: 712, above: true, side: 'below' })
  })

  test('outside the bar the control sits in, never on it', () => {
    const bar = { left: 300, top: 100, right: 700, bottom: 160 }
    expect(placeTip({ left: 400, top: 108, right: 444, bottom: 152 }, size, view, { clear: bar })).toMatchObject({ top: 168, above: false })
    const docked = { left: 0, top: 700, right: 1280, bottom: 750 }
    expect(placeTip({ left: 400, top: 703, right: 444, bottom: 747 }, size, { width: 1280, height: 780 }, { clear: docked })).toMatchObject({ top: 652, above: true })
  })

  test('beside a menu or the page rail, at the height of the entry', () => {
    const menu = { left: 600, top: 60, right: 860, bottom: 600 }
    expect(placeTip({ left: 604, top: 200, right: 856, bottom: 240 }, size, view, { clear: menu, beside: true })).toMatchObject({ left: 868, top: 200, side: 'right', arrow: 20 })
    const wide = { left: 1000, top: 60, right: 1270, bottom: 600 }
    expect(placeTip({ left: 1004, top: 200, right: 1266, bottom: 240 }, size, view, { clear: wide, beside: true })).toMatchObject({ left: 792, top: 200, side: 'left' })
    const sheet = { left: 0, top: 300, right: 390, bottom: 776 }
    // A sheet at the bottom (phones): at the entry, over the one above it, not over the sheet's top and the file name (T26.13).
    expect(placeTip({ left: 8, top: 400, right: 382, bottom: 444 }, size, { width: 390, height: 844 }, { clear: sheet, beside: true })).toMatchObject({ top: 352, above: true, side: 'below' })
    expect(placeTip({ left: 8, top: 304, right: 382, bottom: 348 }, size, { width: 390, height: 844 }, { clear: sheet, beside: true })).toMatchObject({ top: 256, above: true })
  })
})

describe('how a tooltip is linked for screen readers', () => {
  test('added to the description, after what is there', () => {
    expect(linkTip({ describedBy: null, description: null, name: 'Rückgängig' }, 'Rückgängig (Strg+Z)')).toEqual({ describedBy: TIP_ID, more: null })
    expect(linkTip({ describedBy: 'r1-reason', description: null, name: 'Suchen' }, 'Im Dokument suchen')).toEqual({ describedBy: `r1-reason ${TIP_ID}`, more: null })
  })

  test('an aria-description would be hidden by aria-describedby, so it comes along', () => {
    expect(linkTip({ describedBy: null, description: 'Enter setzt ein Rechteck.', name: 'Rechteck' }, 'Rechteck aufziehen'))
      .toEqual({ describedBy: `${TIP_ID} ${TIP_MORE_ID}`, more: 'Enter setzt ein Rechteck.' })
    expect(linkTip({ describedBy: null, description: 'Diese Seite ist geschwärzt.', name: 'Seite 2' }, 'Diese Seite ist geschwärzt.'))
      .toEqual({ describedBy: TIP_ID, more: null })
  })

  test('a tip that only repeats the name is not linked', () => {
    expect(linkTip({ describedBy: null, description: null, name: 'Verkleinern' }, 'Verkleinern')).toEqual({ describedBy: null, more: null })
  })

  test('unlinking removes only the tip, also after the control changed its own description meanwhile', () => {
    expect(unlinkTip(`r1-reason ${TIP_ID}`)).toBe('r1-reason')
    expect(unlinkTip(`${TIP_ID} ${TIP_MORE_ID}`)).toBeNull()
    expect(unlinkTip('r2-reason')).toBe('r2-reason')
    expect(unlinkTip(null)).toBeNull()
  })
})
