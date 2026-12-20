import { describe, expect, test } from 'vitest'
import { MARGIN_GAP, centeredGutter, pageMargin, stateColumn } from '../../src/core/pageMargin'
import { NOTE_COLUMN_MIN, STRIP_GAP, STRIP_ROW, STRIP_ROW_TOUCH, noteLine, notePlace, pageFrame, pageShift, stripHeight } from '../../src/core/notePlace'

const a4 = { width: 595, height: 842 }

describe('where the notes of a page stand', () => {
  test('a page without notes has neither column nor strip', () => {
    expect(notePlace(a4, 320, 0, false)).toEqual({ kind: 'none' })
    expect(notePlace(a4, 10, 0, true)).toEqual({ kind: 'none' })
  })

  test('with room beside the page the notes stand in the column', () => {
    // 1440 with the panel: 198 px beside the page.
    expect(notePlace(a4, 198, 3, false)).toEqual({ kind: 'column', left: 595 + MARGIN_GAP, width: 178 })
  })

  test('a column too narrow for a line goes under the page as a strip', () => {
    // 1280 with the panel used to give a 97 px column with every note cut after two lines.
    expect(notePlace(a4, 118, 2, false)).toEqual({ kind: 'strip', height: stripHeight(2, false) })
    expect(notePlace(a4, NOTE_COLUMN_MIN + 20 - 1, 2, false).kind).toBe('strip')
    expect(notePlace(a4, NOTE_COLUMN_MIN + 20, 2, false).kind).toBe('column')
    // 768 with the panel and phones.
    expect(notePlace({ width: 458, height: 648 }, 18, 1, false)).toEqual({ kind: 'strip', height: stripHeight(1, false) })
    expect(notePlace({ width: 369, height: 522 }, 11, 4, true)).toEqual({ kind: 'strip', height: stripHeight(4, true) })
  })

  test('more notes than the column holds beside the page go to the strip, never past the page', () => {
    // 28 px per note (24 + 4 gap): 842 px hold 30 notes.
    expect(notePlace(a4, 320, 30, false).kind).toBe('column')
    expect(notePlace(a4, 320, 31, false)).toEqual({ kind: 'strip', height: stripHeight(31, false) })
    // Zoomed out the page is short: 421 px hold 15.
    expect(notePlace({ width: 298, height: 421 }, 400, 15, false).kind).toBe('column')
    expect(notePlace({ width: 298, height: 421 }, 400, 16, false).kind).toBe('strip')
  })
})

describe('the strip under the page', () => {
  test('one row per note, 44 px to tap on touch, after a gap to the page', () => {
    expect(stripHeight(1, false)).toBe(STRIP_GAP + STRIP_ROW + 2)
    expect(stripHeight(3, false)).toBe(STRIP_GAP + 3 * STRIP_ROW + 2)
    expect(stripHeight(3, true)).toBe(STRIP_GAP + 3 * STRIP_ROW_TOUCH + 2)
    expect(STRIP_ROW_TOUCH).toBeGreaterThanOrEqual(44)
    expect(stripHeight(0, true)).toBe(0)
  })

  test('a note shows its first line', () => {
    expect(noteLine('  Grundmiete prüfen \nund mehr')).toBe('Grundmiete prüfen')
    expect(noteLine('\n')).toBe('')
    expect(noteLine('')).toBe('')
  })
})

describe('opening the panel moves the page no further than it must', () => {
  // .pages width with the panel open, the page, what the open panel took from the pages (panel width − collapsed width).
  test('1280 with the panel: the page keeps its place, its notes go to the strip', () => {
    // 1280 − rail 153 − panel 272 = 855; closed it was 855 + 216 = 1071 and the page stood centred there.
    const shift = pageShift(855, 595, 216)
    expect(shift).toBe(108)
    const closedLeft = (1071 - 595) / 2, openLeft = 16 + shift + (855 - 32 - 595) / 2
    expect(openLeft).toBeCloseTo(closedLeft)
    expect(notePlace(a4, centeredGutter(855, 595) - shift, 2, false).kind).toBe('strip')
  })

  test('never so far that the page leaves the view', () => {
    // 1200: 991 closed, 775 open – the page has 74 px to give, not 108.
    expect(pageShift(775, 595, 216)).toBe(74)
    // Zoomed in wider than the view: nothing to shift.
    expect(pageShift(855, 900, 216)).toBe(0)
  })

  test('where the centred page has a note column, the column wins and the page stays centred', () => {
    // 1440 with the panel: 990 px, a 178 px column.
    expect(pageShift(990, 595, 240)).toBe(0)
  })

  test('while the panel slides open, the page stays put frame by frame: the open panel decides', () => {
    // 1280, halfway: the panel has taken 108 of its 216 px; centred, the page would still have a column now, but not once open.
    expect(pageShift(1071 - 108, 595, 108, 216)).toBe(54)
    expect(pageShift(1071 - 196, 595, 196, 216)).toBe(98)
    // 1440, halfway: open there is a column, so the page goes to the centre with the panel as before.
    expect(pageShift(1230 - 120, 595, 120, 240)).toBe(0)
  })

  test('„Text ändern“ keeps its page where the document has it; at 1280 with the panel its states go left of the page (T26.13b)', () => {
    // 1280 with the panel: the page moved 108 px right to keep its place, 22 px are left on its right, 238 on its left.
    const shift = pageShift(855, 595, 216), centred = centeredGutter(855, 595)
    expect(stateColumn(595, centred - shift, centred + shift)).toEqual({ kind: 'column', side: 'left', left: -MARGIN_GAP - 200, width: 200 })
    // 1440 with the panel: the page stays centred and the states keep their column on the right.
    expect(stateColumn(595, centeredGutter(990, 595), centeredGutter(990, 595))).toEqual({ kind: 'column', side: 'right', left: 595 + MARGIN_GAP, width: 177 })
  })

  test('with the panel closed nothing moves', () => {
    expect(pageShift(1071, 595, 0)).toBe(0)
    expect(pageShift(1071, 595, -10)).toBe(0)
  })
})

describe('a page in the room of the pages', () => {
  test('at its zoom, centred in the room and moved by the panel: the notes and the labels share the same gutter', () => {
    const room = { zoom: 1.5, width: 1600, shift: 40 }
    const frame = pageFrame(a4, room, 2, false)
    const width = a4.width * 1.5, gutter = centeredGutter(1600, width) - 40
    expect(frame.notes).toEqual(notePlace({ width, height: a4.height * 1.5 }, gutter, 2, false))
    expect(frame.labels).toEqual(pageMargin(width, gutter))
    expect(frame.notes.kind).toBe('column')
  })

  test('no room beside the page: the notes go under it, the labels have no column', () => {
    const frame = pageFrame(a4, { zoom: 1, width: 600, shift: 0 }, 1, true)
    expect(frame.notes).toEqual({ kind: 'strip', height: stripHeight(1, true) })
    expect(frame.labels.kind).not.toBe('column')
    expect(pageFrame(a4, { zoom: 1, width: 600, shift: 0 }, 0, true).notes).toEqual({ kind: 'none' })
  })
})
