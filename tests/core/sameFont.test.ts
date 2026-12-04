import { expect, test } from 'vitest'
import { noCodec } from '../../src/core/sourceText/encoding'
import { sameTypeface, typefaceName } from '../../src/core/sourceText/sameFont'
import type { SourceFont } from '../../src/core/sourceText/sourceTypes'

test('the typeface name drops a six-letter subset tag and nothing else', () => {
  expect(typefaceName('ABCDEF+NotoSans-Regular')).toBe('NotoSans-Regular')
  expect(typefaceName('QWERTY+Arial,Bold')).toBe('Arial,Bold')
  expect(typefaceName('NotoSans-Regular')).toBe('NotoSans-Regular')
  expect(typefaceName('ABCDE+Short')).toBe('ABCDE+Short')
  expect(typefaceName('abcdef+Lower')).toBe('abcdef+Lower')
  expect(typefaceName('ABCDEF+ABCDEF+Twice')).toBe('ABCDEF+Twice')
})

const A = 'M 10 0 L 250 700 L 490 0 Z', N = 'M 60 0 L 60 500 L 440 0 Z', SS = 'M 70 0 L 70 720 Q 300 760 480 600 Z'
/** A subset as the font reader returns it: per character a code, an outline and a width. */
function subset(name: string, glyphs: Record<string, [code: number, path: string | undefined, width: number]>): SourceFont {
  const entries = Object.entries(glyphs)
  return {
    name, codeBytes: 2, bbox: [0, -200, 1000, 900], codec: noCodec,
    decode: new Map(entries.map(([c, [code]]) => [code, c])),
    advances: new Map(entries.map(([, [code, , w]]) => [code, w])),
    insertable: entries.map(([c, [code, , w]]) => [c, code, w]),
    outline: code => entries.find(([, [k]]) => k === code)?.[1][1],
  }
}

test('two subsets of one typeface: other tag, other codes, identical shared glyphs', () => {
  const a = subset('AAAAAA+Noto', { a: [1, A, 556], n: [2, N, 556] })
  const b = subset('BBBBBB+Noto', { n: [7, N, 556], ß: [8, SS, 611] })
  expect(sameTypeface(a, b)).toBe(true)
})

test('the same name alone is not enough: a shared glyph with another outline or width refuses', () => {
  const a = subset('AAAAAA+Noto', { a: [1, A, 556], n: [2, N, 556] })
  expect(sameTypeface(a, subset('BBBBBB+Noto', { n: [7, 'M 0 0 L 300 500 Z', 556], ß: [8, SS, 611] }))).toBe(false)
  expect(sameTypeface(a, subset('BBBBBB+Noto', { n: [7, N, 560], ß: [8, SS, 611] }))).toBe(false)
})
test('without a shared outlined glyph nothing proves the typeface', () => {
  const a = subset('AAAAAA+Noto', { a: [1, A, 556] })
  expect(sameTypeface(a, subset('BBBBBB+Noto', { ß: [8, SS, 611] }))).toBe(false)
  expect(sameTypeface(subset('AAAAAA+Noto', { a: [1, undefined, 556] }), subset('BBBBBB+Noto', { a: [3, undefined, 556], ß: [8, undefined, 611] }))).toBe(false)
})
test('another typeface with identical glyph data is not the same font', () => {
  const a = subset('AAAAAA+Noto', { a: [1, A, 556] })
  expect(sameTypeface(a, subset('BBBBBB+NotoSerif', { a: [1, A, 556], ß: [8, SS, 611] }))).toBe(false)
})
test('outlines that differ only by rounding of the 1000-unit scaling still match', () => {
  const a = subset('AAAAAA+Noto', { a: [1, 'M 10.004 0 L 250 700.01 L 490 0 Z', 556] })
  expect(sameTypeface(a, subset('BBBBBB+Noto', { a: [4, 'M 10 0 L 250 700 L 490 0 Z', 556], ß: [8, SS, 611] }))).toBe(true)
  expect(sameTypeface(a, subset('BBBBBB+Noto', { a: [4, 'M 10 0 L 250 701 L 490 0 Z', 556], ß: [8, SS, 611] }))).toBe(false)
})
