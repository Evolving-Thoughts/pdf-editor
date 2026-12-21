import { describe, expect, it } from 'vitest'
import { coverLines, glyphCover, markCover, markCoverage, pageGlyphs, snapAreas, snapMark, snapMarks, snapToText, textCoverage, type GlyphBox } from '../../src/core/textCover'
import { redactionMarks } from '../../src/core/textRedaction'
import { CUT_WARNING, cutAreasSentence, redactionCheck, redactionCheckLines } from '../../src/core/redactionImpact'
import { say } from '../../src/i18n'

const checkLines = (check: Parameters<typeof redactionCheckLines>[0]) => {
  const lines = redactionCheckLines(check)
  return { cut: lines.cut && say(lines.cut), checked: lines.checked.map(line => say(line)).join(' ') }
}
import type { Redaction } from '../../src/core/redactions'
import type { DocumentPage } from '../../src/core/pages'
import type { SearchFragment } from '../../src/core/search'

const size = { width: 600, height: 800 }
/** One line of evenly wide glyphs in displayed page points (top-left origin), like PDF.js delivers a text item. */
function line(text: string, left: number, top: number, glyphWidth = 10, height = 20): GlyphBox[] {
  return [...text].flatMap((char, i) => char === ' ' ? [] : [{ left: left + i * glyphWidth, top, right: left + (i + 1) * glyphWidth, bottom: top + height }])
}
/** The critique's case: an IBAN line, 20 points high, from y = 200 to 220. */
const iban = line('DE12 5001 0517 0648 4898 90', 100, 200)
const area = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom })

describe('which glyphs an area covers', () => {
  it('recognizes a line hit only in its lower half as cut, not as covered', () => {
    const lowerHalf = area(90, 210, 400, 230)
    const coverage = textCoverage(lowerHalf, iban)
    expect(coverage.cover).toBe('partial')
    expect(coverage.cut).toBe('line')
    expect(coverage.full).toBe(0)
    expect(coverage.partial).toBeGreaterThan(10)
  })

  it('counts a line covered from top to bottom as fully covered', () => {
    const coverage = textCoverage(area(95, 198, 400, 222), iban)
    expect(coverage.cover).toBe('full')
    expect(coverage.partial).toBe(0)
    expect(coverage.full).toBe(iban.length)
  })

  it('finds no text in an empty part of the page', () => {
    expect(textCoverage(area(100, 400, 300, 500), iban)).toEqual({ cover: 'none', full: 0, partial: 0, cut: null })
  })

  it('cuts one glyph when the area ends in the middle of it, even with the line fully covered in height', () => {
    // From the left of the line to x = 125: „D“ and „E“ whole, „1“ (120–130) cut.
    expect(textCoverage(area(95, 195, 125, 225), iban)).toEqual({ cover: 'partial', full: 2, partial: 1, cut: 'word' })
  })

  it('does not count an area that only shares an edge with a glyph, nor a hair of estimation noise', () => {
    const glyph = iban[0]
    expect(glyphCover(area(0, 200, 100, 220), glyph)).toBe('none')
    expect(glyphCover(area(0, 200, 100.1, 220), glyph)).toBe('none')
    expect(glyphCover(area(99.9, 199.9, 110.1, 220.1), glyph)).toBe('full')
  })
})

describe('snapping an area to the text it touches', () => {
  it('grows a half-hit line to the full glyph height and to whole glyphs at both ends', () => {
    // Starts inside „D“ (100–110) and ends inside the „5“ of 5001 (150–160), lower half only.
    const snapped = snapToText(area(104, 212, 155, 228), iban)
    expect(snapped).toEqual(area(100, 200, 160, 228))
    expect(textCoverage(snapped, iban).cover).toBe('full')
  })

  it('covers every line it touches in full height, also two lines hit at their edges', () => {
    const second = line('Kontoinhaber Max Muster', 100, 226)
    const glyphs = [...iban, ...second]
    // From the lower part of the IBAN into the upper part of the next line.
    const snapped = snapToText(area(100, 215, 200, 232), glyphs)
    expect(snapped.top).toBe(200)
    expect(snapped.bottom).toBe(246)
    expect(textCoverage(snapped, glyphs).partial).toBe(0)
  })

  it('leaves an area without text exactly as drawn', () => {
    const drawn = area(100, 400, 300, 500)
    expect(snapToText(drawn, iban)).toEqual(drawn)
  })

  it('works on pending marks, whose origin is at the bottom of the page', () => {
    // The lower half of the IBAN, 210–220 from the top, is y = 580–590 from the bottom.
    const mark: Redaction = { id: 'm', pageId: 'p', x: 100, y: 580, width: 300, height: 10, fill: 'black' }
    expect(markCover(mark, iban, size.height)).toBe('partial')
    const snapped = snapMark(mark, iban, size)
    expect(snapped).toMatchObject({ id: 'm', pageId: 'p', fill: 'black', x: 100, y: 580, height: 20 })
    expect(markCover(snapped, iban, size.height)).toBe('full')
  })

  it('stays on the page', () => {
    const atEdge = [{ left: 590, top: 0, right: 600, bottom: 20 }]
    const mark: Redaction = { id: 'm', pageId: 'p', x: 580, y: 785, width: 15, height: 10, fill: 'black' }
    const snapped = snapMark(mark, atEdge, size)
    expect(snapped.x + snapped.width).toBeLessThanOrEqual(600)
    expect(snapped.y + snapped.height).toBeLessThanOrEqual(800)
  })

  it('covers only the cut marks in full lines, as one new list, and leaves the others as they are', () => {
    const cut: Redaction = { id: 'cut', pageId: 'p', x: 100, y: 580, width: 300, height: 10, fill: 'black' }
    const free: Redaction = { id: 'free', pageId: 'p', x: 100, y: 100, width: 50, height: 50, fill: 'white' }
    const other: Redaction = { id: 'other', pageId: 'q', x: 100, y: 580, width: 300, height: 10, fill: 'black' }
    const next = coverLines([cut, free, other], new Map([['p', { glyphs: iban, size }]]))
    expect(next.map(mark => mark.id)).toEqual(['cut', 'free', 'other'])
    expect(markCover(next[0], iban, size.height)).toBe('full')
    expect(next[1]).toEqual(free)
    expect(next[2]).toEqual(other)
  })
})

describe('glyph boxes from the page text', () => {
  it('splits a text item into one box per drawn character, using the measured advances, and skips spaces', () => {
    const fragment: SearchFragment = { text: 'AB C', quad: [{ x: 100, y: 200 }, { x: 140, y: 200 }, { x: 140, y: 220 }, { x: 100, y: 220 }], advances: [0, .25, .5, .75, 1] }
    expect(pageGlyphs([fragment], size)).toEqual([{ ...area(100, 200, 110, 220), word: 0, char: 'A' }, { ...area(110, 200, 120, 220), word: 0, char: 'B' }, { ...area(130, 200, 140, 220), word: 1, char: 'C' }])
  })

  it('clips glyphs to the page, so an area on the page can cover them', () => {
    const fragment: SearchFragment = { text: 'X', quad: [{ x: 595, y: 10 }, { x: 605, y: 10 }, { x: 605, y: 30 }, { x: 595, y: 30 }] }
    expect(pageGlyphs([fragment], size)).toEqual([{ ...area(595, 10, 600, 30), word: 0, char: 'X' }])
  })
})

describe('search hits cover whole glyphs only', () => {
  it('grows a hit whose margin reaches into a neighbouring glyph so that the glyph is covered whole', () => {
    // „5001“ is found; its margin reaches into the space and the glyphs beside it.
    const hit = [{ x: 140, y: 200 }, { x: 180, y: 200 }, { x: 180, y: 220 }, { x: 140, y: 220 }]
    const tight = line('DE125001', 100, 200)
    const [mark] = redactionMarks([], [{ pageId: 'p', size, polygons: [hit], glyphs: tight }], 'black')
    expect(markCover(mark, tight, size.height)).toBe('full')
    expect(textCoverage({ left: mark.x, right: mark.x + mark.width, top: size.height - mark.y - mark.height, bottom: size.height - mark.y }, tight).partial).toBe(0)
  })
})

describe('the export check after redacting', () => {
  const sheet = (id: string, extra: Partial<DocumentPage> = {}): DocumentPage =>
    ({ id, name: id, sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 600, height: 800 }, unit: 1, rotation: 0, ...extra })

  it('is absent without redacted pages', () => {
    expect(redactionCheck([sheet('a')])).toBeNull()
  })

  it('names the pages whose areas cut text when they were applied, and those it cannot tell', () => {
    expect(redactionCheck([sheet('a', { redacted: true, cut: 0 }), sheet('b'), sheet('c', { redacted: true, cut: 2 }), sheet('d', { redacted: true })]))
      .toEqual({ pages: 3, cut: [{ pageIndex: 2, areas: 2 }], unknown: [3] })
  })

  it('says what was checked and what not, and never that there are no problems', () => {
    const none = checkLines({ pages: 1, cut: [], unknown: [] })
    expect(none.cut).toBeNull()
    expect(none.checked).toBe('Geprüft: Kein Schwärzungsbereich schneidet ein erkanntes Wort an. Nicht prüfen lässt sich Text in Bildern und eingescannten Seiten. Sieh dir die geschwärzten Seiten im Export an.')
    expect(checkLines({ pages: 1, cut: [{ pageIndex: 0, areas: 1 }], unknown: [] }).cut).toBe('1 Bereich auf Seite 1 schneidet ein Wort an.')
    expect(checkLines({ pages: 1, cut: [{ pageIndex: 1, areas: 2 }], unknown: [] }).cut).toBe('2 Bereiche auf Seite 2 schneiden ein Wort an.')
    const many = checkLines({ pages: 3, cut: [{ pageIndex: 0, areas: 1 }, { pageIndex: 2, areas: 1 }], unknown: [4] })
    expect(many.cut).toBe('2 Bereiche auf Seite 1 und 3 schneiden ein Wort an.')
    expect(many.checked).toBe('Für Seite 5 ist nicht bekannt, ob ein Bereich ein Wort anschneidet. Nicht prüfen lässt sich Text in Bildern und eingescannten Seiten. Sieh dir die geschwärzten Seiten im Export an.')
    expect(checkLines({ pages: 2, cut: [], unknown: [0, 1] }).checked).toMatch(/^Für Seite 1 und 2 ist nicht bekannt/)
    for (const lines of [none, many]) expect(JSON.stringify(lines)).not.toMatch(/keine Probleme/)
    // Pages measured as cut also count areas that only ended inside a word: never „nichts angeschnitten“ then.
    expect(checkLines({ pages: 1, cut: [{ pageIndex: 0, areas: 1 }], unknown: [] }).checked).not.toMatch(/Kein Schwärzungsbereich/)
  })

  it('uses one wording for a cut word everywhere: at the area, in the dialog, in the bar and in the export (T26.13)', () => {
    expect(say(CUT_WARNING)).toBe('Schneidet ein Wort an')
    expect(say(cutAreasSentence(1))).toBe('1 Bereich schneidet ein Wort an.')
    expect(say(cutAreasSentence(3))).toBe('3 Bereiche schneiden ein Wort an.')
    const export1 = checkLines({ pages: 1, cut: [{ pageIndex: 0, areas: 1 }], unknown: [] }).cut!
    expect(export1.toLowerCase()).toContain(say(CUT_WARNING).toLowerCase().replace('schneidet', ''))
    for (const text of [export1, say(cutAreasSentence(2))]) expect(text).not.toMatch(/mitten|Text an|angeschnitten/)
  })
})

/** One PDF.js text item of evenly wide characters (10 pt each, 20 pt high), top-left origin. */
const item = (text: string, left: number, top: number, extra: Partial<SearchFragment> = {}): SearchFragment =>
  ({ text, quad: [{ x: left, y: top }, { x: left + text.length * 10, y: top }, { x: left + text.length * 10, y: top + 20 }, { x: left, y: top + 20 }], ...extra })
/** The glyphs of `text` within one item, from character `from` to `to` (exclusive), spaces skipped. */
const chars = (glyphs: GlyphBox[], line: string, from: number, to: number) => {
  const drawn = [...line].map((char, i) => ({ char, i })).filter(({ char }) => char !== ' ')
  return drawn.flatMap(({ i }, n) => i >= from && i < to ? [glyphs[n]] : [])
}
const wordOf = (glyphs: GlyphBox[]) => new Set(glyphs.map(glyph => glyph.word))

describe('words and number groups in the page text', () => {
  it('gives every glyph of a word the same word, and another word another one', () => {
    const text = 'Die Miete beträgt'
    const glyphs = pageGlyphs([item(text, 100, 200)], size)
    expect(wordOf(chars(glyphs, text, 0, 3)).size).toBe(1)
    expect(wordOf(chars(glyphs, text, 4, 9)).size).toBe(1)
    expect(chars(glyphs, text, 0, 1)[0].word).not.toBe(chars(glyphs, text, 4, 5)[0].word)
  })

  it('reads an IBAN as one number group: digit groups divided by single spaces belong together, the words around them not', () => {
    const text = 'IBAN DE89 3704 0044 0532 0130 00, Sparkasse'
    const glyphs = pageGlyphs([item(text, 40, 200)], size)
    const group = wordOf(chars(glyphs, text, 5, 33))
    expect(group.size).toBe(1)
    expect(group.has(chars(glyphs, text, 0, 1)[0].word)).toBe(false)
    expect(group.has(chars(glyphs, text, 34, 35)[0].word)).toBe(false)
  })

  it('joins items that touch into one word, and keeps items with a visible gap apart', () => {
    // „Ver“ and „mietet“ are two items without space between them, „Wohnung“ starts a word‘s width further.
    const glyphs = pageGlyphs([item('Ver', 100, 200), item('mietet', 130, 200), item('Wohnung', 220, 200)], size)
    expect(wordOf(glyphs.slice(0, 9)).size).toBe(1)
    expect(glyphs[9].word).not.toBe(glyphs[0].word)
  })

  it('does not join number groups across a wide gap (a table) or across lines', () => {
    const table = pageGlyphs([item('2023', 100, 200), item('4711', 200, 200)], size)
    expect(table[0].word).not.toBe(table[4].word)
    const lines = pageGlyphs([item('0711 1234', 100, 200, { breakAfter: true }), item('5678', 100, 224)], size)
    expect(lines[0].word).toBe(lines[4].word)
    expect(lines[8].word).not.toBe(lines[0].word)
  })
})

describe('an area that ends in the middle of a word (the critique’s IBAN)', () => {
  const text = 'Die Zahlung erfolgt auf das Konto: IBAN DE89 3704 0044 0532 0130 00, Sparkasse Freiburg.'
  const glyphs = pageGlyphs([item(text, 0, 200)], { width: 1000, height: 800 })
  const at = (index: number) => index * 10
  const start = text.indexOf('0532'), end = text.indexOf(', Sparkasse')

  it('is cut although every glyph it touches is covered whole: the rest „2 0130 00,“ would stay readable', () => {
    // The frame covers the line in full height and ends exactly between „053“ and „2“.
    const frame = area(at(text.indexOf('IBAN')) - 2, 198, at(start + 3), 222)
    const coverage = textCoverage(frame, glyphs)
    expect(coverage.partial).toBe(0)
    expect(coverage.cover).toBe('partial')
    expect(coverage.cut).toBe('word')
  })

  it('snaps to the end of the number group, so nothing of the IBAN is left', () => {
    const frame = area(at(text.indexOf('IBAN')) - 2, 205, at(start + 3) + 4, 215)
    const snapped = snapToText(frame, glyphs)
    expect(snapped.right).toBe(at(end + 1))
    expect(snapped.top).toBe(200)
    expect(snapped.bottom).toBe(220)
    const coverage = textCoverage(snapped, glyphs)
    expect(coverage.cover).toBe('full')
    expect(coverage.cut).toBeNull()
  })

  it('grows a frame inside one word over the whole word, and only that word', () => {
    const word = text.indexOf('Zahlung')
    const snapped = snapToText(area(at(word + 2), 200, at(word + 4), 220), glyphs)
    expect(snapped).toEqual(area(at(word), 200, at(word + 7), 220))
  })

  it('says `line` when it cuts glyphs in height, also if it ends inside a word', () => {
    expect(textCoverage(area(-2, 210, at(start + 3), 230), glyphs).cut).toBe('line')
  })

  it('marks: „Wort ganz abdecken“ grows a mark that ends inside a word over the whole word', () => {
    const page = { width: 1000, height: 800 }
    const mark: Redaction = { id: 'm', pageId: 'p', x: at(text.indexOf('IBAN')) - 2, y: 800 - 222, width: at(start + 3) - at(text.indexOf('IBAN')) + 2, height: 24, fill: 'black' }
    expect(markCover(mark, glyphs, 800)).toBe('partial')
    const [covered] = coverLines([mark], new Map([['p', { glyphs, size: page }]]))
    expect(covered.x + covered.width).toBe(at(end + 1))
    expect(markCover(covered, glyphs, 800)).toBe('full')
  })
})

describe('text from search never redacts part of a word', () => {
  it('grows a hit inside a longer word over the whole word', () => {
    const text = 'Vermietet wird die Wohnung'
    const glyphs = pageGlyphs([item(text, 100, 200)], size)
    // „miet“ in „Vermietet“: characters 3–7.
    const [mark] = redactionMarks([], [{ pageId: 'p', size, polygons: [[{ x: 130, y: 200 }, { x: 170, y: 200 }, { x: 170, y: 220 }, { x: 130, y: 220 }]], glyphs }], 'black')
    expect(mark.x).toBeLessThanOrEqual(100)
    expect(mark.x + mark.width).toBeGreaterThanOrEqual(190)
    expect(mark.x + mark.width).toBeLessThan(200)
    expect(markCover(mark, glyphs, size.height)).toBe('full')
  })
})

describe('the start of a frame (T26.13)', () => {
  // The critique’s line: the frame starts in the colon of „Vermieterin:“ and ends inside the IBAN.
  const text = 'Konto der Vermieterin: IBAN DE89 3704 0044 0532 0130 00, Sparkasse'
  const glyphs = pageGlyphs([item(text, 0, 200)], { width: 1000, height: 800 })
  const at = (index: number) => index * 10
  const iban = text.indexOf('IBAN'), word = text.indexOf('Vermieterin:'), groupEnd = text.indexOf(', Sparkasse') + 1

  it('does not take the word before the frame along when the frame touches less than half of it', () => {
    const snapped = snapToText(area(at(iban) - 13, 198, at(text.indexOf('0044')) + 5, 222), glyphs)
    expect(snapped.left).toBeGreaterThanOrEqual(at(iban) - 10)
    expect(snapped.left).toBeLessThanOrEqual(at(iban))
    expect(snapped.right).toBe(at(groupEnd))
    expect(textCoverage(snapped, glyphs).cut).toBeNull()
  })

  it('takes the word along when the frame touches half of it or more', () => {
    const snapped = snapToText(area(at(word + 6), 198, at(iban + 4), 222), glyphs)
    expect(snapped.left).toBe(at(word))
  })

  it('still covers a word the frame touches only a little when nothing else lies in the frame', () => {
    const snapped = snapToText(area(at(word + 10), 198, at(word + 12) - 1, 222), glyphs)
    expect(snapped.left).toBe(at(word))
    expect(snapped.right).toBe(at(word + 12))
  })

  it('keeps growing at the end of the frame: a number group cut there is covered whole', () => {
    expect(snapToText(area(at(iban), 198, at(iban + 7), 222), glyphs).right).toBe(at(groupEnd))
  })

  it('also moves the start on a frame over several lines', () => {
    const lines = pageGlyphs([item('Vermieterin: Lena Weber', 0, 200, { breakAfter: true }), item('Mieter: Tom Lang', 0, 224)], size)
    const snapped = snapToText(area(115, 198, 230, 246), lines)
    expect(snapped.left).toBeGreaterThanOrEqual(120)
    expect(snapped.left).toBeLessThanOrEqual(130)
    expect(textCoverage(snapped, lines).cut).toBeNull()
  })
})

describe('a number group ends at its last group, not at the next number on the line', () => {
  it('stops after a group that ends in punctuation', () => {
    const text = 'IBAN DE89 3704 0044 0532 0130 00, 79098 Freiburg'
    const glyphs = pageGlyphs([item(text, 0, 200)], { width: 1000, height: 800 })
    const group = wordOf(chars(glyphs, text, 5, 33))
    expect(group.size).toBe(1)
    expect(group.has(chars(glyphs, text, 34, 35)[0].word)).toBe(false)
    expect(snapToText(area(60, 198, 75, 222), glyphs).right).toBe(330)
  })
})

describe('a word divided at the end of a line („Miet-/vertrag“) counts as one word', () => {
  const first = 'Der Miet-', second = 'vertrag gilt ab Mai.'
  const page = { width: 600, height: 800 }
  const glyphs = pageGlyphs([item(first, 100, 200, { breakAfter: true }), item(second, 100, 224)], page)
  const miet = area(140, 198, 190, 222), vertrag = area(98, 222, 172, 246)

  it('cuts the word when only one half is covered', () => {
    expect(textCoverage(miet, glyphs)).toMatchObject({ cover: 'partial', cut: 'word' })
    expect(textCoverage(vertrag, glyphs)).toMatchObject({ cover: 'partial', cut: 'word' })
  })

  it('does not cut it when the other half lies under another area of the page', () => {
    expect(textCoverage(miet, glyphs, [vertrag]).cut).toBeNull()
    expect(textCoverage(vertrag, glyphs, [miet]).cut).toBeNull()
  })

  it('snapping covers the other half with its own area, not the lines in between', () => {
    const [main, ...rest] = snapAreas(miet, glyphs)
    expect(main).toEqual(snapToText(miet, glyphs))
    expect(rest).toHaveLength(1)
    expect(rest[0].left).toBeLessThanOrEqual(100)
    expect(rest[0].right).toBeGreaterThanOrEqual(170)
    expect(rest[0].right).toBeLessThan(180)
    expect(rest[0].top).toBeGreaterThanOrEqual(220)
    expect(textCoverage(main, glyphs, rest).cut).toBeNull()
    expect(textCoverage(rest[0], glyphs, [main]).cut).toBeNull()
  })

  it('needs no second area when the frame covers both halves', () => {
    expect(snapAreas(area(98, 198, 192, 246), glyphs)).toHaveLength(1)
  })

  it('marks: snapping and „Wort ganz abdecken“ add the other half as a new mark', () => {
    const mark: Redaction = { id: 'm', pageId: 'p', x: 140, y: 800 - 222, width: 50, height: 24, fill: 'black' }
    const marks = snapMarks(mark, glyphs, page)
    expect(marks).toHaveLength(2)
    expect(marks[0].id).toBe('m')
    expect(marks[1]).toMatchObject({ pageId: 'p', fill: 'black' })
    expect(marks[1].id).not.toBe('m')
    const covered = coverLines([mark], new Map([['p', { glyphs, size: page }]]))
    expect(covered).toHaveLength(2)
    expect(markCoverage(covered[0], glyphs, 800, covered).cut).toBeNull()
  })

  it('leaves a hyphen inside a line, before a capital or before a space alone', () => {
    const kept = pageGlyphs([item('Miet- und Max-', 100, 200, { breakAfter: true }), item('Planck', 100, 224)], page)
    expect(textCoverage(area(98, 198, 152, 222), kept).cut).toBeNull()
    expect(textCoverage(area(198, 198, 242, 222), kept).cut).toBeNull()
  })
})

describe('search hits in a word divided at the end of a line', () => {
  it('cover both halves, each with its own area', () => {
    const page = { width: 600, height: 800 }
    const glyphs = pageGlyphs([item('Der Miet-', 100, 200, { breakAfter: true }), item('vertrag gilt', 100, 224)], page)
    // „Miet“ only, as „Alle Treffer schwärzen“ finds it without „Nur ganze Wörter“.
    const marks = redactionMarks([], [{ pageId: 'p', size: page, polygons: [[{ x: 140, y: 200 }, { x: 180, y: 200 }, { x: 180, y: 220 }, { x: 140, y: 220 }]], glyphs }], 'black')
    expect(marks).toHaveLength(2)
    for (const mark of marks) expect(markCoverage(mark, glyphs, 800, marks).cut).toBeNull()
  })
})
