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

// A page shown from (20, 30) on (a CropBox or a crop in the app): shown = source − origin.
const frame = { box: { x: 20, y: 30, width: 540, height: 720 }, unit: 1, rotation: 0 }
const input = {
  pageId: 'p1', lines: ['Die Miete beträgt', '870 Euro.'], size: 12, fontName: 'Helvetica',
  left: 70, firstBaseline: 700, area: { left: 70, right: 300, bottom: 680, top: 712 }, frame, fill: '#ffffff',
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

test('on a turned and scaled page the box turns with the page and grows with its scale (T38)', () => {
  const [cover, box] = coverOverlays({ ...input, frame: { ...frame, unit: 2, rotation: 90 } })
  if (!isShape(cover) || !isTextbox(box)) throw new Error('kinds')
  // Source y runs along the shown x, source x from the shown top down (clockwise turn), doubled by the scale.
  expect(box).toMatchObject({ rotation: 90, fontSize: 24 })
  expect(box.x).toBeCloseTo((700 - 30) * 2, 6)
  expect(box.y).toBeCloseTo((20 + 540 - 70) * 2, 6)
  expect(cover.width).toBeCloseTo((712 - 680) * 2 + 2, 6)
  expect(cover.height).toBeCloseTo((300 - 70) * 2 + 2, 6)
})
