import { expect, test, vi } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import type { PagesPorts } from '../../src/core/pagesSession'
import type { PdfHandle } from '../../src/core/pdf/loadPdf'
import { Workspace, type WorkspacePorts } from '../../src/core/workspace'
import { msg, type Msg } from '../../src/i18n'

type Handle = PdfHandle & { destroy: ReturnType<typeof vi.fn> }

const file = async (name: string) => {
  const doc = await PDFDocument.create()
  doc.addPage([200, 300])
  return new File([(await doc.save()).slice()], name, { type: 'application/pdf' })
}
const opening = { askPassword: async () => null }

/** A workspace on stand-ins for the worker and the screen; every document it loads is listed with its release. */
function made(screen: { refused?: Msg | null } = {}) {
  const loaded: Handle[] = []
  const select = vi.fn()
  const ports: WorkspacePorts<null> = {
    load: async () => {
      const handle = { destroy: vi.fn(async () => undefined) } as unknown as Handle
      loaded.push(handle)
      return handle
    },
    loadOriginal: async () => { throw new Error('not lifted in these tests') },
    pages: () => ({}) as PagesPorts<PdfHandle>,
    search: { wholeWords: { load: () => false, save: () => undefined } },
    prepareRedaction: () => Promise.reject(new Error('no dry run in these tests')),
    mode: {
      select, holdTextSelection: () => null, savedSignature: () => false, pickImage: () => undefined,
      fieldsRefused: () => screen.refused ?? null, settings: { loadRecent: () => null, saveRecent: () => undefined }, now: () => 0,
    },
  }
  return { workspace: new Workspace(ports), loaded, select }
}
const alive = (loaded: Handle[]) => loaded.filter(handle => handle.destroy.mock.calls.length === 0).length

test('makes every session on one store and one document session', async () => {
  const { workspace, select } = made()
  const { store, session, mode, pending, objects } = workspace
  expect(mode.availability().kind).toBe('absent')
  expect(await session.openFile(await file('a.pdf'), opening)).toBe(true)
  // The mode reads the document session and the store of the workspace.
  expect(store.state.pages).toHaveLength(1)
  expect(mode.availability().kind).toBe('available')
  expect(pending.snapshot.marks).toEqual([])
  expect(objects.layerOf([])).toBeNull()
  // Another document starts the mode over, and it clears the selection through the screen.
  mode.settle('text')
  select.mockClear()
  await session.openFile(await file('b.pdf'), opening)
  expect(mode.state.tool).toBe('select')
  expect(select).toHaveBeenCalledWith(null)
})

test('the mode asks the screen whether form fields are refused', async () => {
  const { workspace } = made({ refused: msg('fields.refusal.signed') })
  await workspace.session.openFile(await file('a.pdf'), opening)
  expect(workspace.mode.availability('field')).toEqual({ kind: 'locked', reason: msg('fields.refusal.signed') })
})

test('dispose releases the shown document and lays the foil back', async () => {
  const { workspace, loaded } = made()
  await workspace.session.openFile(await file('a.pdf'), opening)
  workspace.lift.lift(workspace.store.state.pages, workspace.session.original)
  expect(workspace.lift.state.kind).toBe('lifted')
  expect(alive(loaded)).toBe(1)
  workspace.dispose()
  expect(loaded[0].destroy).toHaveBeenCalledOnce()
  expect(workspace.lift.state.kind).toBe('laid')
})

test('making and disposing twice leaves nothing behind, and each workspace keeps its own document', async () => {
  const first = made(), second = made()
  await first.workspace.session.openFile(await file('a.pdf'), opening)
  await second.workspace.session.openFile(await file('b.pdf'), opening)
  first.workspace.dispose()
  expect(alive(first.loaded)).toBe(0)
  expect(alive(second.loaded)).toBe(1)
  expect(second.workspace.mode.availability().kind).toBe('available')
  second.workspace.dispose()
  expect(alive(second.loaded)).toBe(0)
  expect(first.workspace.session.pdf).not.toBe(second.workspace.session.pdf)
})
