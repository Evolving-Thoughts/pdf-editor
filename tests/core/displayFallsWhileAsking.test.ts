// The display falls while „Text ändern“ asks, or right after: what was kept stays kept, what was given up stays gone.
import { expect, test } from 'vitest'
import { EditorStore } from '../../src/core/editorStore'
import { DeviceSave } from '../../src/core/persistence/deviceSave'
import { keyOf, SourceTextSession } from '../../src/core/sourceText/session'

const KEY = keyOf('p1', 'x'), turn = () => new Promise(resolve => setTimeout(resolve))

function editing() {
  const store = new EditorStore()
  store.restore({ overlays: [], pages: [{ id: 'p1', name: '1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 9, height: 9 }, unit: 1, rotation: 0 }], pageSources: [] } as never)
  const session = new SourceTextSession(store, { original: () => new ArrayBuffer(8), now: () => 0 })
  let answer: (agreed: boolean) => void = () => undefined
  const screen = { worker: {} as never, beforeFinish: async () => undefined, close: () => undefined as void, confirm: () => new Promise<boolean>(resolve => { answer = resolve }), openDraft: () => undefined, showPage: () => undefined }
  session.open('p1', screen)
  session.edit(KEY, 'neu', 'alt', { start: 3, end: 3 } as never)
  return { store, session, screen, falls: () => { session.survive(); session.detach(screen) }, answer: (agreed: boolean) => answer(agreed) }
}

test.each(['finish', 'mayLeave'] as const)('the display falls while %s asks: the drafts stay, and nothing is left', async step => {
  const { session, falls, answer } = editing(), asked = session[step]()
  await turn()
  falls()
  answer(false)
  expect(await asked).toBe(false)
  expect(session.keptDrafts).toEqual({ [KEY]: 'neu' })
  expect(session.state.phase.kind).toBe('closed')
})

test('drafts given up do not come back when the display falls on closing', async () => {
  const { session, screen, falls, answer } = editing()
  screen.close = falls
  const asked = session.finish()
  await turn()
  answer(true)
  expect(await asked).toBe(true)
  expect(session.keptDrafts).toBeUndefined()
})

test('drafts that wait without „Text ändern“ are asked about when the document is left without a vault', async () => {
  const { store, session, falls } = editing()
  let questions = 0
  const draft = { id: 'd', name: 'a.pdf', createdAt: 1, bytes: new ArrayBuffer(1) }
  const device = new DeviceSave({
    open: async () => { throw new Error('locked') }, store, draft: () => draft, warn: () => undefined,
    confirmUnsaved: async () => { questions++; return false },
    vault: { isOpen: () => false, subscribe: () => () => undefined },
    sourceDrafts: { current: () => session.keptDrafts, subscribe: session.subscribe },
  })
  const stop = device.connect({ guard: () => () => undefined, onDocument: () => () => undefined })
  session.edit(KEY, 'neuer', 'neu', { start: 5, end: 5 } as never)
  falls()
  expect(await device.mayLeave('switch')).toBe(false)
  expect(questions).toBe(1)
  stop()
})
