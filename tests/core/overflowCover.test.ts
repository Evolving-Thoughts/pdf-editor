import { expect, test } from 'vitest'
import { overflowCover } from '../../src/core/sourceText/overflowCover'

const frame = { left: 60, right: 300 }
const band = { bottom: 590, top: 604 }

test('the cover over an overflowing line reaches as far as the next paragraph beneath it', () => {
  // The next paragraph is wider than the one that grows into it.
  expect(overflowCover(frame, band, [{ left: 60, right: 520, bottom: 588, top: 600 }])).toEqual({ left: 60, right: 520 })
  expect(overflowCover(frame, band, [{ left: 40, right: 280, bottom: 595, top: 607 }])).toEqual({ left: 40, right: 300 })
})

test('text beside the paragraph (another column) or above and below the line stays visible', () => {
  expect(overflowCover(frame, band, [{ left: 320, right: 540, bottom: 590, top: 602 }])).toEqual(frame)
  expect(overflowCover(frame, band, [{ left: 60, right: 520, bottom: 610, top: 622 }])).toEqual(frame)
  expect(overflowCover(frame, band, [])).toEqual(frame)
})
