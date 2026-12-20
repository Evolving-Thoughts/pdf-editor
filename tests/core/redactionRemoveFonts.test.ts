import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName } from 'pdf-lib'
import { RemovalFonts } from '../../src/core/redaction/removeFonts'

/** A Type3 font whose glyph `b` paints far outside its FontBBox. */
async function type3(differences: (number | string)[]) {
  const doc = await PDFDocument.create(), context = doc.context
  const outside = context.stream('0 0 0 0 0 0 d1 0 0 900 900 re f')
  const font = context.obj({
    Type: 'Font', Subtype: 'Type3',
    FontMatrix: [0.001, 0, 0, 0.001, 0, 0], FontBBox: [0, 0, 100, 100],
    FirstChar: 0, LastChar: 1, Widths: [100, 100],
    Encoding: context.obj({ Type: 'Encoding', Differences: differences.map(item => typeof item === 'number' ? item : PDFName.of(item)) }),
    CharProcs: context.obj({ b: context.register(outside) }),
  })
  return new RemovalFonts().get(font)
}

describe('RemovalFonts reads Differences like PDF.js', () => {
  it('counts on after each name, so a name after an out-of-range start still gets its code', async () => {
    // [-1 /a /b]: /a lands on -1 (outside 0..255) and /b on 0, as PDF.js and the font cleaner read it.
    const font = await type3([-1, 'a', 'b'])
    expect(() => font.type3!.check(0)).toThrow()
  })

  it('checks the glyph a plain Differences array names', async () => {
    const font = await type3([0, 'b'])
    expect(() => font.type3!.check(0)).toThrow()
  })
})
