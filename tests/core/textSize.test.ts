import { describe, expect, test } from 'vitest'
import type { GlyphBox } from '../../src/core/textCover'
import { DEFAULT_TEXT_STYLE, lineBaseline, newTextStyle, standardFont, SURROUNDING, surroundingFont, surroundingStyle, surroundingFontSize } from '../../src/core/textboxes'
import { pageGlyphs } from '../../src/core/textCover'

/** A line of glyphs from `left` to `right` with its top at `top`, as tall as the font size (origin at the top). */
const line = (left: number, right: number, top: number, size: number): GlyphBox[] =>
  Array.from({ length: Math.max(1, Math.round((right - left) / (size / 2))) }, (_, i) => ({
    left: left + i * size / 2, right: left + (i + 1) * size / 2, top, bottom: top + size, size,
  }))

describe('surroundingFontSize', () => {
  const contract = [...line(70, 300, 100, 20), ...line(70, 500, 160, 11), ...line(70, 500, 176, 11), ...line(70, 400, 260, 8)]
  test('a click on a line takes its size', () => {
    expect(surroundingFontSize(contract, { x: 200, y: 165 })).toBe(11)
  })
  test('a click on the blank beside a label takes the label’s size', () => {
    const form = [...line(70, 110, 300, 10.5)]
    expect(surroundingFontSize(form, { x: 180, y: 305 })).toBe(10.5)
  })
  test('the nearest line wins, and a line on the same height beats one above or below', () => {
    expect(surroundingFontSize(contract, { x: 200, y: 118 })).toBe(20)
    expect(surroundingFontSize([...line(70, 120, 400, 9), ...line(300, 500, 412, 14)], { x: 250, y: 405 })).toBe(9)
  })
  test('rounds to half points', () => {
    expect(surroundingFontSize(line(70, 300, 100, 10.96), { x: 100, y: 105 })).toBe(11)
    expect(surroundingFontSize(line(70, 300, 100, 9.4), { x: 100, y: 105 })).toBe(9.5)
  })
  test('far from any text there is no surrounding size', () => {
    expect(surroundingFontSize(contract, { x: 200, y: 600 })).toBeNull()
    expect(surroundingFontSize(contract, { x: 560, y: 40 })).toBeNull()
    expect(surroundingFontSize([], { x: 0, y: 0 })).toBeNull()
  })
  test('fine print is raised to a readable size; headline sizes are not taken over', () => {
    expect(surroundingFontSize(line(70, 300, 100, 4), { x: 100, y: 102 })).toBe(6)
    expect(surroundingFontSize(line(70, 600, 100, 48), { x: 100, y: 120 })).toBeNull()
  })
  test('glyphs without a known size do not count', () => {
    const unsized = line(70, 300, 100, 11).map(glyph => ({ ...glyph, size: undefined }))
    expect(surroundingFontSize(unsized, { x: 100, y: 105 })).toBeNull()
  })
})

describe('newTextStyle', () => {
  test('takes the surrounding size until a size is chosen by hand', () => {
    expect(newTextStyle({ ...DEFAULT_TEXT_STYLE, bold: true }, SURROUNDING, { fontSize: 11, font: null })).toEqual({ ...DEFAULT_TEXT_STYLE, bold: true, fontSize: 11 })
    expect(newTextStyle({ ...DEFAULT_TEXT_STYLE, fontSize: 18 }, { ...SURROUNDING, size: 'chosen' }, { fontSize: 11, font: null })).toEqual({ ...DEFAULT_TEXT_STYLE, fontSize: 18 })
  })
  test('without surrounding text the style stays as it is', () => {
    expect(newTextStyle(DEFAULT_TEXT_STYLE, SURROUNDING, { fontSize: null, font: null })).toBe(DEFAULT_TEXT_STYLE)
  })
  test('takes the surrounding font until a font is chosen by hand (T26.14)', () => {
    expect(newTextStyle(DEFAULT_TEXT_STYLE, SURROUNDING, { fontSize: 11, font: 'times' })).toEqual({ ...DEFAULT_TEXT_STYLE, fontSize: 11, font: 'times' })
    expect(newTextStyle({ ...DEFAULT_TEXT_STYLE, font: 'lato' }, { ...SURROUNDING, font: 'chosen' }, { fontSize: 11, font: 'times' })).toEqual({ ...DEFAULT_TEXT_STYLE, fontSize: 11, font: 'lato' })
  })
  test('size and font are chosen independently', () => {
    expect(newTextStyle({ ...DEFAULT_TEXT_STYLE, fontSize: 18 }, { size: 'chosen', font: 'surrounding' }, { fontSize: 11, font: 'courier' })).toEqual({ ...DEFAULT_TEXT_STYLE, fontSize: 18, font: 'courier' })
  })
})

describe('standardFont (T26.14)', () => {
  test('the nearest of the three fonts a new textbox can take: serif, mono, else sans', () => {
    expect(standardFont('serif')).toBe('times')
    expect(standardFont('Times-Roman')).toBe('times')
    expect(standardFont('EBGaramond-Regular')).toBe('times')
    expect(standardFont('monospace')).toBe('courier')
    expect(standardFont('Courier-Bold')).toBe('courier')
    expect(standardFont('sans-serif')).toBe('helvetica')
    expect(standardFont('Arial')).toBe('helvetica')
    expect(standardFont('')).toBe('helvetica')
  })
})

describe('surroundingFont (T26.14)', () => {
  const serif = (glyphs: GlyphBox[]) => glyphs.map(glyph => ({ ...glyph, font: 'times' as const }))
  test('a click on or beside a line takes its font, like its size', () => {
    const form = [...serif(line(70, 110, 300, 10.5)), ...line(70, 300, 500, 11).map(glyph => ({ ...glyph, font: 'courier' as const }))]
    expect(surroundingFont(form, { x: 180, y: 305 })).toBe('times')
    expect(surroundingFont(form, { x: 100, y: 505 })).toBe('courier')
  })
  test('far from text, or where the PDF does not say, there is none', () => {
    expect(surroundingFont(serif(line(70, 110, 300, 10.5)), { x: 180, y: 600 })).toBeNull()
    expect(surroundingFont(line(70, 110, 300, 10.5), { x: 80, y: 305 })).toBeNull()
  })
  test('surroundingStyle gives both at once', () => {
    expect(surroundingStyle(serif(line(70, 300, 100, 10.96)), { x: 100, y: 105 })).toEqual({ fontSize: 11, font: 'times' })
    expect(surroundingStyle([], { x: 0, y: 0 })).toEqual({ fontSize: null, font: null })
  })
})

describe('pageGlyphs', () => {
  test('carries the font size of its fragment', () => {
    const glyphs = pageGlyphs([{ text: 'Ab', size: 11, quad: [{ x: 10, y: 10 }, { x: 22, y: 10 }, { x: 22, y: 21 }, { x: 10, y: 21 }] }], { width: 100, height: 100 })
    expect(glyphs.map(glyph => glyph.size)).toEqual([11, 11])
  })
  test('carries the baseline of its fragment, from the top of the page', () => {
    const glyphs = pageGlyphs([{ text: 'Ab', baseline: .75, quad: [{ x: 10, y: 10 }, { x: 22, y: 10 }, { x: 22, y: 30 }, { x: 10, y: 30 }] }], { width: 100, height: 100 })
    expect(glyphs.map(glyph => glyph.baseline)).toEqual([25, 25])
  })
})

describe('lineBaseline (T26.13)', () => {
  /** „Name:“ in 10.5 pt from y = 300 to 310.5, its baseline at 308. */
  const label = line(70, 110, 300, 10.5).map(glyph => ({ ...glyph, baseline: 308 }))
  test('a click on the blank beside a label sits on the label’s baseline', () => {
    expect(lineBaseline(label, { x: 180, y: 304 })).toBe(308)
    expect(lineBaseline(label, { x: 90, y: 301 })).toBe(308)
  })
  test('above or below the line, and far from text, the click stays where it is', () => {
    expect(lineBaseline(label, { x: 180, y: 320 })).toBeNull()
    expect(lineBaseline(label, { x: 180, y: 290 })).toBeNull()
    expect(lineBaseline(label, { x: 600, y: 304 })).toBeNull()
    expect(lineBaseline([], { x: 0, y: 0 })).toBeNull()
  })
  test('without a known baseline it lies at four fifths of the line, as PDF.js assumes', () => {
    expect(lineBaseline(line(70, 110, 300, 10), { x: 150, y: 305 })).toBe(308)
  })
  test('the nearest line on the click’s height wins', () => {
    const two = [...label, ...line(300, 400, 302, 14).map(glyph => ({ ...glyph, baseline: 313 }))]
    expect(lineBaseline(two, { x: 280, y: 305 })).toBe(313)
    expect(lineBaseline(two, { x: 130, y: 305 })).toBe(308)
  })
  test('carries the font of its fragment', () => {
    const glyphs = pageGlyphs([{ text: 'Ab', font: 'times', quad: [{ x: 10, y: 10 }, { x: 22, y: 10 }, { x: 22, y: 21 }, { x: 10, y: 21 }] }], { width: 100, height: 100 })
    expect(glyphs.map(glyph => glyph.font)).toEqual(['times', 'times'])
  })
})
