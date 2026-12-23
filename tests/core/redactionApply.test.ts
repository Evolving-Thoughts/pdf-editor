// T26.4: the precise redaction end to end (compose → remove → images → fonts → verifier
// and pdf.js), R25–R28, the fallback after a failed verification and the dialog sentences.
import { describe, expect, test } from 'vitest'
import { say } from '../../src/i18n'
import { PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib'
import { EditorStore } from '../../src/core/editorStore'
import type { EditorState, Overlay } from '../../src/core/model'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { checkAppliedRedactions, finishRedaction, MIXED_OVERLAP, type FinishInput } from '../../src/core/pdf/redactionPipeline'
import { snapshotDocument } from '../../src/core/pdf/documentOutput'
import { prepareRedaction, VERIFICATION_FAILED } from '../../src/core/pdf/redactDocument'
import { applyRedactionResult } from '../../src/core/redactions'
import { textInAreas } from '../../src/core/redaction/areaText'
import { FALLBACK_REASONS, FALLBACK_SENTENCES } from '../../src/core/redaction/removePlan'
import { verifyRedaction, type VerifyArea } from '../../src/core/redaction/verify'
import { decodeStream } from '../../src/core/redaction/streams'
import { IDLE, publishable, redactionRun } from '../../src/core/redactionRun'
import { measure, nodeEnv, openView } from './redactionEnv'
import { coverOnly, fixture } from './redactionVerifyFixture'

async function stateOf(bytes: Uint8Array, areas: readonly VerifyArea[], overlays: (pageIds: string[]) => Overlay[] = () => []): Promise<EditorState> {
  const pages = await inspectPages(bytes, 'fixture'), ids = pages.map(p => p.id)
  return { pages, pageSources: [], overlays: overlays(ids), redactions: areas.map((a, n) => ({ id: `r${n}`, pageId: ids[a.pageIndex], x: a.x, y: a.y, width: a.width, height: a.height, fill: a.fill })) }
}
const outputOf = (prepared: { source: { bytes: ArrayBuffer } }) => new Uint8Array(prepared.source.bytes)
async function pageText(bytes: Uint8Array, index: number) {
  const view = await openView(bytes)
  try { return (await view.text(index)).map(f => f.text).join(' ').replace(/\s+/g, ' ') } finally { await view.destroy() }
}

describe('the Node test env measures real glyph widths', () => {
  test('a missing measuring font fails loudly instead of falling back to equal widths', () => {
    expect(measure('12px sans-serif', 'iiii')).toBeGreaterThan(0)
    expect(measure('12px sans-serif', 'iiii')).toBeLessThan(measure('12px sans-serif', 'MMMM'))
  })
})

describe('precise redaction end to end', () => {
  test('R1: the word is gone, its neighbours stay text, every page comes from the new source', async () => {
    const f = await fixture('R1'), state = await stateOf(f.bytes, f.areas)
    const prepared = await prepareRedaction(f.bytes, state, nodeEnv())
    expect(prepared.plans).toEqual([{ kind: 'precise', pageId: state.pages![0].id, removed: expect.objectContaining({ glyphs: ' Mustermann '.length }) }])
    const text = await pageText(outputOf(prepared), 0)
    expect(text).not.toContain('Mustermann')
    expect(text).toContain('Mieterin Erika')
    expect(text).toContain('Zweite Zeile bleibt lesbar.')
    expect((await verifyRedaction(outputOf(prepared), f.areas, f.canaries)).findings).toEqual([])
    expect(prepared.replacements.every(p => p.sourceId === prepared.source.id)).toBe(true)
    expect(prepared.replacements[0]).toMatchObject({ redacted: true, redaction: { as: 'precise', areas: [expect.objectContaining({ fill: 'black' })] } })
  })

  test('R25: an addition in the area is burned in and removed, the signature outside stays an addition', async () => {
    const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([595, 842])
    page.drawText('Name:', { x: 72, y: 700, size: 12, font })
    const bytes = await doc.save(), width = font.widthOfTextAtSize('Erika Beispiel', 12)
    const area: VerifyArea = { pageIndex: 0, x: 118, y: 695, width: width + 4, height: 16, fill: 'black' }
    const state = await stateOf(bytes, [area], ([id]) => [
      { id: 'text', pageId: id, x: 120, y: 700, text: 'Erika Beispiel', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false },
      { id: 'signature', pageId: id, points: [{ x: 72, y: 600 }, { x: 120, y: 620 }, { x: 160, y: 600 }], color: '#111111', width: 1.5 },
    ])
    const prepared = await prepareRedaction(bytes, state, nodeEnv())
    expect(prepared.burned).toEqual(['text'])
    const output = outputOf(prepared), text = await pageText(output, 0)
    expect(text).toContain('Name:')
    expect(text).not.toContain('Erika')
    expect((await verifyRedaction(output, [area], { texts: ['Erika Beispiel'] })).findings).toEqual([])
    const store = new EditorStore()
    store.restore(state)
    store.dispatch(applyRedactionResult(store.state, prepared))
    expect(store.state.overlays.map(o => o.id)).toEqual(['signature'])
    expect(store.state.pages![0].burned).toBe(1)
  })

  test('R26: the precise page is less than 10 % of today\'s 300-dpi page image', async () => {
    const f = await fixture('R26'), state = await stateOf(f.bytes, f.areas)
    const prepared = await prepareRedaction(f.bytes, state, nodeEnv(300))
    expect(prepared.plans.map(p => p.kind)).toEqual(['precise'])
    const view = await openView(f.bytes, 300), composed = await nodeEnv().compose({ original: f.bytes, state })
    let raster: Uint8Array
    try {
      const image = await view.rasterize(0, state.redactions!)
      const input: FinishInput = { removed: composed.composite, pages: state.pages!, rasters: [{ pageIndex: 0, png: image.png }], areas: composed.areas, canaries: [], vanish: [] }
      const out = await finishRedaction(input)
      if (out.kind !== 'done') throw new Error(out.kind)
      raster = out.bytes
    } finally { await view.destroy() }
    expect(outputOf(prepared).length).toBeLessThan(raster.length * 0.1)
  })

  test('R27: the IBAN on both pages is removed precisely, the rest stays searchable', async () => {
    const f = await fixture('R27'), state = await stateOf(f.bytes, f.areas)
    const prepared = await prepareRedaction(f.bytes, state, nodeEnv())
    expect(prepared.plans.map(p => p.kind)).toEqual(['precise', 'precise'])
    for (const index of [0, 1]) {
      const text = await pageText(outputOf(prepared), index)
      expect(text).not.toMatch(/DE89|3704|0532/)
      expect(text).toContain('IBAN:')
      expect(text).toContain('Kontoinhaberin: Weber')
    }
    expect((await verifyRedaction(outputOf(prepared), f.areas, f.canaries)).findings).toEqual([])
  })

  test('R14: a page with an image in a format the app cannot rewrite becomes an image; the reason is kept on the page', async () => {
    const f = await fixture('R14'), state = await stateOf(f.bytes, f.areas)
    const prepared = await prepareRedaction(f.bytes, state, nodeEnv())
    expect(prepared.plans).toEqual([{ kind: 'raster', pageId: state.pages![0].id, reason: 'image-filter' }])
    expect(prepared.replacements[0]).toMatchObject({ rotation: 0, unit: 1, redaction: { as: 'raster', reason: 'image-filter' } })
    expect((await verifyRedaction(outputOf(prepared), f.areas, { texts: [] })).findings).toEqual([])
  })

  test('R34: fonts that cannot be cleaned stop everything, the message names font and pages', async () => {
    const f = await fixture('R34'), state = await stateOf(f.bytes, f.areas)
    const error = await prepareRedaction(f.bytes, state, nodeEnv()).catch(e => e as Error)
    expect(error.message).toMatch(/^Es wurde nichts angewendet\. Die Schriften „Kaputt“ \(Seite 1\) und „Variabel“ \(Seite 1\) kann die App nicht sicher bereinigen\./)
  })

  test('a black and a white area that overlap are refused before anything runs', async () => {
    const f = await fixture('R1'), a = f.areas[0]
    const state = await stateOf(f.bytes, [a, { ...a, x: a.x + 4, fill: 'white' }])
    await expect(prepareRedaction(f.bytes, state, nodeEnv())).rejects.toThrow(say(MIXED_OVERLAP))
  })
})

describe('the verification decides (Teil A step 6)', () => {
  test('pdf.js finds text left under a bar (counter-test of the pdf.js part)', async () => {
    const f = await fixture('R1'), covered = await coverOnly(f.bytes, f.areas), view = await openView(covered)
    try { expect(textInAreas({ fragments: await view.text(0), height: (await view.size(0)).height, areas: f.areas }).join('')).toBe('Mustermann') } finally { await view.destroy() }
  })
  test('a remover that only covers: the page fails the verification and falls back to its image', async () => {
    const f = await fixture('R1'), state = await stateOf(f.bytes, f.areas), base = nodeEnv()
    const env = nodeEnv(100, { compose: async snapshot => { const composed = await base.compose(snapshot); return { ...composed, removed: await coverOnly(composed.composite, f.areas) } } })
    const prepared = await prepareRedaction(f.bytes, state, env)
    expect(prepared.plans).toEqual([{ kind: 'raster', pageId: state.pages![0].id, reason: 'verification-failed' }])
    expect((await verifyRedaction(outputOf(prepared), f.areas, f.canaries)).findings).toEqual([])
    expect(await pageText(outputOf(prepared), 0)).toBe('')
  })
  test('a residue that the image fallback cannot remove: nothing is applied', async () => {
    const f = await fixture('R1'), state = await stateOf(f.bytes, f.areas), base = nodeEnv()
    const env = nodeEnv(100, { finish: async input => { const out = await base.finish(input); return out.kind === 'done' ? { ...out, findings: [{ kind: 'canary', object: 'Trailer', canary: 0 }] } : out } })
    await expect(prepareRedaction(f.bytes, state, env)).rejects.toThrow(say(VERIFICATION_FAILED))
  })
  test('text that also stands outside the areas is no canary, so a repeated word does not fail the run', async () => {
    const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
    for (const y of [700, 600]) doc.addPage([595, 842]).drawText('Kundennummer Albrecht', { x: 72, y, size: 12, font })
    const bytes = await doc.save(), x = 72 + font.widthOfTextAtSize('Kundennummer ', 12)
    const state = await stateOf(bytes, [{ pageIndex: 0, x: x - 1, y: 695, width: font.widthOfTextAtSize('Albrecht', 12) + 2, height: 16, fill: 'black' }])
    const prepared = await prepareRedaction(bytes, state, nodeEnv())
    expect(prepared.plans.map(p => p.kind)).toEqual(['precise'])
    expect(await pageText(outputOf(prepared), 1)).toContain('Albrecht')
  })
})

describe('shared resources (item 5)', () => {
  test('an original image listed in another page\'s resources but not drawn there does not survive', async () => {
    const f = await fixture('R8'), doc = await PDFDocument.load(f.bytes)
    const first = doc.getPage(0), scan = first.node.Resources()!.lookup(PDFName.of('XObject'))!
    const second = doc.addPage([595, 842])
    second.node.set(PDFName.of('Resources'), doc.context.obj({ XObject: scan }))
    const bytes = await doc.save({ useObjectStreams: false })
    const xobjects = (await PDFDocument.load(bytes)).getPage(0).node.Resources()!.lookup(PDFName.of('XObject')) as never as { lookup(n: PDFName): PDFRawStream }
    const original = decodeStream(xobjects.lookup(PDFName.of('Scan')))
    const prepared = await prepareRedaction(bytes, await stateOf(bytes, f.areas), nodeEnv())
    expect(prepared.plans.map(p => p.kind)).toEqual(['precise'])
    const out = await PDFDocument.load(outputOf(prepared))
    const same = out.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of('Subtype'))?.toString() === '/Image')
      .filter(([, o]) => { const d = decodeStream(o as PDFRawStream).bytes; return d.length === original.bytes.length && d.every((b, i) => b === original.bytes[i]) })
    expect(same).toEqual([])
  })
})

describe('RedactionRun (R28)', () => {
  test('a ready result expires when the document changes; nothing stale is published', async () => {
    const f = await fixture('R1'), store = new EditorStore()
    store.restore(await stateOf(f.bytes, f.areas))
    const version = store.getVersion()
    let run = redactionRun(IDLE, { type: 'start', runId: 'a', version })
    const env = nodeEnv(100, {
      compose: async snapshot => {
        // The document changes while the dry run works.
        store.dispatch({ label: 'edit', apply: s => { s.overlays = [] }, revert: () => {} })
        return nodeEnv().compose(snapshot)
      },
    })
    const result = await prepareRedaction(f.bytes, store.state, env)
    run = redactionRun(run, { type: 'ready', runId: 'a', result })
    expect(run.phase).toBe('ready')
    expect(publishable(run, store.getVersion())).toBeNull()
    run = redactionRun(run, { type: 'changed', version: store.getVersion() })
    expect(run).toEqual(IDLE)
    expect(store.state.pages![0].sourceId).toBe('original')
  })
  test('messages of an earlier run never finish the current one', () => {
    const run = redactionRun(redactionRun(IDLE, { type: 'start', runId: 'b', version: 3 }), { type: 'fail', runId: 'a', message: 'alt' })
    expect(run).toEqual({ phase: 'planning', runId: 'b', version: 3, step: 'reading' })
    expect(redactionRun(run, { type: 'step', runId: 'b', step: 'checking' })).toMatchObject({ step: 'checking' })
    expect(redactionRun(run, { type: 'fail', runId: 'b', message: 'x' })).toEqual({ phase: 'failed', runId: 'b', version: 3, message: 'x' })
  })
  test('the same version publishes the ready result', () => {
    const result = { source: { id: 's', bytes: new ArrayBuffer(1) }, replacements: [], newText: [], plans: [], burned: [] }
    const run = redactionRun(redactionRun(IDLE, { type: 'start', runId: 'c', version: 7 }), { type: 'ready', runId: 'c', result })
    expect(publishable(run, 7)).toBe(result)
    expect(publishable(run, 8)).toBeNull()
  })
})

test('every fallback reason has its everyday sentence, singular and plural', () => {
  expect(Object.keys(FALLBACK_SENTENCES).sort()).toEqual([...FALLBACK_REASONS].sort())
  for (const reason of FALLBACK_REASONS) {
    expect(say(FALLBACK_SENTENCES[reason].one, 'de')).toMatch(/^[A-ZÄÖÜ].*\.$/)
    expect(say(FALLBACK_SENTENCES[reason].many, 'de')).toMatch(/^[A-ZÄÖÜ].*\.$/)
  }
})

describe('the export check uses the same verification (Teil B)', () => {
  test('after applying, the check finds nothing; a raster page is named, a page turned since is checked in its new frame', async () => {
    const f = await fixture('R1'), state = await stateOf(f.bytes, f.areas)
    const prepared = await prepareRedaction(f.bytes, state, nodeEnv())
    const store = new EditorStore()
    store.restore(state)
    store.dispatch(applyRedactionResult(store.state, prepared))
    const snapshot = snapshotDocument(f.bytes, store.state)
    expect(await checkAppliedRedactions(snapshot)).toEqual({ checked: [0], residue: [], raster: [] })
    const turned = { ...store.state, pages: store.state.pages!.map(p => ({ ...p, rotation: 90 })) }
    expect(await checkAppliedRedactions(snapshotDocument(f.bytes, turned))).toEqual({ checked: [0], residue: [], raster: [] })
  })

  test('counter-test: areas over the original page are found', async () => {
    const f = await fixture('R1'), state = await stateOf(f.bytes, f.areas), page = state.pages![0]
    const pages = [{ ...page, redacted: true, redaction: { as: 'raster' as const, reason: 'inline-image' as const, areas: f.areas.map(({ x, y, width, height, fill }) => ({ x, y, width, height, fill })), frame: { box: page.box, unit: page.unit, rotation: page.rotation } } }]
    expect(await checkAppliedRedactions(snapshotDocument(f.bytes, { ...state, redactions: [], pages }))).toEqual({ checked: [0], residue: [0], raster: [0] })
  })

  test('without redacted pages there is nothing to check', async () => {
    const f = await fixture('R1'), state = await stateOf(f.bytes, [])
    expect(await checkAppliedRedactions(snapshotDocument(f.bytes, state))).toBeNull()
  })
})
