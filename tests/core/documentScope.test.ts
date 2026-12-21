// The shown document as a scope (architecture review 2026-12-20): work started for it gets one AbortSignal that ends when
// another document takes over, so late answers stop where they are instead of every caller asking again.
import { beforeEach, expect, test, vi } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { DocumentSession, type FilePorts } from '../../src/core/documentSession'
import { EditorStore } from '../../src/core/editorStore'
import type { PdfHandle } from '../../src/core/pdf/loadPdf'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import type { DraftRecord } from '../../src/core/persistence/drafts'

const pdfBytes = async () => {
  const doc = await PDFDocument.create()
  doc.addPage([200, 300])
  return doc.save()
}
const file = async (name: string) => new File([(await pdfBytes()).slice()], name, { type: 'application/pdf' })
const ports: FilePorts = { askPassword: async () => null }
const flush = () => new Promise(resolve => setTimeout(resolve, 20))

let session: DocumentSession, signals: (AbortSignal | undefined)[], gates: (() => void)[], gated: boolean
beforeEach(() => {
  signals = []
  gates = []
  gated = false
  session = new DocumentSession(new EditorStore(), async (_name, _bytes, signal) => {
    signals.push(signal)
    if (gated) await new Promise<void>(pass => gates.push(pass))
    return { destroy: vi.fn(async () => undefined) } as unknown as PdfHandle
  })
})
async function record(id: string): Promise<DraftRecord> {
  const bytes = await pdfBytes()
  return { id, name: `${id}.pdf`, createdAt: 1, updatedAt: 2, overlays: [], pages: await inspectPages(bytes, `${id}.pdf`), pageSources: [], pdfBytes: bytes.slice().buffer as ArrayBuffer }
}

test('a watch holds a signal that ends when another document takes over', async () => {
  await session.openFile(await file('a.pdf'), ports)
  const watch = session.watch()
  expect(watch.signal.aborted).toBe(false)
  expect(watch.sameDocument()).toBe(true)
  await session.openFile(await file('b.pdf'), ports)
  expect(watch.signal.aborted).toBe(true)
  expect(watch.sameDocument()).toBe(false)
  expect(session.watch().signal.aborted).toBe(false)
})

test('closing the document ends its scope', async () => {
  await session.openFile(await file('a.pdf'), ports)
  const watch = session.watch()
  session.close()
  expect(watch.signal.aborted).toBe(true)
})

test('a draft that loses to a newer opening has its loading aborted', async () => {
  gated = true
  const old = session.openDraft('d', { read: async () => record('d') })
  for (let tries = 0; !gates.length && tries < 100; tries++) await flush()
  expect(signals[0]).toBeDefined()
  gated = false
  expect(await session.openFile(await file('new.pdf'), ports)).toBe(true)
  expect(signals[0]!.aborted).toBe(true)
  gates[0]()
  expect(await old).toBe('outdated')
})

test('a file opening that loses to a newer one has its loading aborted', async () => {
  gated = true
  const old = session.openFile(await file('slow.pdf'), ports)
  for (let tries = 0; !gates.length && tries < 100; tries++) await flush()
  gated = false
  expect(await session.openFile(await file('fast.pdf'), ports)).toBe(true)
  expect(signals[0]!.aborted).toBe(true)
  gates[0]()
  expect(await old).toBe(false)
  expect(session.draft?.name).toBe('fast.pdf')
})

test('an opening still asking to leave does not publish after the session closed or was disposed', async () => {
  for (const end of ['close', 'dispose'] as const) {
    const store = new EditorStore(), loaded: PdfHandle[] = []
    const own = new DocumentSession(store, async () => { const next = { destroy: vi.fn(async () => undefined) } as unknown as PdfHandle; loaded.push(next); return next })
    await own.openFile(await file('a.pdf'), ports)
    let answer: (yes: boolean) => void = () => {}
    own.guard({ mayLeave: () => new Promise<boolean>(resolve => { answer = resolve }) })
    const opening = own.openFile(await file('b.pdf'), ports)
    await flush()
    own[end]()
    answer(true)
    expect(await opening, end).toBe(false)
    expect(loaded, end).toHaveLength(1)
  }
})
