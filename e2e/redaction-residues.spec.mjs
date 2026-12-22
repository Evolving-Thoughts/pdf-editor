// Claude review 3, finding 1: the redacted word is also a form field's value or a comment on another page. The cross-check
// still applies nothing, but it says where the word is, and „Diese Stellen mitschwärzen“ adds those places so the run passes.
// In a tooltip of a kept field it is the person's choice: „Jetzt endgültig schwärzen“ waits for it.
// Controls: the same word as page text never stopped the run and still does not; a field named like it is asked about.
import { chooseTool, collectErrors, confirmRedaction, pageReady, pdfInput, pendingRedactions } from './browser-helper.mjs'
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('redaction-residues', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5199'
const WORD = 'MUELLERX'

async function input(variant) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const a = doc.addPage([600, 800]), b = doc.addPage([600, 800])
  a.drawText(`Name: ${WORD}`, { x: 40, y: 700, size: 18, font })
  a.drawText('Oeffentlich bleibt dies.', { x: 40, y: 300, size: 18, font })
  if (variant === 'fieldvalue') { const field = doc.getForm().createTextField('Kunde'); field.setText(WORD); field.addToPage(b, { x: 40, y: 600, width: 200, height: 26 }) }
  if (variant === 'fieldname') { const field = doc.getForm().createTextField(WORD); field.setText('x'); field.addToPage(b, { x: 40, y: 600, width: 200, height: 26 }) }
  if (variant.startsWith('tooltip')) { const field = doc.getForm().createTextField('Kunde'); field.addToPage(b, { x: 40, y: 600, width: 200, height: 26 }); field.acroField.dict.set(PDFName.of('TU'), PDFString.of(`Anschrift ${WORD}`)) }
  if (variant === 'comment') b.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [40, 600, 60, 620], Contents: PDFString.of(`Notiz ${WORD}`) })))
  if (variant === 'pagetext') b.drawText(`Nochmal ${WORD} hier`, { x: 40, y: 700, size: 18, font })
  return Buffer.from(await doc.save())
}

const browser = await launchBrowser()
try {
  for (const variant of ['fieldvalue', 'comment', 'pagetext', 'fieldname', 'tooltip-remove', 'tooltip-keep']) {
    const errors = []
    const p = await browser.newPage({ viewport: { width: 1280, height: 1100 } })
    collectErrors(p, errors)
    await p.goto(base)
    await pdfInput(p).setInputFiles({ name: `${variant}.pdf`, mimeType: 'application/pdf', buffer: await input(variant) })
    await pageReady(p)
    await chooseTool(p, 'Schwärzen')
    const page = p.locator('.pages .page').first(), box = await page.boundingBox(), k = box.width / 600
    await p.mouse.move(box.x + 30 * k, box.y + 80 * k); await p.mouse.down()
    await p.mouse.move(box.x + 400 * k, box.y + 110 * k, { steps: 4 }); await p.mouse.up()
    await p.getByRole('button', { name: 'Schwärzung anwenden …', exact: true }).click()
    const dialog = p.getByRole('dialog', { name: 'Endgültig schwärzen?' }), final = dialog.getByRole('button', { name: 'Jetzt endgültig schwärzen', exact: true })
    const fix = dialog.getByRole('button', { name: 'Diese Stellen mitschwärzen', exact: true })
    await dialog.locator('.redaction-plan, .redaction-failed').first().waitFor({ timeout: 60_000 })
    if (variant === 'fieldvalue' || variant === 'comment') {
      const said = (await dialog.locator('.redaction-failed').innerText()).replace(/\s+/g, ' ')
      assert.match(said, variant === 'fieldvalue' ? /im Formularfeld „Kunde“ auf Seite 2/ : /in einem Kommentar auf Seite 2/, said)
      assert.doesNotMatch(said, /unter den Bereichen/, said)
      assert.equal(await final.isDisabled(), true, 'nothing can be applied while the word is still in the file')
      await fix.click()
      // One more area, on page 2, and the dry run starts again by itself.
      await p.waitForFunction(() => /2 Bereiche/.test(document.querySelector('.redaction-bar .redaction-state strong')?.textContent ?? ''), null, { timeout: 10_000 })
      await dialog.locator('.redaction-plan').waitFor({ timeout: 60_000 })
      assert.equal(await dialog.locator('.redaction-failed').count(), 0)
    } else assert.equal(await fix.count(), 0)
    if (variant.startsWith('tooltip')) {
      const question = dialog.getByRole('group', { name: /„.*MUELLERX.*“ steht noch unsichtbar im Hilfetext von einem Formularfeld \(Seite 2\)/ })
      await question.waitFor()
      assert.equal(await question.getByRole('radio', { checked: true }).count(), 0, 'nothing is chosen in advance')
      assert.equal(await final.isDisabled(), true, 'the choice comes first')
      await question.getByText('Wortlaut ansehen', { exact: true }).click()
      assert.deepEqual(await question.getByRole('listitem').allInnerTexts(), [`Hilfetext: Anschrift ${WORD}`])
      if (variant === 'tooltip-keep') await p.setViewportSize({ width: 375, height: 700 })
      await question.scrollIntoViewIfNeeded()
      await p.screenshot({ path: `${process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts'}/${variant}.png` })
      await question.getByRole('radio', { name: variant === 'tooltip-keep' ? /^Hilfetexte behalten/ : /^Hilfetexte entfernen/ }).check()
    } else if (variant === 'fieldname') {
      const question = dialog.getByRole('group', { name: /„.*MUELLERX.*“ steht noch unsichtbar im internen Namen von einem Formularfeld \(Seite 2\)/ })
      await question.waitFor()
      assert.equal(await final.isDisabled(), true, 'the choice comes first')
      await question.getByRole('radio', { name: /^Feldnamen ersetzen/ }).check()
    } else assert.equal(await dialog.locator('.redaction-hints').count(), 0)
    assert.equal(await final.isDisabled(), false, `${variant}: the run passes`)
    await confirmRedaction(p)
    await p.waitForFunction(() => !document.querySelector('.redaction-overlay') && !document.querySelector('.pages[data-rebuilding]'), null, { timeout: 60_000 })
    assert.equal(await pendingRedactions(p), 0)
    if (variant.startsWith('tooltip')) {
      const label = await p.locator('.pages .page').nth(1).locator('input[type=text]').getAttribute('aria-label')
      assert.equal(label?.includes(WORD), variant === 'tooltip-keep', `${variant}: ${label}`)
    }
    if (variant === 'fieldname') assert.equal(await p.locator('.pages .page').nth(1).locator('input[type=text]').inputValue(), 'x', 'the value stays')
    assert.deepEqual(errors, [])
    await p.close()
  }
  console.log('PASS redaction-residues: a redacted word left in a field value or comment on another page is named with its place, „Diese Stellen mitschwärzen“ adds it and the run passes; page text elsewhere passes as before, a field name is replaced on request.')
} finally { await browser.close() }
})
