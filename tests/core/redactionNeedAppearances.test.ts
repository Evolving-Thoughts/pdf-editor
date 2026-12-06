// T26.4: fields whose look a viewer rebuilds from their value (NeedAppearances).
// Which glyphs that rebuilt look needs depends on the viewer's layout, so the cleaner
// can neither count them as used nor empty them: with an embedded form font it fails
// the whole run (fail closed). A standard font has no program to clean.
import { describe, expect, test } from 'vitest'
import { PDFBool, PDFDict, PDFName, PDFString, type PDFDocument } from 'pdf-lib'
import { cleanFonts, FontCleanError } from '../../src/core/redaction/fontClean'
import { fixture } from './redactionVerifyFixture'
import { edited } from './redactionVerifyFixture'

async function needAppearances(bytes: Uint8Array, da: string, edit?: (doc: PDFDocument) => void) {
  return edited(bytes, doc => {
    const form = doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict)
    form.set(PDFName.of('NeedAppearances'), PDFBool.True)
    for (const field of doc.getForm().getFields()) field.acroField.dict.set(PDFName.of('DA'), PDFString.of(da))
    edit?.(doc)
  })
}

describe('NeedAppearances', () => {
  test('a field rebuilt from its value with an embedded form font fails the run with font and page', async () => {
    const f = await fixture('R33'), bytes = await needAppearances(f.bytes, '/Noto 12 Tf 0 g')
    const error = await cleanFonts(bytes).catch(e => e)
    expect(error).toBeInstanceOf(FontCleanError)
    expect((error as FontCleanError).failures.map(x => [x.reason, x.pageIndices])).toEqual([['usage', [1]]])
    expect((error as FontCleanError).failures[0].font).toMatch(/Noto/)
  })
  test('the same field with a standard font (no program) is cleaned', async () => {
    const f = await fixture('R33'), bytes = await needAppearances(f.bytes, '/Helv 12 Tf 0 g', doc => {
      const dr = doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict).lookup(PDFName.of('DR'), PDFDict).lookup(PDFName.of('Font'), PDFDict)
      dr.set(PDFName.of('Helv'), doc.context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }))
    })
    await expect(cleanFonts(bytes)).resolves.toBeTruthy()
  })
  test('without NeedAppearances the existing appearance is what the file shows (R33 as it is)', async () => {
    const f = await fixture('R33')
    await expect(cleanFonts(f.bytes)).resolves.toBeTruthy()
  })
})
