// T27.5: every input, text area and select the app shows has an edge of at least 3:1 to its own fill and to the surface
// around it (WCAG 1.4.11), light and dark: text box bar, redaction bar, search, comment, help search, export, signature pad,
// and the rarer ones: text recognition, page numbers, the angle of an image and of a shape, the password of a protected PDF.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chooseTool, clickExport, collectErrors, exportDialog, fileMenu, openShapeMore, pageReady, pdfInput, SIGN_BUTTON, signatureDialog, topBar, transitionsDone } from './browser-helper.mjs'
import { PNG_DATA_URL } from '../tests/imageFixtures.js'
import { test } from './smoke-fixtures.mjs'

test('field-edge', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://localhost:5199'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/field-edge-smoke'
mkdirSync(artifacts, { recursive: true })

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
doc.addPage([595, 842]).drawText('Die Kaution beträgt drei Monatsmieten.', { x: 60, y: 700, size: 12, font })
const pdf = Buffer.from(await doc.save())
const encrypted = Buffer.from(JSON.parse(readFileSync(new URL('../tests/pdfEncryptionFixtures.json', import.meta.url), 'utf8')).pdfs.aes256, 'base64')
const picture = { name: 'bild.png', mimeType: 'image/png', buffer: Buffer.from(PNG_DATA_URL.split(',')[1], 'base64') }

/** Fields on screen with the contrast of their edge to their fill and to what surrounds them; text on the page itself
 *  (a text box, a form field of the PDF, the hidden input of „Text ändern“) is the document, not a control. */
const fields = page => page.evaluate(() => {
  const rgba = value => { const [r, g, b, a = 1] = value.match(/[\d.]+/g).map(Number); return [r, g, b, a] }
  const over = ([r, g, b, a], [R, G, B]) => [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a), 1]
  const ground = element => {
    const layers = []
    for (let node = element; node; node = node.parentElement) {
      const color = rgba(getComputedStyle(node).backgroundColor)
      if (color[3] > 0) { layers.push(color); if (color[3] === 1) break }
    }
    return layers.reverse().reduce((below, layer) => over(layer, below), [255, 255, 255, 1])
  }
  const lum = ([r, g, b]) => [r, g, b].map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0)
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
  const onPage = '.textbox, .native-widget, .source-inline-input, .page canvas'
  return [...document.querySelectorAll('input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=hidden]), select, textarea')]
    .filter(field => field.getClientRects().length && field.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !field.closest(onPage))
    .map(field => {
      const style = getComputedStyle(field), fill = ground(field), around = ground(field.parentElement)
      const edge = over(rgba(style.borderTopColor), fill)
      const name = field.getAttribute('aria-label') || field.labels?.[0]?.textContent.trim() || field.id || field.className
      return { name: `${field.tagName.toLowerCase()} „${name.slice(0, 40)}“`, width: parseFloat(style.borderTopWidth), fill: ratio(edge, fill), around: ratio(edge, around), focused: field === document.activeElement }
    })
})

const browser = await launchBrowser()
const errors = []
const seen = new Set()
/** Where at least one field was measured: a dialog that shows none would pass unseen. */
const measured = new Set()
try {
  for (const scheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme })
    const page = await context.newPage()
    collectErrors(page, errors)
    await page.goto(base)
    await pdfInput(page).setInputFiles({ name: 'mietvertrag.pdf', mimeType: 'application/pdf', buffer: pdf })
    await pageReady(page)
    const sheet = page.locator('.pages .page').first()
    const failing = []
    async function check(where) {
      await transitionsDone(page)
      await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity))
      for (const field of await fields(page)) {
        seen.add(field.name); measured.add(where)
        if (field.width < 1) failing.push(`${where}: ${field.name} has no edge`)
        else if (Math.min(field.fill, field.around) + 1e-6 < 3) failing.push(`${where}: ${field.name} ${field.fill.toFixed(2)}:1 to its fill, ${field.around.toFixed(2)}:1 around`)
      }
      await page.screenshot({ path: join(artifacts, `${where}-${scheme}.png`) })
    }

    await chooseTool(page, 'Ausfüllen')
    await sheet.click({ position: { x: 120, y: 300 } })
    await page.locator('.textbox textarea').first().waitFor()
    await page.keyboard.type('Lena')
    await page.locator('.minibar select').first().waitFor()
    await check('textbar')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    await chooseTool(page, 'Schwärzen')
    await page.locator('.redaction-bar').waitFor()
    await check('redaction')
    await page.keyboard.press('Escape')

    await page.keyboard.press('Control+f')
    await page.getByRole('textbox', { name: 'Suchtext', exact: true }).waitFor()
    await check('search')
    await page.keyboard.press('Escape')

    await chooseTool(page, 'Kommentieren')
    await sheet.click({ position: { x: 300, y: 500 } })
    await page.getByRole('textbox', { name: 'Kommentartext', exact: true }).waitFor()
    // Measured with the focus inside: a focused field may show the accent instead, which passes too.
    await check('comment')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    await topBar(page).getByRole('button', { name: 'Mehr', exact: true }).click()
    await page.getByRole('menu', { name: 'Weitere Werkzeuge' }).getByRole('menuitem', { name: 'Hilfe', exact: true }).click()
    await page.locator('#help-panel').waitFor()
    await check('help')
    await page.keyboard.press('Escape')
    await page.locator('#help-panel').waitFor({ state: 'detached' })

    await topBar(page).getByRole('button', SIGN_BUTTON).click()
    await signatureDialog(page).getByRole('tab', { name: 'Tippen' }).click()
    await check('signature')
    await page.keyboard.press('Escape')
    await signatureDialog(page).waitFor({ state: 'detached' })

    await clickExport(page)
    await exportDialog(page).waitFor()
    await check('export')
    await page.keyboard.press('Escape')
    await exportDialog(page).waitFor({ state: 'detached' })

    await chooseTool(page, 'Text erkennen')
    const ocr = page.getByRole('dialog', { name: 'Text erkennen', exact: true })
    await ocr.getByRole('button', { name: 'Erkennung starten', exact: true }).waitFor()
    await check('ocr')
    await page.keyboard.press('Escape')
    await ocr.waitFor({ state: 'detached' })

    await fileMenu(page, 'Seitenzahlen, Kopf- und Fußzeile …')
    const labels = page.getByRole('dialog', { name: 'Seitenzahlen, Kopf- und Fußzeile', exact: true })
    await labels.waitFor()
    await check('labels')
    await page.keyboard.press('Escape')
    await labels.waitFor({ state: 'detached' })

    await page.locator('input[accept="image/png,image/jpeg"]').setInputFiles(picture)
    await page.getByRole('spinbutton', { name: 'Winkel in Grad', exact: true }).waitFor()
    await check('image-angle')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    await chooseTool(page, 'Rechteck')
    const area = await sheet.boundingBox()
    await page.mouse.move(area.x + 200, area.y + 600); await page.mouse.down()
    await page.mouse.move(area.x + 300, area.y + 660, { steps: 5 }); await page.mouse.up()
    await (await openShapeMore(page)).getByRole('textbox', { name: 'Formwinkel in Grad', exact: true }).waitFor()
    await check('shape-angle')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    await pdfInput(page).setInputFiles({ name: 'geschuetzt.pdf', mimeType: 'application/pdf', buffer: encrypted })
    await page.getByLabel('PDF-Passwort', { exact: true }).waitFor()
    await check('password')
    await page.keyboard.press('Escape')

    assert.deepEqual(failing, [], `${scheme}: every field edge is at least 3:1`)
    await context.close()
  }
  for (const expected of ['input „Dateiname“', 'input „Suchtext“', 'textarea „Kommentartext“', 'input „In der Hilfe suchen“'])
    assert.ok([...seen].some(name => name.startsWith(expected)), `measured ${expected} (${[...seen].join(', ')})`)
  assert.ok([...seen].some(name => name.startsWith('select')), 'measured selects too')
  for (const where of ['ocr', 'labels', 'image-angle', 'shape-angle', 'password']) assert.ok(measured.has(where), `measured the fields of ${where} (${[...measured].join(', ')})`)
  assert.deepEqual(errors, [])
  console.log(`PASS field-edge: ${seen.size} fields at 3:1 or more to fill and surface, light and dark (${[...seen].join(', ')})`)
} finally {
  await browser.close()
}
})
