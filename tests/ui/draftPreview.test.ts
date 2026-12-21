import { expect, test, vi } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { DocumentSession } from '../../src/core/documentSession'
import { EditorStore } from '../../src/core/editorStore'
import { rotatePages } from '../../src/core/pages'
import type { PdfHandle } from '../../src/core/pdf/loadPdf'
import { previewKey, previewSource } from '../../src/ui/draftPreview'

const open = async () => {
  const doc = await PDFDocument.create()
  doc.addPage([200, 300])
  const store = new EditorStore(), handles: PdfHandle[] = []
  const session = new DocumentSession(store, async () => {
    const next = { destroy: vi.fn(async () => undefined) } as unknown as PdfHandle
    handles.push(next)
    return next
  })
  await session.openFile(new File([(await doc.save()).slice()], 'a.pdf', { type: 'application/pdf' }), { askPassword: async () => null })
  return { store, session, handles }
}

test('while undo or redo of a page change waits for its pages, the old view is not stored under the key of the new pages', async () => {
  const { store, session, handles } = await open()
  store.dispatch(rotatePages(store.state, [store.state.pages![0].id], true))
  session.refreshPages(problem => { throw problem })
  await vi.waitFor(() => expect(session.pagesStale).toBe(false))
  const turned = previewSource(session, store.state.pages)!.key
  store.undo()
  // The viewer still shows the turned page: its picture would be stored as the unturned one.
  expect(session.pagesStale).toBe(true)
  expect(previewSource(session, store.state.pages)).toBeNull()
  session.refreshPages(problem => { throw problem })
  await vi.waitFor(() => expect(session.pagesStale).toBe(false))
  expect(session.pdf).toBe(handles.at(-1))
  const source = previewSource(session, store.state.pages)!
  expect(source.key).toBe(previewKey(store.state.pages))
  expect(source.key).not.toBe(turned)
})
