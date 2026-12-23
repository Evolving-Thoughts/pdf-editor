import { expect, test, vi } from 'vitest'
import { EarlyWishes } from '../../src/ui/earlyWishes'

const file = new File(['%PDF-'], 'a.pdf', { type: 'application/pdf' })

test('a wish waits for the editor and is handed over once, also when the editor mounts twice', () => {
  const wishes = new EarlyWishes(), changed = vi.fn(), first = vi.fn(), second = vi.fn()
  wishes.subscribe(changed)
  wishes.ask({ kind: 'scan' })
  wishes.ask({ kind: 'pdf', file })
  expect(wishes.current()).toEqual({ kind: 'pdf', file })
  const leave = wishes.follow(first)
  leave()
  wishes.follow(second)
  expect(first.mock.calls).toEqual([[{ kind: 'pdf', file }]])
  expect(second).not.toHaveBeenCalled()
  expect(wishes.current()).toBeNull()
  // A picker opened before the editor was there answers now.
  wishes.ask({ kind: 'pdf', file })
  expect(second).toHaveBeenCalledTimes(1)
  expect(changed).toHaveBeenCalledTimes(3)
})

test('a cancelled opening is not handed over', () => {
  const wishes = new EarlyWishes(), editor = vi.fn()
  wishes.ask({ kind: 'pdf', file })
  wishes.drop()
  wishes.follow(editor)
  expect(editor).not.toHaveBeenCalled()
})

test('help and a refused drop wait beside a chosen PDF instead of pushing it away', () => {
  const wishes = new EarlyWishes(), editor = vi.fn()
  wishes.ask({ kind: 'pdf', file })
  wishes.ask({ kind: 'refused' })
  wishes.ask({ kind: 'help', topic: null })
  expect(wishes.current()).toEqual({ kind: 'pdf', file })
  wishes.follow(editor)
  expect(editor.mock.calls).toEqual([[{ kind: 'pdf', file }], [{ kind: 'help', topic: null }]])
})
