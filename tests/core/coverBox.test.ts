import { expect, test } from 'vitest'
import { coverOverlays, hexColor, paragraphFont } from '../../src/core/sourceText/coverBox'
import { isShape, isTextbox } from '../../src/core/model'

test('the textbox takes a font of the same kind as the paragraph', () => {
  expect(paragraphFont('ABCDEF+TimesNewRomanPS-BoldMT')).toEqual({ font: 'times', bold: true, italic: false })
  expect(paragraphFont('Helvetica-Oblique')).toEqual({ font: 'helvetica', bold: false, italic: true })
  expect(paragraphFont('CourierNewPSMT')).toEqual({ font: 'courier', bold: false, italic: false })
  expect(paragraphFont('Calibri')).toEqual({ font: 'helvetica', bold: false, italic: false })
})

test('canvas colours become hex, unknown ones none', () => {
  expect(hexColor('rgb(255,255,255)')).toBe('#ffffff')
  expect(hexColor('rgb(250, 248, 240)')).toBe('#faf8f0')
  expect(hexColor('#fff')).toBe('#ffffff')
  expect(hexColor('papayawhip')).toBeNull()
})

// A page with a native CropBox origin at (20, 30): displayed = source − origin, y flipped in the transform.
const transform = [1, 0, 0, -1, -20, 30 + 720], height = 720
const input = {
  pageId: 'p1', lines: ['Die Miete beträgt', '870 Euro.'], size: 12, fontName: 'Helvetica',
  left: 70, firstBaseline: 700, area: { left: 70, right: 300, bottom: 680, top: 712 }, transform, height, fill: '#ffffff',
}

test('a white field covers the old paragraph and the new text lies on it at the first baseline', () => {
  const [cover, box] = coverOverlays(input)
  expect(isShape(cover) && cover).toMatchObject({ kind: 'shape', shape: 'rect', fill: '#ffffff', strokeColor: null, rotation: 0 })
  if (!isShape(cover) || !isTextbox(box)) throw new Error('kinds')
  expect(cover.x).toBeCloseTo(70 - 20 - 1, 6)
  expect(cover.y).toBeCloseTo(680 - 30 - 1, 6)
  expect(cover.width).toBeCloseTo(232, 6)
  expect(cover.height).toBeCloseTo(34, 6)
  expect(box).toMatchObject({ pageId: 'p1', text: 'Die Miete beträgt\n870 Euro.', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false })
  expect(box.x).toBeCloseTo(50, 6)
  expect(box.y).toBeCloseTo(670, 6)
})

test('without a plain background nothing is covered, only the text is laid over', () => {
  const out = coverOverlays({ ...input, fill: null })
  expect(out).toHaveLength(1)
  expect(isTextbox(out[0])).toBe(true)
})
