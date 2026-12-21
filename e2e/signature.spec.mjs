// Unterschreiben (T22.5): the signature pad (draw or type), remembering it in this browser, setting it by click or Enter,
// setting the remembered one again after a reload, deleting it, an honest message when saving fails, the phone sheet and the export.
import { PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  clickExport, collectErrors, draftEntry, openDrafts, pageReady, pdfInput, PHONE_TABS, tabBar, topBar,
  SIGN_BUTTON, signatureDialog, signatureSurface, SIGNATURE_DB, signatureMenu, signatureObjects, rememberSignature, setSignature, deleteSignatureDialog, withSingleKeys,
} from './browser-helper.mjs'
import { confirmDefaultExport } from './export-smoke-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('signature', async ({ launchBrowser, baseURL }) => {
const artifactDir = process.env.SMOKE_ARTIFACT_DIR ?? mkdtempSync(join(tmpdir(), 'pdf-editor-signature-'))
mkdirSync(artifactDir, { recursive: true })
const baseUrl = baseURL ?? 'http://localhost:5199'
const browser = await launchBrowser()
const errors = []
const near = (actual, expected, tolerance, message) => assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}`)
const focused = (page, locator) => locator.evaluate(el => el === document.activeElement)
async function expectFocus(page, locator, message) {
  for (let tries = 0; tries < 20 && !(await focused(page, locator).catch(() => false)); tries++) await page.waitForTimeout(50)
  assert.ok(await focused(page, locator).catch(() => false), message)
}
/** Writes a short signature on the pad with pointer events. */
async function drawOnPad(page) {
  const box = await signatureSurface(page).boundingBox()
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.6)
  await page.mouse.down()
  for (let step = 1; step <= 24; step++)
    await page.mouse.move(box.x + box.width * (0.15 + step * 0.025), box.y + box.height * (0.6 - Math.sin(step / 3) * 0.25))
  await page.mouse.up()
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.35)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.75, { steps: 6 })
  await page.mouse.up()
}
function contents(doc) {
  const value = doc.getPage(0).node.Contents()
  return (value instanceof PDFArray ? value.asArray() : [value])
    .map(ref => new TextDecoder().decode(decodePDFRawStream(doc.context.lookup(ref, PDFRawStream)).decode())).join('\n')
}

try {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText('Vertrag – bitte unten unterschreiben.', { x: 50, y: 760, size: 12, font })
  const pdf = Buffer.from(await doc.save())

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  await withSingleKeys(context)
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(baseUrl)
  await page.evaluate(name => new Promise(resolve => { const request = indexedDB.deleteDatabase(name); request.onsuccess = request.onerror = request.onblocked = () => resolve() }), SIGNATURE_DB)
  await page.reload()
  await pdfInput(page).setInputFiles({ name: 'unterschrift.pdf', mimeType: 'application/pdf', buffer: pdf })
  await pageReady(page)
  // T23.7: a second tab of the same browser, open before anything is remembered.
  const other = await context.newPage()
  await other.goto(baseUrl)
  await pdfInput(other).setInputFiles({ name: 'zweiter-tab.pdf', mimeType: 'application/pdf', buffer: pdf })
  await pageReady(other)
  const otherSign = topBar(other).getByRole('button', SIGN_BUTTON)
  assert.equal(await otherSign.getAttribute('aria-haspopup'), 'dialog')
  await page.bringToFront()

  // Without a remembered signature, „Unterschreiben“ opens the pad straight away.
  const sign = topBar(page).getByRole('button', SIGN_BUTTON)
  assert.equal(await sign.getAttribute('aria-haspopup'), 'dialog')
  await sign.click()
  const dialog = signatureDialog(page)
  await dialog.waitFor()
  assert.equal(await rememberSignature(page).isChecked(), false, 'Remembering is off until chosen')
  assert.match(await dialog.textContent(), /Verschlüsselt im Tresor dieses Browsers, wie zuletzt bearbeitete PDFs/)
  assert.equal(await dialog.getByRole('radio', { name: 'Dunkelblau' }).isChecked(), true, 'Dark blue ink first')
  // Setzen before anything is drawn says why instead of doing nothing.
  await setSignature(page).click({ force: true })
  await dialog.getByText('Erst auf der Fläche unterschreiben.').first().waitFor()
  // T23.7: the hint stays while the pointer rests on the button, and goes when it moves away.
  const lockHint = dialog.locator('.lock-hint[data-visible]')
  await lockHint.waitFor()
  await page.waitForTimeout(4500)
  assert.equal(await lockHint.count(), 1, 'the hint stays past 4 s while the pointer is on the button')
  await page.mouse.move(5, 5)
  await lockHint.waitFor({ state: 'detached' })
  // From the keyboard it stays while the button has focus; Esc closes the hint and leaves the dialog open.
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await lockHint.waitFor()
  await page.waitForTimeout(4500)
  assert.equal(await lockHint.count(), 1, 'the hint stays past 4 s while the button has keyboard focus')
  await page.keyboard.press('Escape')
  await lockHint.waitFor({ state: 'detached' })
  assert.ok(await dialog.isVisible(), 'Esc closed only the hint')
  await drawOnPad(page)
  assert.equal(await signatureSurface(page).locator('path').count(), 2, 'Two strokes on the pad')
  await dialog.getByRole('button', { name: 'Löschen', exact: true }).click()
  assert.equal(await signatureSurface(page).locator('path').count(), 0, '„Löschen“ empties the pad')
  await drawOnPad(page)
  await rememberSignature(page).check()
  await setSignature(page).click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal(await sign.getAttribute('aria-pressed'), 'true', 'The signature is ready to be set')
  await other.waitForFunction(() => document.querySelector('.toolbar [data-command="sign"]')?.getAttribute('aria-haspopup') === 'menu')

  // A click on the page sets it near the pointer, as one object, one undoable step.
  const sheet = await page.locator('.pages .page').first().boundingBox()
  await page.mouse.click(sheet.x + 300, sheet.y + 500)
  const placed = signatureObjects(page)
  await placed.first().waitFor()
  assert.equal(await placed.count(), 1)
  const box = await placed.first().boundingBox()
  near(box.x + box.width / 2, sheet.x + 300, 4, 'centred on the click (x)')
  near(box.y + box.height / 2, sheet.y + 500, 4, 'centred on the click (y)')
  assert.equal(await sign.getAttribute('aria-pressed'), 'false', 'After setting, back to selecting')
  await expectFocus(page, placed.first(), 'The new signature takes the focus')
  assert.ok(await placed.first().locator('path[stroke="#1f3c8a"]').count(), 'drawn in dark blue')
  // Bigger by keyboard: the corner grip keeps the proportions.
  const corner = placed.first().getByRole('button', { name: 'Unterschrift skalieren: unten rechts', exact: true })
  await corner.focus()
  for (let step = 0; step < 10; step++) await page.keyboard.press('Shift+ArrowRight')
  const grown = await placed.first().boundingBox()
  assert.ok(grown.width > box.width + 20, 'wider by keyboard')
  near(grown.width / grown.height, box.width / box.height, 0.05, 'proportions kept')
  await placed.first().focus()
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  assert.equal(await placed.count(), 0, 'Undo removes the signature')
  await page.keyboard.press('Control+y')
  assert.equal(await placed.count(), 1, 'Redo brings it back')
  await page.getByRole('button', { name: /^Auf der Folie:/ }).first().click().catch(() => {})
  assert.ok(await page.locator('#foil-panel .foil-item[data-kind="signature"]').filter({ hasText: 'Unterschrift' }).count(), 'Listed on the foil as „Unterschrift“')

  // Reload: the draft keeps the placed one, the browser remembers the signature for a new one.
  await page.waitForTimeout(1200)
  await page.reload()
  await openDrafts(page)
  await draftEntry(page, /^unterschrift\.pdf/).click()
  await pageReady(page)
  await placed.first().waitFor()
  await topBar(page).getByRole('button', SIGN_BUTTON).click()
  const menu = signatureMenu(page)
  await menu.waitFor()
  assert.equal(await topBar(page).getByRole('button', SIGN_BUTTON).getAttribute('aria-haspopup'), 'menu')
  assert.deepEqual(await menu.getByRole('menuitem').allTextContents(), ['Gespeicherte Unterschrift setzen', 'Neue Unterschrift', 'Gespeicherte Unterschrift löschen …'])
  assert.equal(await menu.locator('.signature-preview path').count(), 1, 'The menu shows the remembered signature')
  await menu.getByRole('menuitem', { name: 'Gespeicherte Unterschrift setzen' }).click()
  // Enter: into the middle of the visible page.
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelectorAll('.shape-overlay[aria-label="Unterschrift"]').length === 2)

  // Deleting the remembered one asks first; placed signatures stay.
  await topBar(page).getByRole('button', SIGN_BUTTON).click()
  await menu.getByRole('menuitem', { name: 'Gespeicherte Unterschrift löschen …' }).click()
  await deleteSignatureDialog(page).getByRole('button', { name: 'Unterschrift löschen', exact: true }).click()
  await deleteSignatureDialog(page).waitFor({ state: 'detached' })
  assert.equal(await placed.count(), 2, 'Placed signatures stay in the document')
  await other.waitForFunction(() => document.querySelector('.toolbar [data-command="sign"]')?.getAttribute('aria-haspopup') === 'dialog')
  await other.close()

  // Keyboard only: „Tippen“, the name, Enter sets it ready, Enter on „Unterschreiben“ places it.
  await topBar(page).getByRole('button', SIGN_BUTTON).focus()
  await page.keyboard.press('u')
  await dialog.waitFor()
  assert.equal(await menu.count(), 0, 'Nothing remembered any more: straight to the pad')
  await expectFocus(page, dialog.getByRole('tab', { name: 'Zeichnen' }), 'The pad starts on its first tab')
  await page.keyboard.press('ArrowRight')
  assert.equal(await dialog.getByRole('tab', { name: 'Tippen' }).getAttribute('aria-selected'), 'true')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Erika Mustermann')
  await dialog.getByText('Erika Mustermann', { exact: true }).waitFor()
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'detached' })
  await expectFocus(page, topBar(page).getByRole('button', SIGN_BUTTON), 'Back on „Unterschreiben“')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelectorAll('.shape-overlay[aria-label="Unterschrift"]').length === 3)
  assert.equal(await page.locator('.shape-overlay[aria-label="Unterschrift"] path[fill="#1f3c8a"]').count(), 1, 'The typed name is a filled outline')
  // Unknown characters are refused with a reason.
  await page.keyboard.press('Escape')
  await topBar(page).getByRole('button', SIGN_BUTTON).click()
  const drawnBox = await dialog.boundingBox()
  await dialog.getByRole('tab', { name: 'Tippen' }).click()
  // T25.5: letters typed at machine speed right after the click all reach the name (no focus a frame later).
  await page.keyboard.type('Lena', { delay: 0 })
  assert.equal(await dialog.getByRole('textbox', { name: 'Name' }).inputValue(), 'Lena', 'No first letters lost after „Tippen“')
  // T24.7: a click on „Tippen“ goes on to the name, and the dialog keeps its height and place.
  await expectFocus(page, dialog.getByRole('textbox', { name: 'Name' }), 'A click on „Tippen“ goes to the name')
  const typedBox = await dialog.boundingBox()
  assert.ok(Math.abs(typedBox.height - drawnBox.height) <= 1 && Math.abs(typedBox.y - drawnBox.y) <= 1, `The dialog keeps its height: ${drawnBox.height} → ${typedBox.height}`)
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Łukasz 日')
  await setSignature(page).click()
  // „Ł“ comes from Caveat's Latin Extended part; only a character no part has is refused.
  await dialog.getByRole('alert').filter({ hasText: /Diese Zeichen gibt es in der Schreibschrift nicht: 日\./ }).waitFor()
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.screenshot({ path: join(artifactDir, 'signature-placed.png') })

  // The export holds the signatures as vector paths in their ink.
  await clickExport(page)
  const downloadEvent = page.waitForEvent('download')
  await confirmDefaultExport(page)
  const download = await downloadEvent
  const file = join(artifactDir, 'signature-export.pdf')
  await download.saveAs(file)
  const { readFileSync } = await import('node:fs')
  const stream = contents(await PDFDocument.load(readFileSync(file)))
  assert.match(stream, /0\.12\d* 0\.23\d* 0\.54\d* RG/, 'drawn signature stroked in dark blue')
  assert.match(stream, /0\.12\d* 0\.23\d* 0\.54\d* rg/, 'typed signature filled in dark blue')
  console.log('PASS Zeichnen, Merken, Setzen per Klick und Enter, Neu laden, gespeicherte setzen, Löschen, Tippen + Enter, Export')
  await context.close()

  // A browser that refuses to save: the signature is still set, and the message says it was not saved.
  const refusing = await browser.newContext({ viewport: { width: 1280, height: 860 } })
  await refusing.addInitScript(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'items' && args[1] === 'signature') throw new DOMException('Speicher voll', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  const refused = await refusing.newPage()
  collectErrors(refused, errors)
  await refused.goto(baseUrl)
  await pdfInput(refused).setInputFiles({ name: 'voll.pdf', mimeType: 'application/pdf', buffer: pdf })
  await pageReady(refused)
  await topBar(refused).getByRole('button', SIGN_BUTTON).click()
  await drawOnPad(refused)
  await rememberSignature(refused).check()
  await setSignature(refused).click()
  await refused.getByRole('alert').filter({ hasText: 'wurde aber nicht gespeichert' }).waitFor()
  await refused.keyboard.press('Enter')
  await signatureObjects(refused).first().waitFor()
  await refused.getByRole('button', { name: 'Verstanden', exact: true }).click()
  await topBar(refused).getByRole('button', SIGN_BUTTON).click()
  await signatureDialog(refused).waitFor()
  assert.equal(await signatureMenu(refused).count(), 0, 'Nothing was remembered')
  console.log('PASS Speichern abgelehnt: gesetzt und ehrlich gemeldet')
  await refusing.close()

  // Phone: „Unterschreiben“ in the tab bar opens the pad as a full sheet; drawing with the finger works there too.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const small = await phone.newPage()
  collectErrors(small, errors)
  await small.goto(baseUrl)
  await pdfInput(small).setInputFiles({ name: 'handy.pdf', mimeType: 'application/pdf', buffer: pdf })
  await pageReady(small)
  await small.waitForFunction(() => getComputedStyle(document.querySelector('.bar-tasks')).position === 'fixed')
  assert.ok(PHONE_TABS.includes('Signieren'), 'the phone tab shows „Signieren“')
  await tabBar(small).getByRole('button', SIGN_BUTTON).tap()
  const sheet390 = await signatureDialog(small).boundingBox()
  near(sheet390.width, 390, 1, 'a full-width sheet')
  const surface = await signatureSurface(small).boundingBox()
  assert.ok(surface.width > 300, 'the pad takes the width')
  const cdp = await phone.newCDPSession(small)
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })
  await touch('touchStart', surface.x + 40, surface.y + surface.height * 0.6)
  for (let step = 1; step <= 10; step++) { await touch('touchMove', surface.x + 40 + step * 22, surface.y + surface.height * (0.6 - (step % 3) * 0.1)); await small.waitForTimeout(16) }
  // The finger rests before it lifts. Lifted in full motion, Chrome starts a fling, and the next tap only stops it (no click).
  await small.waitForTimeout(150)
  await touch('touchEnd')
  assert.equal(await signatureSurface(small).locator('path').count(), 1, 'A finger draws on the pad')
  assert.equal(await signatureDialog(small).getAttribute('data-state'), 'drawn')
  const set390 = await setSignature(small).boundingBox()
  assert.ok(set390.y + set390.height <= 844, '„Setzen“ is reachable')
  await small.screenshot({ path: join(artifactDir, 'signature-phone.png') })
  await setSignature(small).tap()
  await signatureDialog(small).waitFor({ state: 'detached' })
  const phonePage = await small.locator('.pages .page').first().boundingBox()
  await small.mouse.click(phonePage.x + phonePage.width / 2, phonePage.y + 120)
  await signatureObjects(small).first().waitFor()
  await phone.close()
  console.log('PASS Handy: volles Sheet, Finger zeichnet, Setzen erreichbar')

  assert.deepEqual(errors, [], 'no runtime errors')
} finally {
  await browser.close()
}
})
