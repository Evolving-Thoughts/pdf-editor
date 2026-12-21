// Esc in a real form field (offene-punkte.md) works like Esc in a textbox, a comment or a paragraph of „Text ändern“: the typing
// ends, what was typed stays, and the focus stays on the page instead of falling to <body>. One undo takes back the whole entry.
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { collectErrors, pdfInput } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('native-field-escape', async ({ launchBrowser, baseURL }) => {
  const browser = await launchBrowser()
  const p = await browser.newPage({ viewport: { width: 1280, height: 1000 } }), errors = []
  collectErrors(p, errors)
  const focused = () => p.evaluate(() => { const el = document.activeElement; return `${el?.tagName}${el?.closest('.pages .page') ? ' on page' : ''}` })
  try {
    const doc = await PDFDocument.create(), page = doc.addPage([600, 800]), font = await doc.embedFont(StandardFonts.Helvetica), form = doc.getForm()
    page.drawText('Antrag', { x: 40, y: 755, size: 20, font })
    const name = form.createTextField('Name'); name.setText('Ada'); name.addToPage(page, { x: 40, y: 690, width: 250, height: 28 })
    const notes = form.createTextField('Notes'); notes.enableMultiline(); notes.addToPage(page, { x: 40, y: 570, width: 300, height: 70 })
    const consent = form.createCheckBox('Consent'); consent.addToPage(page, { x: 40, y: 530, width: 18, height: 18 })
    await p.goto(baseURL ?? 'http://localhost:5199')
    await pdfInput(p).setInputFiles({ name: 'felder.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
    const field = p.locator('.pages').getByRole('textbox', { name: 'Name', exact: true })
    await field.waitFor()

    await field.click(); await field.press('End'); await p.keyboard.type(' Lovelace')
    await p.keyboard.press('Escape')
    assert.equal(await field.inputValue(), 'Ada Lovelace', 'Esc keeps what was typed, like a textbox')
    assert.equal(await focused(), 'DIV on page', 'and leaves the field for its page, not for <body>')
    await p.keyboard.press('Escape')
    assert.equal(await field.inputValue(), 'Ada Lovelace', 'a second Esc changes nothing')
    await p.keyboard.press('Control+z')
    assert.equal(await field.inputValue(), 'Ada', 'one undo takes back the whole entry')
    await p.keyboard.press('Control+y')
    assert.equal(await field.inputValue(), 'Ada Lovelace', 'and redo brings it back')

    const area = p.locator('.pages').getByRole('textbox', { name: 'Notes', exact: true })
    await area.click(); await p.keyboard.type('Zeile eins'); await p.keyboard.press('Escape')
    assert.equal(await area.inputValue(), 'Zeile eins')
    assert.equal(await focused(), 'DIV on page', 'a multi-line field leaves the same way')

    const box = p.locator('.pages').getByRole('checkbox', { name: 'Consent', exact: true })
    await box.focus(); await p.keyboard.press('Space'); await p.keyboard.press('Escape')
    assert.equal(await box.isChecked(), true, 'Esc does not take back a tick')
    assert.equal(await focused(), 'DIV on page', 'and leaves a checkbox for its page too')
    assert.deepEqual(errors, [])
    console.log('PASS native field Esc: keeps the entry, focus stays on the page, one undo per entry')
  } finally { await browser.close() }
})
