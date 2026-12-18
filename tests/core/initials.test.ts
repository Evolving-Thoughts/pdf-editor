// T39.12: Anfangsbuchstaben stehen lassen. The areas leave the first letter (per part of a hyphenated name), the cut warning
// stays away for them and stays for a frame drawn into a word, and the exported file keeps only the initials.
import { describe, expect, test } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { verifyRedaction } from '../../src/core/redaction/verify'
import type { EditorState } from '../../src/core/model'
import { applyRedactionResult, validateRedactions, type Redaction } from '../../src/core/redactions'
import { initialsLeaks, widenLeaks } from '../../src/core/initialsCheck'
import { searchDocument } from '../../src/core/search'
import { markCoverage, pageGlyphs, type GlyphBox } from '../../src/core/textCover'
import { redactionMarks } from '../../src/core/textRedaction'
import { CLEARANCE, keptGlyphs, wordUnits } from '../../src/core/initials'
import { nodeEnv, openView } from './redactionEnv'
import { composeRedaction } from '../../src/core/pdf/redactionPipeline'

/** What must not be left anywhere in the file: the text, and its bytes as the standard font draws them (WinAnsi). */
const canaries = (...texts: string[]) => ({ texts, codes: texts.map(text => Uint8Array.from([...text].map(char => char.charCodeAt(0)))) })

async function namePdf(lines: string[], standard: StandardFonts = StandardFonts.Helvetica) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(standard), page = doc.addPage([595, 842])
  lines.forEach((line, index) => page.drawText(line, { x: 72, y: 700 - index * 30, size: 14, font }))
  return doc.save()
}

async function textOf(bytes: Uint8Array) {
  const view = await openView(bytes)
  try {
    const fragments = await view.text(0), size = await view.size(0)
    return { fragments, size, glyphs: pageGlyphs(fragments, size), plain: fragments.map(f => f.text).join(' ').replace(/\s+/g, ' ') }
  } finally { await view.destroy() }
}

async function marksFor(bytes: Uint8Array, query: string, keep: 'whole' | 'initials', pageId = 'p') {
  const { fragments, size, glyphs } = await textOf(bytes)
  const hits = searchDocument([{ pageIndex: 0, fragments }], query)
  return { marks: redactionMarks([], hits.map(hit => ({ pageId, size, polygons: hit.polygons, glyphs, keep })), 'black'), glyphs, size }
}

const kept = (word: string) => {
  const glyphs: GlyphBox[] = [...word].map((char, index) => ({ left: index * 6, right: index * 6 + 6, top: 0, bottom: 10, word: 0, char }))
  return keptGlyphs(wordUnits(glyphs)[0])!.map((stays, index) => stays ? word[index] : '·').join('')
}

describe('which letters stay', () => {
  test('the first letter, per part of a hyphenated name, with what stands before it', () => {
    expect(kept('Mustermann')).toBe('M·········')
    expect(kept('Müller-Lüdenscheidt')).toBe('M·····-L···········')
    expect(kept('(Mustermann),')).toBe('(M···········')
    expect(kept('Anna-')).toBe('A····')
  })
})

describe('Gemini review 8: ligatures and repeated letters', () => {
  const glyphsOf = (word: string, top = 0) => [...word].map((char, index) => ({ left: index * 6, right: index * 6 + 6, top, bottom: top + 10, word: 0, char }))
  test('a ligature as the first letter („ﬁ“, „ﬂ“, „ﬃ“) would leave more than one letter: the word is covered whole', () => {
    for (const word of ['ﬁscher', 'ﬂorian', 'ﬃx', '(ﬁscher)']) expect(keptGlyphs(wordUnits(glyphsOf(word))[0]), word).toBeNull()
    // A ligature later in the word goes with the rest; only the letter that stays matters.
    expect(kept('Huﬀmann')).toBe('H······')
  })
  test('the check knows where the initial stood: the same letter left standing further on is a leak („ANNA“, „OTTO“)', () => {
    for (const word of ['ANNA', 'OTTO']) {
      const before = glyphsOf(word), area = { left: 6.2, right: 24, top: 0, bottom: 10 }
      // The initial went, a later copy of the same letter stayed: the multiset would say „only the initial is shown“.
      expect(initialsLeaks(before, [before[3]], [area]), word).toHaveLength(1)
      // Only the initial stands: no leak.
      expect(initialsLeaks(before, [before[0]], [area]), word).toEqual([])
    }
  })
})

test('a word made whole takes the fill of its own area: black and white words on one page do not overlap (Gemini review 9)', () => {
  const word = (text: string, top: number) => [...text].map((char, index) => ({ left: 100 + index * 6, right: 106 + index * 6, top, bottom: top + 12, word: top, char }))
  const anna = word('Anna', 100), otto = word('Otto', 200), size = { width: 595, height: 842 }
  const mark = (id: string, top: number, fill: 'black' | 'white'): Redaction => ({ id, pageId: 'p', x: 106.2, y: 842 - top - 13, width: 20, height: 14, fill, origin: 'text', keep: 'initials' })
  const widened = widenLeaks([mark('a', 100, 'black'), mark('o', 200, 'white')], [{ pageId: 'p', size, units: [anna, otto] }])
  // The whole-word areas lie over their word; each has the fill of the area the word had.
  const over = (top: number) => widened.slice(2).filter(area => 842 - area.y - area.height < top + 6 && 842 - area.y > top + 6).map(area => area.fill)
  expect(over(100)).toEqual(['black'])
  expect(over(200)).toEqual(['white'])
})

test('one word under a black and a white initials area is refused with its own reason, not the overlap message (Codex r4 5)', async () => {
  const { MessageError, msg, say } = await import('../../src/i18n')
  const word = [...'Annabell'].map((char, index) => ({ left: 100 + index * 6, right: 106 + index * 6, top: 100, bottom: 112, word: 0, char }))
  const size = { width: 595, height: 842 }
  const mark = (id: string, left: number, fill: 'black' | 'white'): Redaction => ({ id, pageId: 'p', x: left, y: 842 - 113, width: 18, height: 14, fill, origin: 'text', keep: 'initials' })
  const widen = () => widenLeaks([mark('b', 105, 'black'), mark('w', 124, 'white')], [{ pageId: 'p', size, units: [word] }])
  expect(widen).toThrow(MessageError)
  expect(widen).toThrow(say(msg('export.initialsMixedFill')))
})

test('a real embedded ligature, read through pdf.js as the app reads it: „ﬁscher“ is covered whole (Codex r4 3)', async () => {
  const { readFileSync } = await import('node:fs')
  const fontkit = (await import('@pdf-lib/fontkit')).default
  const doc = await PDFDocument.create(); doc.registerFontkit(fontkit)
  const font = await doc.embedFont(readFileSync('node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'), { subset: true })
  doc.addPage([595, 842]).drawText('Herr \uFB01scher kommt.', { x: 72, y: 700, size: 14, font })
  const bytes = await doc.save()
  const { marks, glyphs } = await marksFor(bytes, 'fischer', 'initials')
  // Search still finds the word as plain letters.
  expect(marks).toHaveLength(1)
  expect(glyphs.some(glyph => glyph.char === 'f' && glyph.ligature)).toBe(true)
  expect(marks[0].keep).toBeUndefined()
})

describe('initials areas', () => {
  test('„Mustermann“: the area begins exactly at the boundary after „M“, covers the rest, and is no cut', async () => {
    const bytes = await namePdf(['Herr Mustermann kommt.'])
    const { marks, glyphs, size } = await marksFor(bytes, 'Mustermann', 'initials')
    expect(marks).toHaveLength(1)
    expect(marks[0].keep).toBe('initials')
    const unit = wordUnits(glyphs).find(u => u.map(g => g.char).join('') === 'Mustermann')!
    expect(marks[0].x).toBeCloseTo((unit[0].right + unit[1].left) / 2 + CLEARANCE, 6)
    expect(marks[0].x + marks[0].width).toBeGreaterThan(unit[unit.length - 1].right)
    expect(markCoverage(marks[0], glyphs, size.height)).toMatchObject({ cover: 'full', cut: null })
  })

  test('„Müller-Lüdenscheidt“: one area per part, each keeps its first letter, together no cut', async () => {
    const bytes = await namePdf(['Frau Müller-Lüdenscheidt kommt.'])
    const { marks, glyphs, size } = await marksFor(bytes, 'Müller-Lüdenscheidt', 'initials')
    expect(marks).toHaveLength(2)
    for (const mark of marks) expect(markCoverage(mark, glyphs, size.height, marks)).toMatchObject({ cut: null })
    // Alone, the first part leaves the second uncovered: that is a cut.
    expect(markCoverage(marks[0], glyphs, size.height, [])).toMatchObject({ cut: 'word' })
  })

  test('the whole word is the default and stays as before', async () => {
    const bytes = await namePdf(['Herr Mustermann kommt.'])
    const { marks, glyphs, size } = await marksFor(bytes, 'Mustermann', 'whole')
    expect(marks).toHaveLength(1)
    expect(marks[0].keep).toBeUndefined()
    expect(markCoverage(marks[0], glyphs, size.height)).toMatchObject({ cover: 'full', cut: null })
  })

  test('a frame drawn into the middle of a word still warns, the same frame from a name does too once it is moved', async () => {
    const bytes = await namePdf(['Herr Mustermann kommt.'])
    const { marks, glyphs, size } = await marksFor(bytes, 'Mustermann', 'initials')
    const drawn: Redaction = { ...marks[0], id: 'drawn', origin: 'drawn', keep: undefined }
    expect(markCoverage(drawn, glyphs, size.height)).toMatchObject({ cover: 'partial', cut: 'word' })
    const moved: Redaction = { ...marks[0], x: marks[0].x - 3 }
    expect(markCoverage(moved, glyphs, size.height).cut).not.toBeNull()
    const short: Redaction = { ...marks[0], width: marks[0].width / 2 }
    expect(markCoverage(short, glyphs, size.height).cut).toBe('word')
  })
})

describe('exported file (precise redaction and cross-check)', () => {
  async function exported(lines: string[], query: string, standard?: StandardFonts) {
    const bytes = await namePdf(lines, standard), pages = await inspectPages(bytes, 'fixture')
    const { marks } = await marksFor(bytes, query, 'initials', pages[0].id)
    const state: EditorState = { pages, pageSources: [], overlays: [], redactions: marks }
    const prepared = await prepareRedaction(bytes, state, nodeEnv())
    const output = new Uint8Array(prepared.source.bytes)
    const areas = marks.map(mark => ({ pageIndex: 0, x: mark.x, y: mark.y, width: mark.width, height: mark.height, fill: mark.fill }))
    return { prepared, output, areas, text: (await textOf(output)).plain }
  }

  test('„Mustermann“ keeps only „M“: nothing else of the name is in the file, the cross-check finds nothing under the area', async () => {
    const { prepared, output, areas, text } = await exported(['Herr Mustermann kommt.'], 'Mustermann')
    expect(prepared.plans[0].kind).toBe('precise')
    expect(text).toContain('Herr M')
    expect(text).toContain('kommt.')
    expect(text).not.toMatch(/ustermann|uster|mann/)
    expect((await verifyRedaction(output, areas, canaries('ustermann'))).findings).toEqual([])
  })

  test('one glyph that ToUnicode maps to two letters („X“ read as „fi“): the check after applying leaves nothing but the initial (Codex r5 5)', async () => {
    const { PDFDict, PDFName } = await import('pdf-lib')
    const doc = await PDFDocument.load(await namePdf(['Herr Xscher kommt.']))
    const pairs = Array.from({ length: 0x7f - 0x20 }, (_, n) => 0x20 + n).map(code => `<${code.toString(16).toUpperCase()}> <${code === 0x58 ? '00660069' : code.toString(16).padStart(4, '0').toUpperCase()}>`)
    const cmap = ['/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Test def /CMapType 2 def',
      '1 begincodespacerange <00> <FF> endcodespacerange', `${pairs.length} beginbfchar`, ...pairs, 'endbfchar endcmap CMapName currentdict /CMap defineresource pop end end'].join('\n')
    for (const [, object] of doc.context.enumerateIndirectObjects())
      if (object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('Font')) object.set(PDFName.of('ToUnicode'), doc.context.register(doc.context.stream(cmap)))
    const bytes = await doc.save(), pages = await inspectPages(bytes, 'fixture')
    expect((await textOf(bytes)).plain).toContain('Herr fischer kommt.')
    const { marks } = await marksFor(bytes, 'fischer', 'initials', pages[0].id)
    expect(marks).toHaveLength(1)
    const prepared = await prepareRedaction(bytes, { pages, pageSources: [], overlays: [], redactions: marks }, nodeEnv())
    const output = new Uint8Array(prepared.source.bytes), text = (await textOf(output)).plain
    const areas = prepared.marks.map(mark => ({ pageIndex: 0, x: mark.x, y: mark.y, width: mark.width, height: mark.height, fill: mark.fill }))
    expect(text).toContain('Herr')
    expect(text).toContain('kommt.')
    // The glyph drew „f“ and „i“ together: it cannot stay for the initial alone, so the whole word goes.
    expect(text).not.toMatch(/fi|ischer|scher/)
    expect((await verifyRedaction(output, areas, canaries('ischer', 'scher'))).findings).toEqual([])
  })

  test('„Müller-Lüdenscheidt“ keeps „M-L“', async () => {
    const { output, areas, text } = await exported(['Frau Müller-Lüdenscheidt kommt.'], 'Müller-Lüdenscheidt')
    expect(text).toMatch(/Frau M\s*-\s*L/)
    expect(text).not.toMatch(/üller|üdenscheidt/)
    expect((await verifyRedaction(output, areas, canaries('üller', 'üdenscheidt'))).findings).toEqual([])
  })

  // Review A: the boundary after the initial must come from the glyphs as the file draws them, not from the measuring font.
  // Courier draws every letter equally wide; measured in a proportional font, „W“ reaches far into „i“.
  for (const [label, standard, word, rest] of [
    ['a monospace font (Courier)', StandardFonts.Courier, 'Willi', /Willi|illi|ill|Wi\b/],
    ['a monospace font (Courier), a narrow initial', StandardFonts.Courier, 'Imkerei', /mkerei|Im\b/],
    ['a proportional font (Times)', StandardFonts.TimesRoman, 'Willi', /Willi|illi|ill|Wi\b/],
  ] as const) {
    test(`${label}: of „${word}“ only the initial is left to read`, async () => {
      const { output, areas, text } = await exported([`Herr ${word} kommt.`], word, standard)
      expect(text).toMatch(new RegExp(`Herr ${word[0]}\\s+kommt`))
      expect(text).not.toMatch(rest)
      expect((await verifyRedaction(output, areas, canaries(word.slice(1)))).findings).toEqual([])
    })
  }

  test('a page that falls back to its image keeps no estimated boundary: the whole word is black in the image (Review Codex 4)', async () => {
    const bytes = await namePdf(['Herr Willi kommt.']), pages = await inspectPages(bytes, 'fixture')
    const { marks, glyphs } = await marksFor(bytes, 'Willi', 'initials', pages[0].id)
    const unit = wordUnits(glyphs).find(u => u.map(g => g.char).join('') === 'Willi')!
    // As if the boundary had been estimated one glyph too late, on a page that can only be redacted as an image.
    const late = marks.map(mark => ({ ...mark, x: (unit[1].right + unit[2].left) / 2 + CLEARANCE, width: mark.x + mark.width - ((unit[1].right + unit[2].left) / 2 + CLEARANCE) }))
    const painted: Redaction[][] = []
    const env = nodeEnv(100, {
      compose: async snapshot => {
        const composed = await composeRedaction(snapshot)
        return { ...composed, plans: composed.plans.map(plan => ({ kind: 'raster' as const, pageId: plan.pageId, reason: 'inline-image' as const })) }
      },
      open: async bytes => {
        const view = await openView(bytes)
        return { ...view, rasterize: (index, given) => { painted.push(given); return view.rasterize(index, given) } }
      },
    })
    const prepared = await prepareRedaction(bytes, { pages, pageSources: [], overlays: [], redactions: late }, env)
    expect(prepared.plans[0].kind).toBe('raster')
    const height = (await textOf(bytes)).size.height
    const covers = (glyph: GlyphBox) => painted.at(-1)!.some(mark => mark.x <= glyph.left && mark.x + mark.width >= glyph.right && height - mark.y - mark.height <= glyph.top && height - mark.y >= glyph.bottom)
    expect(unit.every(covers)).toBe(true)
  })

  /** The page forced onto its image; `painted` collects the areas each picture is painted with. */
  function rasterEnv(painted: Redaction[][]) {
    return nodeEnv(100, {
      compose: async snapshot => {
        const composed = await composeRedaction(snapshot)
        return { ...composed, plans: composed.plans.map(plan => ({ kind: 'raster' as const, pageId: plan.pageId, reason: 'inline-image' as const })) }
      },
      open: async bytes => {
        const view = await openView(bytes)
        return { ...view, rasterize: (index, given) => { painted.push(given); return view.rasterize(index, given) } }
      },
    })
  }
  const inside = (inner: { x: number; y: number; width: number; height: number }, areas: readonly Redaction[]) =>
    areas.some(area => area.x <= inner.x + 1e-6 && area.y <= inner.y + 1e-6 && area.x + area.width >= inner.x + inner.width - 1e-6 && area.y + area.height >= inner.y + inner.height - 1e-6)

  test('making a word whole never gives up area the person drew larger by hand (Review Codex r2 1)', async () => {
    const bytes = await namePdf(['Herr Willi kommt.']), pages = await inspectPages(bytes, 'fixture')
    const { marks } = await marksFor(bytes, 'Willi', 'initials', pages[0].id)
    // Pulled far down and to the right over a note under the name.
    const enlarged = marks.map(mark => ({ ...mark, y: mark.y - 60, width: mark.width + 120, height: mark.height + 60 }))
    const painted: Redaction[][] = []
    const prepared = await prepareRedaction(bytes, { pages, pageSources: [], overlays: [], redactions: enlarged }, rasterEnv(painted))
    for (const mark of enlarged) {
      expect(inside(mark, painted.at(-1)!)).toBe(true)
      expect(inside(mark, prepared.marks)).toBe(true)
    }
    expect(prepared.marks.some(mark => mark.keep)).toBe(false)
  })

  test('the final areas come back and decide which fields and comments go (Review Codex r2 2)', async () => {
    const bytes = await namePdf(['Herr Willi kommt.']), pages = await inspectPages(bytes, 'fixture')
    const { marks, glyphs, size } = await marksFor(bytes, 'Willi', 'initials', pages[0].id)
    const initial = wordUnits(glyphs).find(u => u.map(g => g.char).join('') === 'Willi')![0]
    // A field over the „W“ alone: the initials area leaves it, the whole word does not.
    const field = { id: 'f', kind: 'field', field: 'text', name: 'Name', value: 'Willi Geheim', pageId: pages[0].id,
      x: initial.left, y: size.height - initial.bottom, width: initial.right - initial.left - 1, height: initial.bottom - initial.top } as never
    const state: EditorState = { pages, pageSources: [], overlays: [field], redactions: marks }
    const prepared = await prepareRedaction(bytes, state, rasterEnv([]))
    applyRedactionResult(state, prepared).apply(state)
    expect(state.overlays.map(overlay => overlay.id)).not.toContain('f')
  })

  test('a whole-word area at the page edge stays on the page (Review Codex r2 5)', () => {
    const word: GlyphBox[] = [...'Willi'].map((char, index) => ({ left: 0.2 + index * 6, right: 6.2 + index * 6, top: 100, bottom: 112, word: 0, char }))
    const mark: Redaction = { id: 'm', pageId: 'p', x: 7, y: 842 - 113, width: 24, height: 14, fill: 'black', origin: 'text', keep: 'initials' }
    const widened = widenLeaks([mark], [{ pageId: 'p', size: { width: 595, height: 842 }, units: [word] }])
    expect(() => validateRedactions(widened, [{ id: 'p', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 } as never])).not.toThrow()
    expect(inside(mark, widened)).toBe(true)
  })

  test('when the area still leaves a letter after the initial readable, the whole word is redacted instead (Review A)', async () => {
    const bytes = await namePdf(['Herr Willi kommt.']), pages = await inspectPages(bytes, 'fixture')
    const { marks, glyphs } = await marksFor(bytes, 'Willi', 'initials', pages[0].id)
    // As if the measuring font had put the boundary after „i“: the area starts one glyph too late.
    const unit = wordUnits(glyphs).find(u => u.map(g => g.char).join('') === 'Willi')!
    const late = marks.map(mark => ({ ...mark, x: (unit[1].right + unit[2].left) / 2 + CLEARANCE, width: mark.x + mark.width - ((unit[1].right + unit[2].left) / 2 + CLEARANCE) }))
    const prepared = await prepareRedaction(bytes, { pages, pageSources: [], overlays: [], redactions: late }, nodeEnv())
    const output = new Uint8Array(prepared.source.bytes)
    const text = (await textOf(output)).plain
    expect(text).toMatch(/Herr\s+kommt/)
    expect(text).not.toMatch(/Wi|illi|lli/)
  })
})

test('a ligature in text reaching over the page edge stays known when the text is cut into glyphs (Gemini r3 2)', () => {
  const fragment = { text: 'fischer', ligatures: [[0, 2]] as [number, number][], quad: [{ x: -3, y: 100 }, { x: 46, y: 100 }, { x: 46, y: 112 }, { x: -3, y: 112 }] }
  const glyphs = pageGlyphs([fragment], { width: 595, height: 842 })
  expect(glyphs.filter(glyph => glyph.ligature).map(glyph => glyph.char)).toEqual(['f', 'i'])
})
