// A scan in fax encoding or JPEG 2000 under an area: the export worker loads the decoder and the page keeps its text instead of becoming an image.
import { chooseTool, collectErrors, confirmRedaction, pageReady, pdfInput } from './browser-helper.mjs'
import { PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

/** 64 × 64 pixels in fax group 4: white with a black square from 16 to 48. */
function fax() {
  const rows = Array.from({ length: 64 }, (_, y) => y < 16 || y > 48 ? '1' : y === 16 ? '0011010100000011010101' : y === 48 ? '00011' : '111')
  const bits = `${rows.join('')}000000000001000000000001`
  return Uint8Array.from({ length: Math.ceil(bits.length / 8) }, (_, n) => parseInt(bits.slice(n * 8, n * 8 + 8).padEnd(8, '0'), 2))
}

const SCANS = {
  fax: { data: fax(), Width: 64, Height: 64, BitsPerComponent: 1, Filter: 'CCITTFaxDecode', DecodeParms: { K: -1, Columns: 64, Rows: 64 } },
  // 128 × 64 pixels out of the test files of PDF.js (Apache License 2.0), as in tests/core/jpxSamples.ts.
  'jpeg-2000': { data: new Uint8Array(Buffer.from('/0//UQApAAAAAACAAAAAQAAAAAAAAAAAAAAAQAAAAEAAAAAAAAAAAAABBwEB/1IADAAAAAEAAAQEAAH/XAAEQED/ZAAlAAFDcmVhdGVkIGJ5IE9wZW5KUEVHIHZlcnNpb24gMi41LjT/VQAMAEAAAAEAAAABAP+QAAoAAAAAABsAAP+T34BQEVBUr/9/6Ylgf/+QAAoAAAAAAA4BAP+T/5AACgAAAAAADgIA/5P/kAAKAAEAAAAbAAH/k9+AUBFQVK//f+mJYH//2Q==', 'base64')), Width: 128, Height: 64, BitsPerComponent: 8, Filter: 'JPXDecode' },
}
for (const [name, { data, ...entries }] of Object.entries(SCANS)) test(`redaction-scan ${name}`, async ({ launchBrowser, baseURL }) => {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), sheet = doc.addPage([600, 800])
  sheet.drawText('Bleibt als Text stehen', { x: 40, y: 700, size: 18, font })
  const dict = doc.context.obj({ Type: 'XObject', Subtype: 'Image', ColorSpace: 'DeviceGray', ...entries })
  sheet.node.setXObject(PDFName.of('Scan'), doc.context.register(PDFRawStream.of(dict, data)))
  sheet.node.addContentStream(doc.context.register(doc.context.stream('q 400 0 0 400 100 200 cm /Scan Do Q')))
  const browser = await launchBrowser(), errors = []
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 1100 } })
    collectErrors(p, errors)
    await p.goto(baseURL ?? 'http://127.0.0.1:5199')
    await pdfInput(p).setInputFiles({ name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
    await pageReady(p)
    await chooseTool(p, 'Schwärzen')
    const box = await p.locator('.pages .page').first().boundingBox(), k = box.width / 600
    await p.mouse.move(box.x + 220 * k, box.y + 320 * k); await p.mouse.down()
    await p.mouse.move(box.x + 300 * k, box.y + 380 * k, { steps: 4 }); await p.mouse.up()
    await p.getByRole('button', { name: 'Schwärzung anwenden …', exact: true }).click()
    const dialog = p.getByRole('dialog', { name: 'Endgültig schwärzen?' })
    await dialog.locator('.redaction-plan, .redaction-failed').first().waitFor({ timeout: 60_000 })
    const said = (await dialog.innerText()).replace(/\s+/g, ' ')
    assert.equal(await dialog.locator('.redaction-failed').count(), 0, said)
    assert.doesNotMatch(said, /zum Bild/, said)
    await confirmRedaction(p)
    await pageReady(p)
    await p.waitForFunction(() => /Bleibt als Text stehen/.test(document.querySelector('.textLayer')?.textContent ?? ''), null, { timeout: 20_000 })
    assert.deepEqual(errors, [])
    console.log(`PASS a scan (${name}) is redacted in place; the page keeps its text`)
  } finally { await browser.close() }
})
