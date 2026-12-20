// „Auf der Folie“ (T21.6): list and jump, „Folie abheben“ with locks, Esc, the foil edge and the export summary.
// T22.4: the grip at the page lifts and lays back in step with the switch; at 768 px the opened panel leaves the page whole.
// T26.7: an empty foil shows a small drawing and no „Folie abheben“ card; the card comes with the first entry.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/foil-smoke.mjs
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { confirmExportRisks } from './export-smoke-helper.mjs'
import { chooseTool, clickExport, collectErrors, DOWNLOAD, exportDialog, exportDone, exportName, foilGrip, frameDrawn, liftSwitch, openFoil, pageReady, pdfInput, returnToSelection, topBar } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('foil', async ({ launchBrowser, baseURL }) => {
const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'

const browser = await launchBrowser()
const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true }), errors = []
collectErrors(p, errors)
const page = index => p.locator('.pages .page').nth(index)
try {
  const doc = await PDFDocument.create(); for (let i = 0; i < 4; i++) doc.addPage([600, 800])
  await p.goto(baseURL ?? 'http://localhost:5199')
  await p.evaluate(() => localStorage.removeItem('pdf-editor.foilPanel'))
  await pdfInput(p).setInputFiles({ name: 'folie.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await pageReady(p)

  // Wide screens start with the panel open; an empty foil says what will appear.
  const panel = p.locator('#foil-panel')
  await panel.waitFor()
  assert.match(await panel.locator('.foil-empty').innerText(), /^Noch nichts auf der Folie/)
  assert.equal(await panel.locator('.foil-empty-drawing').count(), 1, 'The empty foil shows its small drawing')
  assert.equal(await liftSwitch(p).count(), 0, 'No „Folie abheben“ card while nothing lies on the foil')
  assert.equal(await p.locator('.pages .foil-grip').count(), 0, 'No grip while nothing lies on the foil')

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
  assert.equal(await liftSwitch(p).count(), 1, 'With entries the card „Folie abheben“ is there')
  assert.deepEqual(await panel.locator('.foil-title').allInnerTexts(), ['Textfeld „Max Mustermann“', 'Kommentar „Kaution prüfen“'])
  assert.equal(await page(0).getAttribute('data-foil'), 'true', 'Edited page carries the foil edge')
  assert.equal(await page(1).getAttribute('data-foil'), 'true')
  assert.equal(await page(2).getAttribute('data-foil'), null, 'A page without edits has no foil sheet')
  assert.equal(await p.locator('.pages .foil-grip').count(), 2, 'Only pages with edits carry the grip')

  // T26.14: a filter by kind narrows the list; the counter keeps counting everything.
  const filter = panel.getByRole('group', { name: 'Nach Art filtern' })
  assert.deepEqual(await filter.getByRole('button').evaluateAll(buttons => buttons.map(b => b.textContent)), ['Alle 2', 'Text 1', 'Kommentar 1'])
  assert.equal(await filter.getByRole('button', { name: 'Alle 2' }).getAttribute('aria-pressed'), 'true', 'Everything shows at first')
  await filter.getByRole('button', { name: 'Kommentar 1' }).click()
  assert.deepEqual(await panel.locator('.foil-title').allInnerTexts(), ['Kommentar „Kaution prüfen“'], 'Only comments while filtered')
  assert.equal(await panel.locator('.foil-head .foil-count').innerText(), '2', 'The counter still counts every edit')
  await filter.getByRole('button', { name: 'Alle 2' }).click()
  assert.equal(await panel.locator('.foil-title').count(), 2, '„Alle“ shows everything again')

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
  const reason = await tool.evaluate(el => document.getElementById(el.getAttribute('aria-describedby').split(' ')[0])?.textContent)
  assert.match(reason ?? '', /Folie ist abgehoben/, 'The lock says why')
  // T26.13: on the desktop too the focus moves to the way back, and „Mehr“ is locked like the tools.
  await p.waitForFunction(() => document.activeElement?.closest('.lift-banner') && document.activeElement.textContent === 'Folie wieder auflegen')
  const more = topBar(p).getByRole('button', { name: 'Mehr', exact: true })
  assert.equal(await more.getAttribute('aria-disabled'), 'true', '„Mehr“ is locked while lifted')
  await more.click({ force: true })
  assert.equal(await p.locator('.more-menu-popover').count(), 0, '„Mehr“ does not open while lifted')
  assert.equal(await more.getAttribute('aria-expanded'), 'false')
  await p.keyboard.press('Escape')
  assert.equal(await lift.getAttribute('aria-checked'), 'true', 'Esc first closes the lock hint at „Mehr“')
  assert.equal(await panel.locator('.foil-remove').first().isDisabled(), true, 'Nothing can be removed while lifted')
  await p.keyboard.press('Control+z')
  assert.equal(await p.locator('.textbox').count(), 1, 'Undo is off while lifted')

  // Esc lays the foil back.
  await p.keyboard.press('Escape')
  assert.equal(await lift.getAttribute('aria-checked'), 'false')
  await p.waitForFunction(() => getComputedStyle(document.querySelector('.textbox')).visibility === 'visible')
  assert.notEqual(await tool.getAttribute('aria-disabled'), 'true')

  // The folded corner at the page lifts and lays back; it and the switch show one state.
  const grip = foilGrip(p, 0)
  const hit = await grip.boundingBox()
  // Rounded: the page sits on fractional pixels, so 44 px can measure 43.999996.
  assert.ok(Math.round(hit.width) >= 44 && Math.round(hit.height) >= 44, `The grip is a 44 px target ${JSON.stringify(hit)}`)
  await grip.click()
  assert.equal(await lift.getAttribute('aria-checked'), 'true', 'The grip lifts the foil like the switch')
  await p.locator('.lift-banner').waitFor()
  await foilGrip(p, 1, true).waitFor()
  await foilGrip(p, 0, true).click()
  assert.equal(await lift.getAttribute('aria-checked'), 'false', 'The grip lays the foil back')
  await p.locator('.lift-banner').waitFor({ state: 'detached' })
  await lift.click()
  await foilGrip(p, 0, true).waitFor()
  await lift.click()
  await foilGrip(p, 0).waitFor()
  await p.waitForFunction(() => getComputedStyle(document.querySelector('.textbox')).visibility === 'visible')

  // An image that arrives while the foil is lifted (picked before, or dropped) lays the foil back and is set as usual: chosen,
  // no lock said. Undoing the image leaves the foil laid.
  await lift.click()
  await p.locator('.lift-banner').waitFor()
  const images = await p.locator('.image-overlay').count()
  await p.locator('input[accept="image/png,image/jpeg"]').setInputFiles({ name: 'bild.png', mimeType: 'image/png', buffer: Buffer.from(TINY_PNG, 'base64') })
  await p.locator('.image-overlay.selected').waitFor()
  assert.equal(await p.locator('.image-overlay').count(), images + 1, 'The image is set')
  assert.equal(await lift.getAttribute('aria-checked'), 'false', 'The foil lies again')
  assert.equal(await p.locator('.lift-banner').count(), 0, 'The banner went with the lift')
  assert.equal(await p.locator('p.error').count(), 0, 'No message, no lock')
  await p.waitForFunction(() => document.activeElement?.closest('.image-overlay.selected'), undefined, { timeout: 5000 })
  await p.keyboard.press('Control+z')
  await p.waitForFunction(n => document.querySelectorAll('.image-overlay').length === n, images)
  assert.equal(await lift.getAttribute('aria-checked'), 'false', 'Undoing the image leaves the foil laid')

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
  // T24.2: the export never takes the original's name; a typed name is cleaned up and used.
  const name = exportName(p)
  assert.equal(await name.inputValue(), 'folie-bearbeitet.pdf')
  assert.equal(await name.getAttribute('aria-describedby'), 'export-name-note export-name-fix')
  // T25.5: with a keyboard the dialog starts in the name, so neither it nor the check is skipped.
  assert.equal(await p.evaluate(() => document.activeElement?.id), 'export-name', 'The desktop export starts in the name field')
  const fix = dialog.locator('#export-name-fix')
  assert.equal(await fix.getAttribute('aria-live'), 'polite')
  assert.equal(await fix.innerText(), '')
  await name.fill('')
  await name.press('Tab')
  assert.equal(await name.inputValue(), 'folie-bearbeitet.pdf', 'An empty field returns to the suggestion')
  assert.equal(await fix.innerText(), 'Das Feld war leer, deshalb steht wieder der Vorschlag darin.', 'The return to the suggestion is said')
  // T26.11: what becomes of the name is said while typing, and dashes beside a space are tidied away.
  await name.fill('Vertrag: final/')
  assert.equal(await fix.innerText(), '„:“ und „/“ sind in Dateinamen nicht erlaubt. Die Datei heißt „Vertrag final.pdf“.', 'Refused characters are named while typing')
  await name.fill('Vertrag final')
  assert.equal(await fix.innerText(), '', 'A clean name says nothing')
  await name.fill('Vertrag: final/')
  await name.press('Tab')
  assert.equal(await name.inputValue(), 'Vertrag final.pdf')
  assert.equal(await fix.innerText(), '„:“ und „/“ sind in Dateinamen nicht erlaubt und wurden ersetzt.', 'Replaced characters are named after leaving the field')
  await name.fill('Vertrag -- final ')
  assert.match(await fix.innerText(), /^Doppelte Striche und Striche neben Leerzeichen fallen weg\./)
  const typed = p.waitForEvent('download')
  await confirmExportRisks(p)
  await dialog.getByRole('button', { name: DOWNLOAD }).click()
  assert.equal((await typed).suggestedFilename(), 'Vertrag final.pdf')
  const done = exportDone(p, 'Vertrag final.pdf')
  await done.waitFor()
  assert.match(await done.innerText(), /Das Original „folie\.pdf“ bleibt unverändert, deine Änderungen stehen nur in der neuen Datei\./)
  await p.keyboard.press('Escape')
  await done.waitFor({ state: 'detached' })

  // At 768 px the opened panel fits the page into the room left and keeps the reading place.
  await p.getByRole('button', { name: 'Auf der Folie einklappen' }).click()
  await p.setViewportSize({ width: 768, height: 900 })
  await p.waitForFunction(() => document.querySelector('.editor-body > .foil-panel[data-collapsed]')?.getBoundingClientRect().right === 768)
  // T26.14: the bar above the pages grows at 768 px; the reading point follows it in the next frame, so scroll after that frame.
  await frameDrawn(p)
  await p.locator('.pages').evaluate(el => { el.scrollTop += el.querySelectorAll('.page')[1].getBoundingClientRect().top - el.getBoundingClientRect().top - 24 })
  await openFoil(p)
  await p.waitForFunction(() => { const panel = document.querySelector('#foil-panel'); return panel.getBoundingClientRect().width > 200 && !panel.getAnimations({ subtree: true }).length })
  const geometry = await p.evaluate(() => {
    const pages = document.querySelector('.pages'), view = pages.getBoundingClientRect()
    return { panel: document.querySelector('#foil-panel').getBoundingClientRect().left, page: document.querySelectorAll('.pages .page')[1].getBoundingClientRect(),
      top: view.top, scroll: pages.scrollWidth - pages.clientWidth }
  })
  assert.ok(geometry.page.right <= geometry.panel, `The open panel leaves the page whole ${JSON.stringify(geometry)}`)
  assert.ok(geometry.scroll <= 0, 'No sideways scrolling after opening the panel')
  assert.ok(Math.abs(geometry.page.top - geometry.top - 24) <= 2, `The reading place stays ${JSON.stringify(geometry)}`)
  assert.deepEqual(errors, [])
  console.log('Foil smoke passed')
} finally {
  await browser.close()
}
})
