// Enter with „Ausfüllen“ on a page whose line to write on is drawn, not typed as „____“ (offene-punkte.md): the textbox lands
// on the drawn line after its caption, and a box's edge or a rule across the page does not catch it.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import assert from 'node:assert/strict'
import { collectErrors, pageReady, pdfInput, topBar } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('drawn-fill-line', async ({ launchBrowser, baseURL }) => {
  const browser = await launchBrowser()
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = []
  collectErrors(p, errors)
  try {
    const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
    const sheet = doc.addPage([595, 842])
    sheet.drawText('Antrag', { x: 70, y: 780, size: 16, font })
    sheet.drawLine({ start: { x: 20, y: 760 }, end: { x: 575, y: 760 }, thickness: 0.8 })
    sheet.drawRectangle({ x: 70, y: 620, width: 300, height: 80, borderWidth: 0.8, borderColor: rgb(0, 0, 0) })
    sheet.drawText('Unterschrift:', { x: 70, y: 560, size: 11, font })
    sheet.drawLine({ start: { x: 70, y: 557 }, end: { x: 330, y: 557 }, thickness: 0.7 })
    await p.goto(baseURL ?? 'http://localhost:5199')
    await pdfInput(p).setInputFiles({ name: 'gezeichnete-linie.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
    await pageReady(p)
    const page = p.locator('.pages .page').first(), scale = (await page.boundingBox()).width / 595

    await topBar(p).getByRole('button', { name: 'Ausfüllen', exact: true }).focus()
    await p.keyboard.press('Enter'); await p.keyboard.press('Enter')
    await p.waitForFunction(() => document.querySelector('p.visually-hidden[role="status"]')?.textContent.startsWith('Textfeld auf Seite 1 gesetzt'))
    assert.equal(await p.locator('p.visually-hidden[role="status"]').textContent(), 'Textfeld auf Seite 1 gesetzt, auf der Linie zum Ausfüllen.')
    await p.keyboard.type('Lena Hoffmann')
    const now = await page.boundingBox(), placed = await p.locator('.textbox').first().boundingBox()
    // „Unterschrift:“ starts at 70 pt and is about 62 pt wide; the line lies 285 pt below the top of the page.
    const caption = now.x + 70 * scale, line = now.y + 285 * scale
    assert.ok(placed.x > caption + 55 * scale && placed.x < caption + 80 * scale, `the box starts on the line after the caption (${placed.x}, caption at ${caption})`)
    assert.ok(placed.y < line && placed.y + placed.height > line - 6 * scale, `and stands on the drawn line (${JSON.stringify(placed)}, line at ${line})`)
    assert.deepEqual(errors, [])
    console.log('PASS drawn fill line: Enter sets the textbox on a drawn line after its caption, not on a box edge or a page rule')
  } finally { await browser.close() }
})

// A form with its own fields sits them on its drawn lines (the review of the merge): Enter keeps off those lines.
test('drawn-fill-line under a native form field', async ({ launchBrowser, baseURL }) => {
  const browser = await launchBrowser()
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = []
  collectErrors(p, errors)
  try {
    const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
    const sheet = doc.addPage([595, 842])
    sheet.drawText('Unterschrift:', { x: 70, y: 560, size: 11, font })
    sheet.drawLine({ start: { x: 70, y: 557 }, end: { x: 330, y: 557 }, thickness: 0.7 })
    doc.getForm().createTextField('name').addToPage(sheet, { x: 140, y: 557, width: 190, height: 16, borderWidth: 0 })
    await p.goto(baseURL ?? 'http://localhost:5199')
    await pdfInput(p).setInputFiles({ name: 'linie-mit-feld.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
    await pageReady(p)
    await topBar(p).getByRole('button', { name: 'Ausfüllen', exact: true }).focus()
    await p.keyboard.press('Enter'); await p.keyboard.press('Enter')
    await p.waitForFunction(() => document.querySelector('p.visually-hidden[role="status"]')?.textContent.startsWith('Textfeld auf Seite 1 gesetzt'))
    const said = await p.locator('p.visually-hidden[role="status"]').textContent()
    assert.ok(!said.includes('Linie zum Ausfüllen'), `the textbox does not go onto the field's line: ${said}`)
    assert.deepEqual(errors, [])
    console.log('PASS drawn fill line under a native field: Enter leaves the line of the form field alone')
  } finally { await browser.close() }
})
