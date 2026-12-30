// On a phone only the button under the finger answers, and an opened menu lies above everything of the page:
// - The start page's drop area is no target of its own on touch (Chrome lights up the outermost pointer area, so „Mit der Kamera
//   scannen“ seemed pressed along with „PDF öffnen“).
// - The bar of a chosen object and the notes stay under the file menu's sheet and its scrim.
// - „Ohne Tresor weiter“ after „Auf diesem Gerät merken“ is a choice: the signature is set, nothing is called a failure.
// - Menus show their contents whole: symbols inside the popover, readable labels, „Sensible Daten finden“ within its dialog.
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chooseTool, collectErrors, pageReady, pdfInput, rememberSignature, setSignature, signatureDialog, signatureObjects, signatureSurface, topBar, vaultDialog } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

const input = async () => {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText('Vermietet wird die Wohnung im zweiten Obergeschoss links.', { x: 70, y: 760, size: 11, font })
  return { name: 'vertrag.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }
}
/** Whether the box of every `inner` lies within the box of `outer`. */
const within = (page, outer, inner) => page.locator(outer).evaluate((el, inner) => {
  const o = el.getBoundingClientRect()
  return [...el.querySelectorAll(inner)].every(part => { const r = part.getBoundingClientRect(); return r.left >= o.left && r.right <= o.right })
}, inner)

test('start and sheets on a phone', async ({ launchBrowser, baseURL, artifactDir }) => {
  const browser = await launchBrowser(), errors = []
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, vault: false })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(baseURL)
  await page.locator('.start[data-vault="none"]').waitFor()

  assert.notEqual(await page.locator('.drop').evaluate(el => getComputedStyle(el).cursor), 'pointer', 'the area around the buttons is no target')
  assert.equal(await page.locator('.drop').evaluate(el => getComputedStyle(el).pointerEvents), 'none')
  const open = await page.getByRole('button', { name: 'PDF öffnen', exact: true }).boundingBox()
  await Promise.all([page.waitForEvent('filechooser'), page.touchscreen.tap(open.x + open.width / 2, open.y + open.height / 2)])
  assert.equal(await page.locator('.scan-dialog').count(), 0, 'only „PDF öffnen“ was pressed')

  await pdfInput(page).setInputFiles(await input())
  await pageReady(page)
  await page.locator('[data-command="sign"]').first().click()
  await signatureDialog(page).waitFor()
  const pad = await signatureSurface(page).boundingBox()
  await page.mouse.move(pad.x + 40, pad.y + 60)
  await page.mouse.down()
  await page.mouse.move(pad.x + 160, pad.y + 100, { steps: 6 })
  await page.mouse.up()
  await rememberSignature(page).check()
  await setSignature(page).click()
  await vaultDialog(page).getByRole('button', { name: 'Ohne Tresor weiter', exact: true }).click()
  const sheet = await page.locator('.pages .page').first().boundingBox()
  await page.touchscreen.tap(sheet.x + sheet.width / 2, sheet.y + 120)
  await signatureObjects(page).first().waitFor()
  assert.equal(await page.locator('.signature-memory-problem').count(), 0, 'declined, not failed')

  const bar = page.locator('.floating-bar').first()
  await bar.waitFor()
  const at = await bar.boundingBox()
  const hit = () => page.evaluate(({ x, y, width, height }) => !!document.elementFromPoint(x + width / 2, y + height / 2)?.closest('.floating-bar'), at)
  assert.equal(await hit(), true, 'the bar answers')
  await topBar(page).locator('.bar-file').click()
  await page.getByRole('menu', { name: 'Datei' }).waitFor()
  assert.equal(await hit(), false, 'under the open menu it does not')
  assert.match(await page.getByRole('menu', { name: 'Datei' }).innerText(), /Beim ersten Mal richtest du dafür den Tresor ein/)
  await page.screenshot({ path: `${artifactDir}/dateimenue-ueber-leiste.png` })
  await page.keyboard.press('Escape')

  await chooseTool(page, 'Schwärzen')
  await page.locator('.redaction-find-toggle').click()
  await page.getByRole('button', { name: 'Sensible Daten finden …' }).click()
  await page.locator('.sensitive-dialog').waitFor()
  assert.equal(await within(page, '.sensitive-dialog', 'select, input, button'), true, 'nothing reaches over the edge of the dialog')
  await context.close()

  const wide = await browser.newPage({ viewport: { width: 1280, height: 800 }, vault: false })
  collectErrors(wide, errors)
  await wide.goto(baseURL)
  await pdfInput(wide).setInputFiles(await input())
  await pageReady(wide)
  const more = async name => { await topBar(wide).getByRole('button', { name: 'Mehr', exact: true }).click(); await wide.getByRole('menuitem', { name }).first().click() }
  await more(/^Symbol/)
  assert.equal(await within(wide, '.symbol-popover', 'button'), true, 'every symbol stands on the menu')
  await wide.keyboard.press('Escape')
  await more(/^Stempel/)
  const [label, chosen] = await wide.locator('.stamp-popover').evaluate(el => [getComputedStyle(el.querySelector('.stamp-date')).color, getComputedStyle(el.querySelector(':scope > button')).color])
  assert.equal(label, chosen, 'the date label has the ink of the menu, not of the dark bar')
  await wide.getByRole('button', { name: 'Eigener Stempel …', exact: true }).click()
  assert.ok((await wide.locator('.stamp-colors button').evaluateAll(all => all.map(el => el.getBoundingClientRect())).then(boxes => boxes.every(b => Math.abs(b.width - b.height) < 1))), 'the colours are round')
  await wide.keyboard.press('Escape')
  for (const width of [660, 768, 1024, 1280, 1440]) {
    await wide.setViewportSize({ width, height: 800 })
    for (const name of [/^Symbol/, /^Stempel/]) {
      await more(name)
      const menu = await wide.locator('.symbol-popover').boundingBox()
      assert.ok(menu.x >= 0 && menu.x + menu.width <= width, `${name} stays on screen at ${width} (${menu.x} + ${menu.width})`)
      await wide.keyboard.press('Escape')
    }
  }
  assert.deepEqual(errors, [])
  await browser.close()
})
