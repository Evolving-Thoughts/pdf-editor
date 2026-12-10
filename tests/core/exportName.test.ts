import { describe, expect, test } from 'vitest'
import type { EditorState } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import { checkExportName, exportChange, MAX_NAME_LENGTH, suggestExportName } from '../../src/core/exportName'

const page = (index: number, extra: Partial<DocumentPage> = {}): DocumentPage =>
  ({ id: `p${index}`, name: `p${index}`, sourceId: 'original', sourceIndex: index, box: { x: 0, y: 0, width: 600, height: 800 }, unit: 1, rotation: 0, ...extra })
const opened = (extra: Partial<EditorState> = {}): EditorState => ({ overlays: [], pages: [page(0), page(1)], ...extra })

describe('suggestExportName', () => {
  test('a redacted export says so, spelled as the dialog says it', () => {
    expect(suggestExportName('Mietvertrag.pdf', 'redacted', 'de')).toBe('Mietvertrag-geschwärzt.pdf')
    expect(suggestExportName('Mietvertrag Weiß.pdf', 'redacted', 'de')).toBe('Mietvertrag Weiß-geschwärzt.pdf')
  })
  test('an edited export says so', () => {
    expect(suggestExportName('Mietvertrag.pdf', 'edited', 'de')).toBe('Mietvertrag-bearbeitet.pdf')
  })
  test('without changes the export keeps the original name', () => {
    expect(suggestExportName('Mietvertrag.pdf', 'unchanged', 'de')).toBe('Mietvertrag.pdf')
  })
  test('the extension is recognised in any case and added when missing', () => {
    expect(suggestExportName('SCAN.PDF', 'edited', 'de')).toBe('SCAN-bearbeitet.pdf')
    expect(suggestExportName('scan', 'unchanged', 'de')).toBe('scan.pdf')
  })
  test('a name that already ends with the suffix gets it only once', () => {
    expect(suggestExportName('Vertrag-geschwaerzt.pdf', 'redacted', 'de')).toBe('Vertrag-geschwaerzt.pdf')
    expect(suggestExportName('Vertrag-geschwärzt.pdf', 'redacted', 'de')).toBe('Vertrag-geschwärzt.pdf')
    expect(suggestExportName('Vertrag_Bearbeitet.pdf', 'edited', 'de')).toBe('Vertrag_Bearbeitet.pdf')
  })
  test('redacting an edited export names the redaction instead of piling up suffixes', () => {
    expect(suggestExportName('Vertrag-bearbeitet.pdf', 'redacted', 'de')).toBe('Vertrag-geschwärzt.pdf')
  })
  test('editing a redacted export adds what happened now', () => {
    expect(suggestExportName('Vertrag-geschwaerzt.pdf', 'edited', 'de')).toBe('Vertrag-geschwaerzt-bearbeitet.pdf')
    expect(suggestExportName('Vertrag-geschwärzt.pdf', 'edited', 'de')).toBe('Vertrag-geschwärzt-bearbeitet.pdf')
  })
  test('an empty or unusable original still gives a name', () => {
    expect(suggestExportName('', 'edited', 'de')).toBe('Dokument-bearbeitet.pdf')
    expect(suggestExportName('.pdf', 'unchanged', 'de')).toBe('Dokument.pdf')
  })
  test('in English the name says „-redacted“ and „-edited“ (T30.2)', () => {
    expect(suggestExportName('Lease.pdf', 'redacted', 'en')).toBe('Lease-redacted.pdf')
    expect(suggestExportName('Lease.pdf', 'edited', 'en')).toBe('Lease-edited.pdf')
    expect(suggestExportName('', 'edited', 'en')).toBe('Document-edited.pdf')
    expect(suggestExportName('Lease-edited.pdf', 'redacted', 'en')).toBe('Lease-redacted.pdf')
    expect(suggestExportName('Lease-redacted.pdf', 'edited', 'en')).toBe('Lease-redacted-edited.pdf')
  })
  test('an ending in the other language counts as there', () => {
    expect(suggestExportName('Vertrag-geschwärzt.pdf', 'redacted', 'en')).toBe('Vertrag-geschwärzt.pdf')
    expect(suggestExportName('Lease-redacted.pdf', 'redacted', 'de')).toBe('Lease-redacted.pdf')
    expect(suggestExportName('Vertrag-bearbeitet.pdf', 'redacted', 'en')).toBe('Vertrag-redacted.pdf')
  })
})

describe('checkExportName: the name', () => {
  const exportFileName = (input: string, suggestion: string) => checkExportName(input, suggestion).name
  const suggestion = 'Mietvertrag-geschwärzt.pdf'
  test('takes the typed name and adds .pdf', () => {
    expect(exportFileName('Mietvertrag Müller', suggestion)).toBe('Mietvertrag Müller.pdf')
    expect(exportFileName('Akte.PDF', suggestion)).toBe('Akte.PDF')
  })
  test('an empty field falls back to the suggestion', () => {
    expect(exportFileName('', suggestion)).toBe(suggestion)
    expect(exportFileName('   ', suggestion)).toBe(suggestion)
    expect(exportFileName('.pdf', suggestion)).toBe(suggestion)
  })
  test('trims spaces and trailing dots', () => {
    expect(exportFileName('  Akte  ', suggestion)).toBe('Akte.pdf')
    expect(exportFileName('Akte...', suggestion)).toBe('Akte.pdf')
    expect(exportFileName('Akte .pdf', suggestion)).toBe('Akte.pdf')
  })
  test('replaces characters file systems refuse and control characters', () => {
    expect(exportFileName('a\\b/c:d*e?f"g<h>i|j', suggestion)).toBe('a-b-c-d-e-f-g-h-i-j.pdf')
    expect(exportFileName('Zeile\neins\tzwei\u0000\u007f', suggestion)).toBe('Zeile-eins-zwei.pdf')
  })
  test('no doubled dashes and no dash beside a space, also at the ends (T26.11)', () => {
    expect(exportFileName('Mietvertrag: Weber/Hoffmann <final>?', suggestion)).toBe('Mietvertrag Weber-Hoffmann final.pdf')
    expect(exportFileName('Mietvertrag- Weber-Hoffmann -final--.pdf', suggestion)).toBe('Mietvertrag Weber-Hoffmann final.pdf')
    expect(exportFileName('Akte - - Kopie', suggestion)).toBe('Akte Kopie.pdf')
    expect(exportFileName('-Akte-', suggestion)).toBe('Akte.pdf')
    expect(exportFileName('Weber-Hoffmann', suggestion)).toBe('Weber-Hoffmann.pdf')
  })
  test('a suggestion from such an original is tidy as well', () => {
    expect(suggestExportName('Mietvertrag- Weber-Hoffmann -final--.pdf', 'edited', 'de')).toBe('Mietvertrag Weber-Hoffmann final-bearbeitet.pdf')
  })
  test('a name made only of refused characters falls back to the suggestion', () => {
    expect(exportFileName('/', suggestion)).toBe(suggestion)
    expect(exportFileName('?*', suggestion)).toBe(suggestion)
  })
  test('limits the length and keeps the extension and whole characters', () => {
    const long = exportFileName('ä'.repeat(400), suggestion)
    expect(long.length).toBeLessThanOrEqual(MAX_NAME_LENGTH)
    expect(long.endsWith('.pdf')).toBe(true)
    const emoji = exportFileName('😀'.repeat(200), suggestion)
    expect(Array.from(emoji.slice(0, -4)).every(character => character === '😀')).toBe(true)
  })
})

describe('checkExportName', () => {
  const suggestion = 'Mietvertrag-bearbeitet.pdf'
  test('a clean name needs no word: spaces at the ends and the added extension are expected', () => {
    expect(checkExportName('  Akte  ', suggestion)).toEqual({ name: 'Akte.pdf', replaced: [], controls: false, tidied: false, suggested: null, shortened: false })
  })
  test('names each refused character once, in the order typed', () => {
    const checked = checkExportName('Mietvertrag: Weber/Hoffmann <final>?', suggestion)
    expect(checked.name).toBe('Mietvertrag Weber-Hoffmann final.pdf')
    expect(checked.replaced).toEqual([':', '/', '<', '>', '?'])
    expect(checked.controls).toBe(false)
  })
  test('dashes typed doubled or beside a space are said as tidied', () => {
    expect(checkExportName('Akte -- Kopie-', suggestion)).toMatchObject({ name: 'Akte Kopie.pdf', replaced: [], tidied: true })
    expect(checkExportName('Weber-Hoffmann', suggestion)).toMatchObject({ tidied: false })
    // Trailing dots and spaces are expected and not said, as before.
    expect(checkExportName('Akte...', suggestion)).toMatchObject({ tidied: false })
  })
  test('control characters are said as one kind, not as invisible characters', () => {
    const checked = checkExportName('Zeile\neins\t:', suggestion)
    expect(checked.replaced).toEqual([':'])
    expect(checked.controls).toBe(true)
  })
  test('an empty field and a name with nothing usable fall back to the suggestion, and say which', () => {
    expect(checkExportName('', suggestion)).toMatchObject({ name: suggestion, suggested: 'empty', replaced: [] })
    expect(checkExportName('   ', suggestion)).toMatchObject({ suggested: 'empty' })
    expect(checkExportName('.pdf', suggestion)).toMatchObject({ suggested: 'unusable' })
    expect(checkExportName('?*', suggestion)).toMatchObject({ name: suggestion, suggested: 'unusable', replaced: [] })
  })
  test('a name longer than the limit says it was shortened', () => {
    expect(checkExportName('a'.repeat(MAX_NAME_LENGTH), suggestion).shortened).toBe(true)
    expect(checkExportName('a'.repeat(MAX_NAME_LENGTH - 4), suggestion).shortened).toBe(false)
  })
  test('checking the checked name again finds nothing to say', () => {
    const once = checkExportName('Vertrag: final ', suggestion)
    expect(checkExportName(once.name, suggestion)).toEqual({ name: once.name, replaced: [], controls: false, tidied: false, suggested: null, shortened: false })
  })
})

describe('exportChange', () => {
  test('an opened document without edits is unchanged', () => {
    expect(exportChange(opened(), false)).toBe('unchanged')
  })
  test('redacted pages win over everything else', () => {
    expect(exportChange(opened({ pages: [page(0, { redacted: true })] }), true)).toBe('redacted')
    expect(exportChange(opened({ redactionApplied: true, pages: [] }), false)).toBe('redacted')
  })
  test('anything that can be undone is an edit', () => {
    expect(exportChange(opened(), true)).toBe('edited')
  })
  test('edits restored from a draft count without history', () => {
    expect(exportChange(opened({ overlays: [{ kind: 'comment', id: 'c', pageId: 'p0', x: 0, y: 0, note: 'x', createdAt: 1 }] }), false)).toBe('edited')
    expect(exportChange(opened({ formValues: { name: 'Max' } }), false)).toBe('edited')
    expect(exportChange(opened({ metadata: { title: 'Neu' } as EditorState['metadata'] }), false)).toBe('edited')
    expect(exportChange(opened({ pages: [page(1, { sourceIndex: 1 }), page(0, { sourceIndex: 0 })] }), false)).toBe('edited')
    expect(exportChange(opened({ pages: [page(0, { sourceId: 'inserted' })] }), false)).toBe('edited')
    expect(exportChange(opened({ pages: [page(0, { cropped: true })] }), false)).toBe('edited')
    expect(exportChange(opened({ pages: [page(0, { ocr: [{ text: 'a', x: 0, y: 0, dx: 1, dy: 0, height: 1 }] })] }), false)).toBe('edited')
  })
  test('a restored draft whose only change is turning or removing pages counts as edited (T26.14)', () => {
    const asOpened = [page(0), page(1)]
    expect(exportChange(opened(), false, asOpened)).toBe('unchanged')
    expect(exportChange(opened({ pages: [page(0), page(1, { rotation: 90 })] }), false, asOpened)).toBe('edited')
    expect(exportChange(opened({ pages: [page(0)] }), false, asOpened)).toBe('edited')
    expect(exportChange(opened({ pages: [] }), false, asOpened)).toBe('edited')
  })
  test('a page that came turned stays unchanged as long as it is not turned again', () => {
    expect(exportChange(opened({ pages: [page(0, { rotation: 90 })] }), false, [page(0, { rotation: 90 })])).toBe('unchanged')
  })
  test('pending redactions are not in the export and change nothing by themselves', () => {
    expect(exportChange(opened({ redactions: [{ id: 'r', pageId: 'p0', x: 0, y: 0, width: 1, height: 1, fill: 'black' }] }), false)).toBe('unchanged')
  })
})
