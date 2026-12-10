import { expect, test, vi } from 'vitest'
import { FoilLift } from '../../src/core/foilLift'
import { msg } from '../../src/i18n'
import type { DocumentPage } from '../../src/core/pages'
import type { PdfHandle } from '../../src/core/pdf/loadPdf'

const sheet = (id: string, extra: Partial<DocumentPage> = {}): DocumentPage =>
  ({ id, name: id, sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 600, height: 800 }, unit: 1, rotation: 0, ...extra })
const handle = () => ({ destroy: vi.fn(async () => undefined) }) as unknown as PdfHandle & { destroy: ReturnType<typeof vi.fn> }
const doc = {}

test('without changed original text, lifting shows the original at once and nothing is prepared', () => {
  const prepare = vi.fn()
  const lift = new FoilLift(prepare)
  lift.lift([sheet('p0')], doc)
  expect(lift.state).toEqual({ kind: 'lifted', original: null, problem: null })
  expect(prepare).not.toHaveBeenCalled()
  lift.land()
  expect(lift.state).toEqual({ kind: 'laid' })
})

test('changed pages are shown from the source they had before the correction, prepared once per page set', async () => {
  const original = handle()
  const prepare = vi.fn(async () => original)
  const lift = new FoilLift(prepare)
  const pages = [sheet('p0'), sheet('p1', { sourceId: 'rev-2', revisionOf: 'original', sourceIndex: 1 })]
  lift.lift(pages, doc)
  expect(lift.state).toEqual({ kind: 'lifting' })
  expect(prepare).toHaveBeenCalledWith([expect.objectContaining({ id: 'p1', sourceId: 'original', sourceIndex: 1, revisionOf: undefined })])
  await vi.waitFor(() => expect(lift.state.kind).toBe('lifted'))
  expect(lift.state).toEqual({ kind: 'lifted', original: { handle: original, pageNumber: new Map([['p1', 1]]) }, problem: null })
  lift.land()
  lift.lift(pages, doc)
  expect(lift.state).toEqual({ kind: 'lifted', original: { handle: original, pageNumber: new Map([['p1', 1]]) }, problem: null })
  expect(prepare).toHaveBeenCalledTimes(1)
})

test('another page set or another document prepares anew and releases the old original', async () => {
  const first = handle(), second = handle()
  const prepare = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second)
  const lift = new FoilLift(prepare)
  const changed = sheet('p1', { revisionOf: 'original' })
  lift.lift([changed], doc)
  await vi.waitFor(() => expect(lift.state.kind).toBe('lifted'))
  lift.land()
  lift.lift([changed], {})
  expect(first.destroy).toHaveBeenCalled()
  await vi.waitFor(() => expect(lift.state).toMatchObject({ kind: 'lifted', original: { handle: second } }))
})

test('a document closed while its original is prepared throws the late answer away', async () => {
  const late = handle()
  let answer: (value: PdfHandle) => void = () => undefined
  const lift = new FoilLift(() => new Promise(resolve => { answer = resolve }))
  lift.lift([sheet('p1', { revisionOf: 'original' })], doc)
  lift.reset()
  expect(lift.state).toEqual({ kind: 'laid' })
  answer(late)
  await vi.waitFor(() => expect(late.destroy).toHaveBeenCalled())
  expect(lift.state).toEqual({ kind: 'laid' })
})

test('landing while preparing stays landed; a failed preparation still lifts, and says why', async () => {
  const ready = handle()
  const lift = new FoilLift(vi.fn().mockResolvedValueOnce(ready).mockRejectedValueOnce(new Error('kaputt')))
  const pages = [sheet('p1', { revisionOf: 'original' })]
  lift.lift(pages, doc)
  lift.land()
  await Promise.resolve()
  expect(lift.state).toEqual({ kind: 'laid' })
  expect(ready.destroy).not.toHaveBeenCalled()
  lift.reset()
  expect(ready.destroy).toHaveBeenCalled()
  lift.lift(pages, doc)
  await vi.waitFor(() => expect(lift.state).toEqual({ kind: 'lifted', original: null, problem: msg('pages.liftFailed') }))
})
