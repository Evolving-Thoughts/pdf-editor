// „Auf der Folie“ (T21.6): list and jump, „Folie abheben“ with locks, Esc, the foil edge and the export summary.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/foil-smoke.mjs
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { chooseTool, clickExport, collectErrors, exportDialog, launchBrowser, liftSwitch, openFoil, pageReady, pdfInput, returnToSelection, topBar } from './browser-helper.mjs'

const browser = await launchBrowser()
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = []
collectErrors(p, errors)
const page = index => p.locator('.pages .page').nth(index)
try {
  const doc = await PDFDocument.create(); doc.addPage([600, 800]); doc.addPage([600, 800])
  await p.goto(process.env.SMOKE_URL ?? 'http://localhost:5199')
  await p.evaluate(() => localStorage.removeItem('pdf-editor.foilPanel'))
  await pdfInput(p).setInputFiles({ name: 'folie.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await pageReady(p)

  // Wide screens start with the panel open; an empty foil says what will appear.
  const panel = p.locator('#foil-panel')
  await panel.waitFor()
  assert.match(await panel.locator('.foil-empty').innerText(), /^Noch nichts auf der Folie/)

  await chooseTool(p, 'Ausfüllen')
  await page(0).click({ position: { x: 100, y: 120 } })
  await p.keyboard.type('Max Mustermann')
  await p.keyboard.press('Escape')
  await chooseTool(p, 'Kommentieren')
  await page(1).click({ position: { x: 300, y: 300 } })
  await p.getByRole('textbox', { name: 'Kommentartext' }).fill('Kaution prüfen')
  await p.getByRole('button', { name: 'Fertig' }).click()
  await returnToSelection(p)

  assert.equal(await panel.locator('.foil-head .foil-count').innerText(), '2', 'Counter shows every edit')
  assert.deepEqual(await panel.locator('.foil-title').allInnerTexts(), ['Textfeld „Max Mustermann“', 'Kommentar „Kaution prüfen“'])
  assert.equal(await page(0).getAttribute('data-foil'), 'true', 'Edited page carries the foil edge')
  assert.equal(await page(1).getAttribute('data-foil'), 'true')

  // The jump selects the textbox and brings it into view.
  await p.locator('.pages').evaluate(el => { el.scrollTop = el.scrollHeight })
  await panel.locator('.foil-jump').first().click()
  await p.locator('.textbox.selected').waitFor()
  const box = await p.locator('.textbox.selected').boundingBox()
  assert.ok(box.y > 0 && box.y < 900, `Jump scrolls to the textbox ${JSON.stringify(box)}`)
  assert.equal(await panel.locator('.foil-jump').first().getAttribute('aria-current'), 'true')

  // Lifting hides every edit and locks editing with a reason; Ctrl+Z does nothing.
  const lift = liftSwitch(p)
  await lift.click()
  assert.equal(await lift.getAttribute('aria-checked'), 'true')
  await p.getByRole('status').filter({ hasText: 'Du siehst das Original. Bearbeiten ist aus.' }).waitFor()
  await p.waitForFunction(() => [...document.querySelectorAll('.textbox, .comment-pin')].every(el => getComputedStyle(el).visibility === 'hidden'))
  const tool = topBar(p).getByRole('button', { name: 'Ausfüllen', exact: true })
  assert.equal(await tool.getAttribute('aria-disabled'), 'true', 'Tools are locked while lifted')
  const reason = await tool.evaluate(el => document.getElementById(el.getAttribute('aria-describedby'))?.textContent)
  assert.match(reason ?? '', /Folie ist abgehoben/, 'The lock says why')
  assert.equal(await panel.locator('.foil-remove').first().isDisabled(), true, 'Nothing can be removed while lifted')
  await p.keyboard.press('Control+z')
  assert.equal(await p.locator('.textbox').count(), 1, 'Undo is off while lifted')

  // Esc lays the foil back.
  await p.keyboard.press('Escape')
  assert.equal(await lift.getAttribute('aria-checked'), 'false')
  await p.waitForFunction(() => getComputedStyle(document.querySelector('.textbox')).visibility === 'visible')
  assert.notEqual(await tool.getAttribute('aria-disabled'), 'true')

  // Removing from the list is one undo step.
  await panel.getByRole('button', { name: 'Kommentar 1 löschen' }).click()
  assert.equal(await p.locator('.comment-pin').count(), 0)
  await p.keyboard.press('Control+z')
  assert.equal(await p.locator('.comment-pin').count(), 1, 'Undo brings the comment back')

  // The panel remembers being closed on this device.
  await panel.getByRole('button', { name: 'Auf der Folie einklappen' }).click()
  assert.equal(await p.evaluate(() => localStorage.getItem('pdf-editor.foilPanel')), 'closed')
  assert.equal(await openFoil(p).then(list => list.count()), 1)

  // The export names what goes into the file and the file it downloads.
  await clickExport(p)
  const dialog = exportDialog(p)
  assert.equal(await dialog.locator('.export-summary').innerText(), 'Im Export: 1 Textfeld · 1 Kommentar')
  await dialog.getByRole('button', { name: /^folie\.pdf herunterladen$/ }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Foil smoke passed')
} finally {
  await browser.close()
}
