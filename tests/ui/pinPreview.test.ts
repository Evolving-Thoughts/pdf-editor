import { describe, expect, test } from 'vitest'
import { PinPreview } from '../../src/ui/pinPreview'

describe('pins shown while dragged (T27.7)', () => {
  test('a drag shows its pins and hides all of them at the end; listeners hear only changes', () => {
    const preview = new PinPreview()
    let heard = 0
    const stop = preview.subscribe(() => heard++)
    preview.show(['a', 'b'], { dx: 5, dy: -2 })
    preview.show(['a', 'b'], { dx: 5, dy: -2 })
    expect(heard).toBe(1)
    expect([preview.step('a'), preview.step('b'), preview.step('c')]).toEqual([{ dx: 5, dy: -2 }, { dx: 5, dy: -2 }, undefined])
    preview.hide(['a', 'b'])
    expect([preview.step('a'), preview.step('b')]).toEqual([undefined, undefined])
    expect(heard).toBe(2)
    preview.hide(['a'])
    expect(heard).toBe(2)
    stop()
    preview.show(['a'], { dx: 1, dy: 1 })
    expect(heard).toBe(2)
  })
})
