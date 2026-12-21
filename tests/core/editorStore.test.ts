import { expect, test, vi } from 'vitest'
import { addOverlay, updateOverlay } from '../../src/core/commands'
import { EditorStore } from '../../src/core/editorStore'
import type { Textbox } from '../../src/core/model'
import { msg } from '../../src/i18n'

function makeBox(id: string, text = ''): Textbox {
  return { id, pageId: 'p0', x: 50, y: 700, text, font: 'helvetica', fontSize: 14, bold: false, italic: false, underline: false }
}

test('reset clears overlays and history', () => {
  const store = new EditorStore()
  store.dispatch(addOverlay(makeBox('a')))
  expect(store.canUndo).toBe(true)

  store.reset()
  expect(store.state.overlays).toHaveLength(0)
  expect(store.canUndo).toBe(false)
  expect(store.canRedo).toBe(false)

  // The store keeps working after a reset (fresh stack on the same state).
  store.dispatch(addOverlay(makeBox('b')))
  expect(store.state.overlays.map((o) => o.id)).toEqual(['b'])
  store.undo()
  expect(store.state.overlays).toHaveLength(0)
})

test('undo/redo notify only when the stack actually changes', () => {
  const store = new EditorStore()
  const notify = vi.fn()
  store.subscribe(notify)

  store.undo() // nothing to undo -> no notification
  store.redo()
  expect(notify).not.toHaveBeenCalled()

  store.dispatch(addOverlay(makeBox('a')))
  notify.mockClear()
  store.undo()
  store.redo()
  expect(notify).toHaveBeenCalledTimes(2)
})

test('subscribers can unsubscribe and dispatch updates via commands', () => {
  const store = new EditorStore()
  const notify = vi.fn()
  const unsubscribe = store.subscribe(notify)

  store.dispatch(addOverlay(makeBox('a')))
  expect(notify).toHaveBeenCalledTimes(1)
  unsubscribe()
  store.dispatch(updateOverlay('a', { text: '' }, { text: 'neu' }))
  expect(notify).toHaveBeenCalledTimes(1)
  expect(store.state.overlays[0].text).toBe('neu')
})

test('restore replaces overlays and clears history (loading a draft)', () => {
  const store = new EditorStore()
  store.dispatch(addOverlay(makeBox('old')))
  const notify = vi.fn()
  store.subscribe(notify)

  store.restore({ overlays: [makeBox('a', 'aus Entwurf'), makeBox('b')] })

  expect(store.state.overlays.map((o) => o.id)).toEqual(['a', 'b'])
  expect(store.canUndo).toBe(false)
  expect(store.canRedo).toBe(false)
  expect(notify).toHaveBeenCalled()
})

test('restore deep-copies so later draft edits cannot mutate the store', () => {
  const store = new EditorStore()
  const draft = [makeBox('a', 'original')]
  store.restore({ overlays: draft })
  draft[0].text = 'von außen verändert'
  expect(store.state.overlays[0].text).toBe('original')
})

test('names the step Rückgängig would undo next, so the export can offer to undo the redaction it just applied', () => {
  const store = new EditorStore()
  expect(store.undoLabel).toBeNull()
  store.dispatch(addOverlay(makeBox('a'), msg('objects.undo.placeText')))
  expect(store.undoLabel).toBe(msg('objects.undo.placeText'))
  store.undo()
  expect(store.undoLabel).toBeNull()
})

test('names the step Wiederholen would redo next, for the tooltip of the button', () => {
  const store = new EditorStore()
  store.dispatch(addOverlay(makeBox('a'), msg('objects.undo.placeText')))
  expect(store.redoLabel).toBeNull()
  store.undo()
  expect(store.redoLabel).toBe(msg('objects.undo.placeText'))
  store.redo()
  expect(store.redoLabel).toBeNull()
})
