import { PDFDocument, StandardFonts } from 'pdf-lib'
import { describe, expect, test } from 'vitest'
import { EditorStore } from '../../src/core/editorStore'
import type { Textbox } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import { inspectPageSource, previewPageSource } from '../../src/core/sourceText/mixedPdf'
import { previewPageSources } from '../../src/core/sourceText/mixedBatch'
import type { SourceAnalysis, SourceEdit } from '../../src/core/sourceText/client'
import { blockIdentity } from '../../src/core/sourceText/paragraphCheck'
import { paragraphIdentity } from '../../src/core/sourceText/paragraphFlow'
import { keyOf, SourceTextSession, type SessionScreen, type SourceWorker } from '../../src/core/sourceText/session'
import { DEFAULT_TEXT_STYLE } from '../../src/core/textboxes'
import { say, sayText } from '../../src/i18n'

const LEAD = 15
const words = 'Die Miete beträgt achthundertsiebzig Euro monatlich zuzüglich Nebenkosten und ist im Voraus spätestens am dritten Werktag eines Monats zu zahlen'
/** § 3 (four lines), § 4 and § 5 right below it, a page number far below. */
async function contract() {
  const d = await PDFDocument.create(), font = await d.embedFont(StandardFonts.Helvetica)
  const lines: string[] = []
  let line = ''
  for (const w of words.split(' ')) { const next = line ? `${line} ${w}` : w; if (font.widthOfTextAtSize(next, 12) > 230) { lines.push(line); line = w } else line = next }
  lines.push(line)
  const p = d.addPage([595, 842]), top = 700
  p.drawText(lines.join('\n'), { x: 50, y: top, size: 12, font, lineHeight: LEAD })
  const next = top - lines.length * LEAD - 2
  p.drawText('Paragraph four keeps its words.', { x: 50, y: next, size: 12, font })
  p.drawText('Paragraph five keeps its words too.', { x: 50, y: next - 20, size: 12, font })
  p.drawText('Seite 1', { x: 280, y: 40, size: 10, font })
  const bytes = await d.save()
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}
const longer = (t: string) => t.replace(' zu zahlen', ' auf das Konto des Vermieters zu zahlen')
const shorter = (t: string) => t.replace('achthundertsiebzig', 'neunhundert')
const buffer = (out: Uint8Array) => out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer
const settled = async (rounds = 40) => { for (let i = 0; i < rounds; i++) await new Promise(resolve => setTimeout(resolve)) }
const until = async (done: () => boolean) => { for (let i = 0; i < 400 && !done(); i++) await new Promise(resolve => setTimeout(resolve, 5)) }

/** The ports as the panel lends them, played by the core itself: reading, the page as an edit makes it, and rendering. */
function ports() {
  const inspected: ArrayBuffer[] = [], previews: { bytes: ArrayBuffer; edits: readonly SourceEdit[] }[] = []
  const worker: SourceWorker = {
    inspect: async (bytes, sourceIndex) => { inspected.push(bytes); return await inspectPageSource(new Uint8Array(bytes), sourceIndex) as SourceAnalysis },
    preview: async (bytes, edit) => {
      const edits = 'selection' in edit ? [edit] : edit
      previews.push({ bytes, edits })
      return buffer(await previewPageSources(new Uint8Array(bytes), [...edits]))
    },
    render: async () => undefined,
    glyphs: async () => new Map(),
  }
  return { worker, inspected, previews }
}

async function setup(overlays: Textbox[] = []) {
  const original = await contract()
  const page: DocumentPage = { id: 'p1', name: '1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 }
  const store = new EditorStore()
  store.restore({ overlays, pages: [page], pageSources: [] })
  const session = new SourceTextSession(store, { original: () => original, now: () => Date.now() })
  const { worker, inspected, previews } = ports()
  const screen: SessionScreen = { worker, beforeFinish: async () => undefined, close: () => undefined, confirm: async () => true, openDraft: () => undefined, showPage: () => undefined }
  session.open('p1', screen)
  session.read('p1', original, 0)
  await until(() => !!session.state.reading)
  const analysis = session.state.reading!.analysis
  const block = (start: string) => analysis.blocks.find(b => b.text.startsWith(start))!
  return { store, session, original, inspected, previews, analysis, block }
}

/** The smallest push (one line, then in half points) the PDF edit accepts for this text. */
async function acceptedShift(bytes: ArrayBuffer, text: string) {
  const a = await inspectPageSource(new Uint8Array(bytes), 0)
  const run = a.runs.find(r => r.paragraph?.text.startsWith('Die Miete'))!
  for (let shift = LEAD; shift <= 2 * LEAD; shift += 0.5) {
    try { await previewPageSource(new Uint8Array(bytes), { digest: a.digest, runId: run.id, expectedText: run.text, scope: 'paragraph' }, text, { push: shift }); return shift } catch { /* the next half point */ }
  }
  throw new Error('no push accepted')
}

describe('the session checks a paragraph from start to end (T33.4)', () => {
  test('a draft that does not fit stays open with the session’s own reason, and nothing is checked', async () => {
    const { session, previews, block } = await setup()
    const miete = block('Die Miete'), key = keyOf('p1', blockIdentity(miete))
    session.edit(key, longer(miete.text), miete.text, { start: 0, end: 0 })
    session.leave(key, longer(miete.text))
    const status = session.status(key)
    if (status.kind !== 'refused') throw new Error(status.kind)
    expect(sayText(status.reason)).toMatch(/zu lang/)
    expect(previews).toHaveLength(0)
  })

  test('a fitting draft is found by its identity, previewed once and taken over; the new identity is its own', async () => {
    const { store, session, previews, block } = await setup()
    const miete = block('Die Miete'), key = keyOf('p1', blockIdentity(miete)), text = shorter(miete.text)
    session.edit(key, text, miete.text, { start: 0, end: 0 })
    session.leave(key, text)
    await until(() => session.status(key).kind !== 'checking')
    expect(previews).toHaveLength(1)
    expect(previews[0].edits[0]).toMatchObject({ selection: { runId: miete.runId, scope: 'paragraph' }, replacement: text })
    expect(store.state.pages![0].sourceId).not.toBe('original')
    expect(session.state.passed).toEqual({ pageId: 'p1', ident: paragraphIdentity(text, miete.lines[0].left, miete.lines[0].baseline) })
  })

  test('pushed paragraphs keep their drafts under their new place, the same identity the new page gives them', async () => {
    const { store, session, original, block } = await setup()
    const miete = block('Die Miete'), four = block('Paragraph four')
    const key = keyOf('p1', blockIdentity(miete)), below = keyOf('p1', blockIdentity(four))
    const text = longer(miete.text), shift = await acceptedShift(original, text)
    session.edit(below, 'Paragraph four keeps its words!', four.text, { start: 0, end: 0 })
    session.edit(key, text, miete.text, { start: 0, end: 0 })
    session.choose(key, text, { kind: 'push', shift })
    await until(() => session.status(key).kind !== 'checking' && session.status(key).kind !== 'queued')
    expect(store.state.pages![0].sourceId).not.toBe('original')
    const moved = keyOf('p1', paragraphIdentity(four.text, four.lines[0].left, four.lines[0].baseline - shift))
    expect(session.state.drafts.drafts).toEqual({ [moved]: 'Paragraph four keeps its words!' })
    const now = store.state.pageSources!.find(source => source.id === store.state.pages![0].sourceId)!.bytes
    const again = await inspectPageSource(new Uint8Array(now), 0)
    expect(again.blocks.map(blockIdentity)).toContain(moved.slice(moved.indexOf('\u0001') + 1))
  })

  test('a paragraph no longer on the page is refused as gone, without a preview', async () => {
    const { session, previews } = await setup()
    const key = keyOf('p1', paragraphIdentity('Ein Absatz, den es nicht gibt', 50, 300))
    session.edit(key, 'Neu', 'Ein Absatz, den es nicht gibt', { start: 0, end: 0 })
    session.leave(key, 'Neu')
    await until(() => session.status(key).kind === 'refused')
    const status = session.status(key)
    expect(status.kind === 'refused' && say(status.reason as never)).toMatch(/nicht mehr eindeutig zu finden/)
    expect(previews).toHaveLength(0)
  })
})

describe('the guard against edits on the page (T33.4)', () => {
  const box = (y: number): Textbox => ({ ...DEFAULT_TEXT_STYLE, id: 'note', pageId: 'p1', x: 320, y, text: 'Notiz' })

  test('with an edit elsewhere on the page, the session reads the result and says what the change touched', async () => {
    const { store, session, original, inspected, block } = await setup([box(120)])
    const miete = block('Die Miete'), key = keyOf('p1', blockIdentity(miete)), text = shorter(miete.text)
    session.edit(key, text, miete.text, { start: 0, end: 0 })
    session.leave(key, text)
    await until(() => session.status(key).kind !== 'checking')
    await settled()
    expect(store.state.pages![0].sourceId).not.toBe('original')
    // Read once for editing, once more for the result: without „touched“ the revision would be refused (touchUnknown).
    expect(inspected).toHaveLength(2)
    expect(inspected[0]).toBe(original)
    expect(inspected[1]).not.toBe(original)
  })
})
