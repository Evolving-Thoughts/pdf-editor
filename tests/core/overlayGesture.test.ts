import { expect, test } from 'vitest'
import { arrowStep, arrowTurn, pointerAngle } from '../../src/core/overlayGesture'
import { moveTextbox } from '../../src/core/objectGeometry'
import type { PointerSample } from '../../src/core/objectDrag'

const at = (clientX: number, clientY: number, pointerId = 1): PointerSample => ({ pointerId, clientX, clientY, shiftKey: false })
const page = { width: 100, height: 200 }

test('arrow keys mean the same everywhere, and other keys mean nothing', () => {
  expect(arrowStep({ key: 'ArrowLeft', shiftKey: false })).toEqual({ dx: -1, dy: 0 })
  expect(arrowStep({ key: 'ArrowUp', shiftKey: true })).toEqual({ dx: 0, dy: 10 })
  expect(arrowStep({ key: 'Enter', shiftKey: false })).toBeNull()
  expect(arrowTurn({ key: 'ArrowDown', shiftKey: true })).toBe(-15)
  expect(arrowTurn({ key: 'ArrowRight', shiftKey: false })).toBe(1)
  expect(arrowTurn({ key: 'Tab', shiftKey: false })).toBeNull()
})

test('rotation handles measure the angle around the center', () => {
  expect(pointerAngle({ x: 0, y: 0 }, at(0, 5))).toBe(90)
})

test('a textbox anchor stays on the page in every direction', () => {
  expect(moveTextbox({ x: 5, y: 5 }, -10, -10, page)).toEqual({ x: 0, y: 0 })
  expect(moveTextbox({ x: 95, y: 195 }, 10, 10, page)).toEqual({ x: 100, y: 200 })
})
