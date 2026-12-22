// An XFA form with ordinary fields: the question when opening, both answers, and what the export then holds.
import { PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { collectErrors, pageReady, pdfInput } from './browser-helper.mjs'
import { confirmDefaultExport } from './export-smoke-helper.mjs'
import { test } from './smoke-fixtures.mjs'

async function xfaForm() {
  const doc = await PDFDocument.create(), page = doc.addPage([600, 800]), form = doc.getForm()
  page.drawText('Antrag', { x: 40, y: 740, size: 20 })
  form.createTextField('Name').addToPage(page, { x: 40, y: 680, width: 250, height: 28 })
  form.createCheckBox('Einverstanden').addToPage(page, { x: 40, y: 640, width: 18, height: 18 })
  form.updateFieldAppearances()
  form.acroForm.dict.set(PDFName.of('XFA'), doc.context.register(doc.context.flateStream('<xdp><data>GEHEIME-XFA-DATEN</data></xdp>')))
  doc.catalog.set(PDFName.of('Marker'), PDFString.of('x'))
  return Buffer.from(await doc.save({ updateFieldAppearances: false }))
}

test('xfa-form', async ({ launchBrowser, baseURL }) => {
  const out = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/xfa-form'
  mkdirSync(out, { recursive: true })
  const browser = await launchBrowser(), buffer = await xfaForm(), errors = []
  const run = async (answer, act) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true })
    collectErrors(page, errors)
    await page.goto(baseURL)
    await pdfInput(page).setInputFiles({ name: 'antrag.pdf', mimeType: 'application/pdf', buffer })
    await page.getByRole('button', { name: 'Felder ausfüllen', exact: true }).waitFor()
    // The way most people want has the focus.
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Felder ausfüllen')
    await page.screenshot({ path: join(out, 'question.png') })
    await answer(page)
    await pageReady(page)
    await act(page)
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Exportieren', exact: true }).click()
    await confirmDefaultExport(page)
    const path = join(out, 'export.pdf')
    await (await download).saveAs(path)
    const doc = await PDFDocument.load(readFileSync(path), { updateMetadata: false })
    await page.close()
    return { doc, xfa: doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict).has(PDFName.of('XFA')) }
  }
  const fields = page => page.locator('.pages input[type=text], .pages textarea')
  const hint = page => page.getByText(/Die Felder dieses Formulars lassen sich so nicht ausfüllen/)

  const filled = await run(page => page.getByRole('button', { name: 'Felder ausfüllen', exact: true }).click(), async page => {
    const name = page.locator('.pages').getByRole('textbox', { name: 'Name', exact: true })
    await name.fill('Ada Lovelace')
    await page.locator('.pages').getByRole('checkbox', { name: 'Einverstanden', exact: true }).check()
    assert.equal(await hint(page).count(), 0)
  })
  assert.equal(filled.xfa, false)
  assert.equal(filled.doc.getForm().getTextField('Name').getText(), 'Ada Lovelace')
  assert.equal(filled.doc.getForm().getCheckBox('Einverstanden').isChecked(), true)

  // Escape changes nothing, like „Unverändert öffnen“.
  for (const answer of [page => page.keyboard.press('Escape'), page => page.getByRole('button', { name: 'Unverändert öffnen', exact: true }).click()]) {
    const kept = await run(answer, async page => {
      await hint(page).waitFor()
      assert.equal(await fields(page).count(), 0)
    })
    assert.equal(kept.xfa, true)
  }
  assert.deepEqual(errors, [])
})
