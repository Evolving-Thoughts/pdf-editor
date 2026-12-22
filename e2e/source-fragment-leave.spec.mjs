// Text just typed into the field for a text fragment („Text ändern“, text without a proved paragraph) is in no save until the
// field is left and the change passes: the save line does not say „Gespeichert“ over it, and closing the tab asks.
import { chooseTool, collectErrors, pageReady, pdfInput } from './browser-helper.mjs'
import { PDFDocument, setCharacterSpacing, StandardFonts } from 'pdf-lib'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { test } from './smoke-fixtures.mjs'

test('source-fragment-leave', async ({ launchBrowser, baseURL, artifactDir }) => {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const sheet = doc.addPage([595, 842])
  // Spaced wider than its size: no paragraph is proved from it, so it is offered as a fragment.
  sheet.pushOperators(setCharacterSpacing(13))
  sheet.drawText('Betrag', { x: 60, y: 700, size: 12, font })
  const browser = await launchBrowser()
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  const errors = []
  collectErrors(page, errors)
  await page.goto(baseURL ?? 'http://localhost:5199')
  await pdfInput(page).setInputFiles({ name: 'betrag.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await pageReady(page)
  const asked = []
  page.on('dialog', dialog => { asked.push(dialog.type()); void dialog.dismiss() })
  const line = page.locator('#draft-save-status')

  await chooseTool(page, 'Text ändern')
  await page.locator('.source-selection-layer[data-analysis-state="ready"]').waitFor()
  await page.locator('.source-run-hit.source-fragment').click()
  const field = page.getByLabel(/^Ersatztext/)
  await field.fill('Betrug')
  await expect(line).toContainText('Noch nicht gespeichert')
  await page.screenshot({ path: join(artifactDir, 'field.png') })
  await page.close({ runBeforeUnload: true })
  await expect.poll(() => asked, 'closing asks').toEqual(['beforeunload'])
  await expect(field).toHaveValue('Betrug')

  // Left: checked, taken into the document and saved with it.
  await field.press('Escape')
  await expect(line).toContainText(/Automatisch gespeichert/, { timeout: 20_000 })
  await expect(line).not.toContainText('Noch nicht')
  expect(errors).toEqual([])
  const closed = page.waitForEvent('close')
  await page.close({ runBeforeUnload: true })
  await closed
  expect(asked).toHaveLength(1)
})
