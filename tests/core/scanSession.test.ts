import { describe, expect, test, vi } from 'vitest'
import { PDFDocument, PDFName } from 'pdf-lib'
import { EditorStore } from '../../src/core/editorStore'
import { straightenPage, type DocumentPage } from '../../src/core/pages'
import { inspectPages, preparePages } from '../../src/core/pdf/pageOperations'
import { pageHasWidgets } from '../../src/core/pdf/acroForm'
import type { CornerGuess } from '../../src/core/scan/findSheet'
import { fullQuad, type Quad } from '../../src/core/scan/geometry'
import { cameraProblemOf, ScanSession, type ScanPorts } from '../../src/core/scan/scanSession'
import { answerScan, ScanAnalyst, type ScanReply, type ScanRequest, type ScanWorkerLike } from '../../src/core/scan/scanWorker'
import { scanPageSize, scanPdfBytes, SCAN_SHORT_SIDE_PT } from '../../src/core/scan/scanPages'
import { JPEG_DATA_URL } from '../imageFixtures.js'
import { photo } from './scanFixture'

const settled = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }
function deferred<T>() {
  let answer!: (value: T) => void, fail!: (problem: unknown) => void
  const promise = new Promise<T>((resolve, reject) => { answer = resolve; fail = reject })
  return { promise, answer, fail }
}
interface Shot { width: number; height: number; name: string }
const SHOT: Shot = { width: 400, height: 600, name: 'a' }
const SHEET: Quad = [{ x: 40, y: 50 }, { x: 360, y: 60 }, { x: 370, y: 560 }, { x: 30, y: 550 }]

function setup({ camera = 'works' as 'works' | Error } = {}) {
  const released: string[] = [], delivered: string[][] = []
  let cameraOpen = false
  const guesses: ReturnType<typeof deferred<CornerGuess>>[] = []
  const straightened: ReturnType<typeof deferred<string>>[] = []
  let deliver = () => Promise.resolve()
  const ports: ScanPorts<Shot, string> = {
    openCamera: async () => { if (camera !== 'works') throw camera; cameraOpen = true },
    closeCamera: () => { cameraOpen = false },
    guess: () => { const d = deferred<CornerGuess>(); guesses.push(d); return d.promise },
    straighten: () => { const d = deferred<string>(); straightened.push(d); return d.promise },
    releaseShot: shot => { released.push(`shot ${shot.name}`) },
    releasePage: page => { released.push(`page ${page}`) },
    cameraProblem: error => cameraProblemOf(error, { secure: true, supported: true }),
  }
  const session = new ScanSession(ports)
  const finish = () => session.finish(pages => { delivered.push([...pages]); return deliver() })
  return { session, finish, released, delivered, guesses, straightened, cameraOpen: () => cameraOpen, failDelivery: (error: unknown) => { deliver = () => Promise.reject(error) } }
}

describe('the scan flow (T39.10)', () => {
  test('camera, sheet found, corners nudged, two pages taken, then handed on in order; the camera stops at the end', async () => {
    const { session, finish, guesses, straightened, delivered, cameraOpen, released } = setup()
    await session.startCamera()
    expect(session.state.step.kind).toBe('camera')
    expect(cameraOpen()).toBe(true)

    void session.took(SHOT, 'camera')
    expect(session.state.step.kind).toBe('analysing')
    guesses[0].answer({ kind: 'sheet', quad: SHEET })
    await settled()
    const step = session.state.step
    expect(step.kind === 'corners' && step.quad).toEqual(SHEET)

    session.moveCorner(0, { x: -20, y: 45 })
    const moved = session.state.step
    expect(moved.kind === 'corners' && moved.quad[0]).toEqual({ x: 0, y: 45 })

    void session.accept()
    straightened[0].answer('page 1')
    await settled()
    expect(session.state.step.kind).toBe('camera')
    expect(session.state.pages).toEqual(['page 1'])
    expect(released).toEqual(['shot a'])

    void session.took({ ...SHOT, name: 'b' }, 'camera')
    guesses[1].answer({ kind: 'none', quad: fullQuad(400, 600) })
    await settled()
    void session.accept()
    straightened[1].answer('page 2')
    await settled()

    expect(await finish()).toBe(true)
    expect(delivered).toEqual([['page 1', 'page 2']])
    expect(session.state.step.kind).toBe('closed')
    expect(cameraOpen()).toBe(false)
  })

  test('without camera permission the flow says why and the picture file is the way in; it returns there after a page', async () => {
    const denied = Object.assign(new Error('no'), { name: 'NotAllowedError' })
    const { session, guesses, straightened } = setup({ camera: denied })
    await session.startCamera()
    expect(session.state.step.kind).toBe('choose')
    expect(session.state.cameraProblem).toBe('denied')
    void session.took(SHOT, 'file')
    guesses[0].answer({ kind: 'none', quad: fullQuad(400, 600) })
    await settled()
    void session.accept()
    straightened[0].answer('page 1')
    await settled()
    expect(session.state.step.kind).toBe('choose')
    expect(session.state.cameraProblem).toBe('denied')
  })

  test('camera problems are named for the person', () => {
    const named = (name: string) => cameraProblemOf({ name }, { secure: true, supported: true })
    expect(named('NotAllowedError')).toBe('denied')
    expect(named('NotFoundError')).toBe('missing')
    expect(named('NotReadableError')).toBe('busy')
    expect(named('TypeError')).toBe('failed')
    expect(cameraProblemOf(null, { secure: false, supported: true })).toBe('insecure')
    expect(cameraProblemOf(null, { secure: true, supported: false })).toBe('unsupported')
  })

  test('crossed corners are refused with a reason, and nothing is straightened', async () => {
    const { session, guesses, straightened } = setup()
    await session.startCamera()
    void session.took(SHOT, 'camera')
    guesses[0].answer({ kind: 'sheet', quad: SHEET })
    await settled()
    session.moveCorner(0, { x: 380, y: 580 })
    expect(await session.accept()).toBe(false)
    expect(session.state.problem?.key).toBe('scan.cornersCrossed')
    expect(straightened).toHaveLength(0)
    session.resetCorners('found')
    const step = session.state.step
    expect(step.kind === 'corners' && step.quad).toEqual(SHEET)
  })

  test('closing while a picture is analysed lets everything go; a late answer changes nothing', async () => {
    const { session, guesses, released, cameraOpen } = setup()
    await session.startCamera()
    void session.took(SHOT, 'camera')
    session.close()
    guesses[0].answer({ kind: 'sheet', quad: SHEET })
    await settled()
    expect(session.state.step.kind).toBe('closed')
    expect(released).toEqual(['shot a'])
    expect(cameraOpen()).toBe(false)
  })

  test('a failed hand-over keeps the pages and says so; a picture still being set straight must be decided first', async () => {
    const { session, finish, guesses, straightened, failDelivery } = setup()
    await session.startCamera()
    void session.took(SHOT, 'camera')
    guesses[0].answer({ kind: 'sheet', quad: SHEET })
    await settled()
    void session.accept()
    straightened[0].answer('page 1')
    await settled()
    void session.took({ ...SHOT, name: 'b' }, 'camera')
    guesses[1].answer({ kind: 'sheet', quad: SHEET })
    await settled()
    expect(await finish()).toBe(false)
    expect(session.state.problem?.key).toBe('scan.pendingShot')
    session.retake()
    failDelivery(new Error('disk full'))
    expect(await finish()).toBe(false)
    expect(session.state.pages).toEqual(['page 1'])
    expect(session.state.problem?.key).toBe('scan.finishFailed')
  })
})

test('the camera stops on its own (screen lock, permission taken back): said, the pages stay, and it starts again (Codex 8, Gemini 9)', async () => {
  const { session, guesses, straightened, cameraOpen } = setup()
  await session.startCamera()
  void session.took(SHOT, 'camera')
  guesses[0].answer({ kind: 'sheet', quad: SHEET })
  await settled()
  void session.accept()
  straightened[0].answer('page 1')
  await settled()
  expect(session.state.step.kind).toBe('camera')
  session.cameraLost()
  expect(cameraOpen()).toBe(false)
  expect(session.state).toMatchObject({ step: { kind: 'choose' }, pages: ['page 1'] })
  expect(session.state.problem?.key).toBe('scan.cameraLost')
  await session.startCamera()
  expect(session.state.step.kind).toBe('camera')
  expect(cameraOpen()).toBe(true)
  expect(session.state.pages).toEqual(['page 1'])
})

test('a camera lost while a picture is set straight: afterwards the flow returns to the choice, not to a dead camera', async () => {
  const { session, guesses, straightened, cameraOpen } = setup()
  await session.startCamera()
  void session.took(SHOT, 'camera')
  guesses[0].answer({ kind: 'sheet', quad: SHEET })
  await settled()
  session.cameraLost()
  expect(cameraOpen()).toBe(false)
  expect(session.state.step.kind).toBe('corners')
  void session.accept()
  straightened[0].answer('page 1')
  await settled()
  expect(session.state).toMatchObject({ step: { kind: 'choose' }, pages: ['page 1'] })
})

test('a photo chosen while the camera runs stops the camera, so its light goes out (Gemini 9)', async () => {
  const { session, cameraOpen } = setup()
  await session.startCamera()
  void session.took(SHOT, 'file')
  expect(cameraOpen()).toBe(false)
})

test('closing while the PDF is being made: the late PDF is not handed on (Codex 14)', async () => {
  const { session, guesses, straightened } = setup()
  await session.startCamera()
  void session.took(SHOT, 'camera')
  guesses[0].answer({ kind: 'sheet', quad: SHEET })
  await settled()
  void session.accept()
  straightened[0].answer('page 1')
  await settled()
  const made = deferred<void>()
  let stillWanted: (() => boolean) | undefined
  const finishing = session.finish(async (_pages, wanted) => {
    stillWanted = wanted
    await made.promise
  })
  expect(session.state.step.kind).toBe('finishing')
  expect(stillWanted?.()).toBe(true)
  session.close()
  expect(stillWanted?.()).toBe(false)
  made.answer()
  expect(await finishing).toBe(false)
})

describe('scan pages as PDF (T39.10)', () => {
  const jpeg = () => Uint8Array.from(atob(JPEG_DATA_URL.split(',')[1]), c => c.charCodeAt(0))

  test('one page per picture, 210 mm on the short side, the picture as JPEG filling it', async () => {
    const bytes = await scanPdfBytes([{ jpeg: jpeg(), width: 1654, height: 2339 }, { jpeg: jpeg(), width: 2339, height: 1654 }])
    const doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBe(2)
    const [first, second] = doc.getPages().map(page => page.getSize())
    expect(first.width).toBeCloseTo(SCAN_SHORT_SIDE_PT, 1)
    expect(first.height).toBeCloseTo(841.9, 0)
    expect(second.height).toBeCloseTo(SCAN_SHORT_SIDE_PT, 1)
    expect(new TextDecoder('latin1').decode(bytes)).toContain('/DCTDecode')
    expect(scanPageSize(300, 900).height).toBeCloseTo(SCAN_SHORT_SIDE_PT * 3, 3)
  })

  test('„Gerade rücken“ swaps the page in place in one undo step, keeps its objects and drops its recognized text', async () => {
    const store = new EditorStore()
    const old: DocumentPage = { id: 'p1', name: 'Seite 1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 90,
      ocr: [{ text: 'alt', x: 1, y: 1, dx: 1, dy: 0, height: 10 }] }
    const other: DocumentPage = { ...old, id: 'p2', name: 'Seite 2', sourceIndex: 1, rotation: 0, ocr: undefined }
    store.restore({ overlays: [{ kind: 'comment', id: 'c', pageId: 'p1', x: 10, y: 10, text: 'bleibt' } as never], pages: [old, other], pageSources: [] })
    const made = await preparePages(await scanPdfBytes([{ jpeg: jpeg(), width: 1654, height: 2339 }], { width: 842, height: 595 }), 'Gerade')
    store.dispatch(straightenPage(store.state, 'p1', { page: made.pages[0], source: made.source }, { pageHasFields: false }))
    const now = store.state.pages![0]
    expect(now).toMatchObject({ id: 'p1', name: 'Seite 1', sourceId: made.source.id, rotation: 0 })
    expect(now.ocr).toBeUndefined()
    expect(store.state.pages![1]).toEqual(other)
    expect(store.state.overlays.map(o => o.id)).toEqual(['c'])
    expect(store.state.pageSources?.map(s => s.id)).toEqual([made.source.id])
    store.undo()
    expect(store.state.pages![0]).toEqual(old)
    expect(store.state.pageSources).toEqual([])
  })

  test('a sheet of other proportions keeps the objects where they were on the page (Gemini review 7)', async () => {
    const store = new EditorStore()
    const old: DocumentPage = { id: 'p1', name: 'Seite 1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 }
    store.restore({ overlays: [{ kind: 'comment', id: 'c', pageId: 'p1', x: 100, y: 800, text: 'oben' } as never], pages: [old], pageSources: [] })
    const made = await preparePages(await scanPdfBytes([{ jpeg: jpeg(), width: 1654, height: 1170 }], { width: 595, height: 421 }), 'Gerade')
    store.dispatch(straightenPage(store.state, 'p1', { page: made.pages[0], source: made.source }, { pageHasFields: false }))
    const comment = store.state.overlays[0] as unknown as { x: number; y: number }
    expect(comment.x).toBeCloseTo(100, 0)
    expect(comment.y).toBeCloseTo(400, 0)
    store.undo()
    expect(store.state.overlays[0]).toMatchObject({ x: 100, y: 800 })
  })

  test('a picture near the edge of a sheet that gets shorter stays whole on the page, in its own proportions (Gemini review 4)', async () => {
    const store = new EditorStore()
    const old: DocumentPage = { id: 'p1', name: 'Seite 1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 }
    store.restore({ overlays: [{ id: 'i', pageId: 'p1', x: 100, y: 20, width: 100, height: 80, dataUrl: JPEG_DATA_URL } as never], pages: [old], pageSources: [] })
    const made = await preparePages(await scanPdfBytes([{ jpeg: jpeg(), width: 1654, height: 1170 }], { width: 595, height: 421 }), 'Gerade')
    store.dispatch(straightenPage(store.state, 'p1', { page: made.pages[0], source: made.source }, { pageHasFields: false }))
    const picture = store.state.overlays[0] as unknown as { x: number; y: number; width: number; height: number }
    expect([picture.width, picture.height]).toEqual([100, 80])
    expect(picture.y).toBeGreaterThanOrEqual(0)
    expect(picture.y + picture.height).toBeLessThanOrEqual(421.5)
  })

  test('fields placed in the editor keep the page from being straightened, like fields of the file (Gemini review 4)', async () => {
    const store = new EditorStore()
    const page: DocumentPage = { id: 'p1', name: 'Seite 1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 }
    store.restore({ overlays: [{ kind: 'field', id: 'f', pageId: 'p1', x: 60, y: 60, width: 120, height: 20 } as never], pages: [page], pageSources: [] })
    const made = await preparePages(await scanPdfBytes([{ jpeg: jpeg(), width: 120, height: 60 }]), 'Gerade')
    expect(() => straightenPage(store.state, 'p1', { page: made.pages[0], source: made.source }, { pageHasFields: false })).toThrow(/Formularfeldern/)
  })

  test('form widgets of any kind on the page are found in its file, not taken from what the editor has inspected so far (Gemini review 7)', async () => {
    const doc = await PDFDocument.create(), first = doc.addPage([595, 842])
    doc.addPage([595, 842])
    doc.getForm().createButton('Senden').addToPage('Senden', first, { x: 60, y: 60, width: 80, height: 20 })
    const original = await doc.save()
    const pages = await inspectPages(original, 'original')
    expect(await pageHasWidgets(original, [], pages[0])).toBe(true)
    expect(await pageHasWidgets(original, [], pages[1])).toBe(false)
    expect(await pageHasWidgets(new Uint8Array([1, 2, 3]), [], { ...pages[1], hasForms: undefined })).toBe(true)
  })

  test('a widget outside the field tree, with its subtype behind a reference, is found too (Codex review 4)', async () => {
    const doc = await PDFDocument.create(), page = doc.addPage([595, 842])
    const widget = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: doc.context.register(PDFName.of('Widget')), Rect: [60, 60, 140, 80] }))
    page.node.addAnnot(widget)
    const original = await doc.save()
    const [inspected] = await inspectPages(original, 'original')
    expect(inspected.hasForms).toBe(false)
    expect(await pageHasWidgets(original, [], inspected)).toBe(true)
  })

  test('redacted pages and pages with fields are not straightened', async () => {
    const store = new EditorStore()
    const page: DocumentPage = { id: 'p1', name: 'Seite 1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 }
    store.restore({ overlays: [], pages: [{ ...page, redacted: true }], pageSources: [] })
    const made = await preparePages(await scanPdfBytes([{ jpeg: jpeg(), width: 120, height: 60 }]), 'Gerade')
    const input = { page: made.pages[0], source: made.source }
    expect(() => straightenPage(store.state, 'p1', input, { pageHasFields: false })).toThrow(/geschwärzte Seite/)
    store.restore({ overlays: [], pages: [page], pageSources: [] })
    expect(() => straightenPage(store.state, 'p1', input, { pageHasFields: true })).toThrow(/Formularfeldern/)
  })
})

describe('the scan worker (T39.10)', () => {
  test('answers a guess and a warp, and a crash fails what is still waiting', async () => {
    const image = photo(300, 400, [{ x: 40, y: 40 }, { x: 260, y: 50 }, { x: 270, y: 360 }, { x: 30, y: 350 }])
    const fake: ScanWorkerLike & { crash(): void } = {
      onmessage: null, onerror: null, onmessageerror: null, terminate: () => undefined,
      postMessage(request: ScanRequest) { queueMicrotask(() => this.onmessage?.({ data: answerScan(request) } as MessageEvent<ScanReply>)) },
      crash() { this.onerror?.({ preventDefault: () => undefined } as ErrorEvent) },
    }
    const analyst = new ScanAnalyst(() => fake)
    expect((await analyst.guess(image, 'photo')).kind).toBe('sheet')
    const out = await analyst.warp(image, fullQuad(300, 400), { width: 30, height: 40 })
    expect([out.width, out.height, out.data.length]).toEqual([30, 40, 30 * 40 * 4])
    const silent: ScanWorkerLike & { crash(): void } = { ...fake, postMessage: () => undefined }
    const second = new ScanAnalyst(() => silent)
    const waiting = second.guess(image, 'photo')
    silent.crash()
    await expect(waiting).rejects.toThrow('scan worker failed')
  })

  test('a worker that stops answering is ended after the deadline and a new one answers the next picture (Codex 7, Gemini 9)', async () => {
    vi.useFakeTimers()
    try {
      const image = photo(300, 400, [{ x: 40, y: 40 }, { x: 260, y: 50 }, { x: 270, y: 360 }, { x: 30, y: 350 }])
      const ended: number[] = []
      let spawned = 0
      const spawn = (): ScanWorkerLike => {
        const number = ++spawned
        return {
          onmessage: null, onerror: null, onmessageerror: null, terminate: () => { ended.push(number) },
          // The first worker hangs; the next one answers.
          postMessage(request: ScanRequest) { if (number > 1) queueMicrotask(() => this.onmessage?.({ data: answerScan(request) } as MessageEvent<ScanReply>)) },
        }
      }
      const analyst = new ScanAnalyst(spawn, 1000)
      const stuck = analyst.guess(image, 'photo')
      const said = expect(stuck).rejects.toThrow()
      await vi.advanceTimersByTimeAsync(1001)
      await said
      expect(ended).toEqual([1])
      expect((await analyst.guess(image, 'photo')).kind).toBe('sheet')
      expect(spawned).toBe(2)
    } finally { vi.useRealTimers() }
  })

  test('an answer that cannot be read (messageerror) or a request that cannot be sent fails at once instead of hanging', async () => {
    const image = photo(300, 400, [{ x: 40, y: 40 }, { x: 260, y: 50 }, { x: 270, y: 360 }, { x: 30, y: 350 }])
    const garbled: ScanWorkerLike = {
      onmessage: null, onerror: null, onmessageerror: null, terminate: () => undefined,
      postMessage() { queueMicrotask(() => this.onmessageerror?.({} as MessageEvent)) },
    }
    await expect(new ScanAnalyst(() => garbled).guess(image, 'photo')).rejects.toThrow()
    const unsendable: ScanWorkerLike = {
      onmessage: null, onerror: null, onmessageerror: null, terminate: () => undefined,
      postMessage() { throw new DOMException('out of memory', 'DataCloneError') },
    }
    await expect(new ScanAnalyst(() => unsendable).guess(image, 'photo')).rejects.toThrow()
  })
})

test('a flow closed when its dialog went away starts over empty when the dialog is shown again (React StrictMode)', async () => {
  const { session, guesses } = setup()
  await session.startCamera()
  session.close()
  session.open()
  expect(session.state).toMatchObject({ step: { kind: 'choose' }, pages: [], problem: null, cameraProblem: null })
  await session.startCamera()
  expect(session.state.step.kind).toBe('camera')
  expect(guesses).toHaveLength(0)
})
