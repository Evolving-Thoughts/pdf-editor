// Small things of the surface that once went wrong: „Mehr“ past the lower edge, stale words after redacting, ✓/✕ of suggested
// fields over each other on touch, and a missing character that left only „Verwerfen“.
import { chooseTool, collectErrors, confirmRedaction, pageReady, pdfInput, redactAllHitsButton, sourceWay, transitionsDone } from './browser-helper.mjs'
import { openInline, setInlineText } from './source-inline-helper.mjs'
import { twoSubsetsPdf } from '../scripts/fixtures/two-subsets.mjs'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

const pdf = (name, bytes) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) })

async function letter() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < 2; i++) doc.addPage([595, 842]).drawText('Vertrag mit Lena Hoffmann', { x: 60, y: 760, size: 14, font })
  return doc.save()
}

test('menu, search note and start page', async ({ launchBrowser, baseURL, artifactDir: out }) => {
  const browser = await launchBrowser(), errors = []
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, vault: false })
  collectErrors(p, errors)
  await p.goto(baseURL)
  // One leading button; scanning stands beside it. Nothing speaks of the vault before it is needed.
  const fill = name => p.locator('.start').getByRole('button', { name, exact: true }).evaluate(button => getComputedStyle(button).backgroundColor)
  const lead = await fill('PDF öffnen')
  assert.notEqual(await fill('Mit der Kamera scannen'), lead)
  await p.locator('.start[data-vault="none"]').waitFor()
  assert.doesNotMatch(await p.locator('.start').innerText(), /Tresor/)
  await p.screenshot({ path: join(out, 'start.png') })

  await pdfInput(p).setInputFiles(pdf('vertrag.pdf', await letter()))
  await pageReady(p)
  for (const [width, height] of [[1280, 800], [1366, 640], [1024, 700], [1500, 800], [1500, 1000], [800, 420]]) {
    await p.setViewportSize({ width, height })
    await p.getByRole('button', { name: 'Mehr', exact: true }).click()
    const menu = p.getByRole('menu', { name: 'Weitere Werkzeuge', exact: true })
    await menu.waitFor()
    await transitionsDone(p)
    const box = await menu.boundingBox()
    assert.ok(box.y + box.height <= height && box.x >= 0 && box.x + box.width <= width, `„Mehr“ bleibt bei ${width}×${height} im Fenster: ${JSON.stringify(box)}`)
    assert.ok(await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight), `bei ${width}×${height} scrollt die Seite nicht`)
    if (height >= 640) await assertInside(menu.getByRole('menuitem', { name: /^Hilfe/ }), box)
    await p.screenshot({ path: join(out, `mehr-${width}x${height}.png`) })
    await p.keyboard.press('Escape')
  }

  await p.setViewportSize({ width: 1280, height: 800 })
  await p.keyboard.press('Control+f')
  await p.getByRole('textbox', { name: 'Suchtext' }).fill('Lena Hoffmann')
  await redactAllHitsButton(p).click()
  const note = p.locator('.search-done')
  assert.match(await note.innerText(), /^2 Bereiche zum Schwärzen vorgemerkt/)
  await p.getByRole('button', { name: 'Schwärzung anwenden …' }).click()
  await confirmRedaction(p)
  await p.locator('.page-rail, nav').getByText('geschwärzt').first().waitFor()
  assert.equal(await note.innerText(), '')
  assert.deepEqual(errors, [])
})

async function assertInside(item, box) {
  const own = await item.boundingBox()
  assert.ok(own && own.y >= box.y && own.y + own.height <= box.y + box.height, `der letzte Eintrag ist zu sehen: ${JSON.stringify(own)}`)
}

test('suggested fields on touch', async ({ launchBrowser, baseURL, artifactDir: out }) => {
  const doc = await PDFDocument.create(), page = doc.addPage([595, 842]), font = await doc.embedFont(StandardFonts.Helvetica)
  const row = (name, y) => { page.drawText(name, { x: 60, y, size: 11, font }); page.drawLine({ start: { x: 85 + name.length * 5, y: y - 2 }, end: { x: 330, y: y - 2 }, thickness: 0.8, color: rgb(0, 0, 0) }) }
  row('Vorname', 700); row('Nachname', 676); row('Ort', 400)
  const browser = await launchBrowser(), errors = []
  const p = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true })
  collectErrors(p, errors)
  await p.goto(baseURL)
  await pdfInput(p).setInputFiles(pdf('formular.pdf', await doc.save()))
  await p.locator('.field-suggestion').nth(2).waitFor()
  const actions = name => p.locator('.field-suggestion', { has: p.getByRole('textbox', { name: `Vorgeschlagenes Feld: ${name}` }) }).locator('.field-suggestion-actions')
  const opacity = name => actions(name).evaluate(element => getComputedStyle(element).opacity)
  await transitionsDone(p)
  assert.deepEqual([await opacity('Vorname'), await opacity('Nachname'), await opacity('Ort')], ['0', '0', '1'])
  await p.screenshot({ path: join(out, 'vorschlaege-touch.png') })
  await p.getByRole('textbox', { name: 'Vorgeschlagenes Feld: Nachname' }).tap()
  await transitionsDone(p)
  assert.deepEqual([await opacity('Vorname'), await opacity('Nachname')], ['0', '1'])
  await p.getByRole('button', { name: 'Vorschlag „Nachname“ verwerfen' }).tap()
  assert.equal(await p.locator('.field-suggestion').count(), 2)
  // Alone now: its buttons are there without a tap.
  await transitionsDone(p)
  assert.equal(await opacity('Vorname'), '1')
  assert.deepEqual(errors, [])
})

test('a character the typeface lacks leaves a way: the text as a textbox', async ({ launchBrowser, baseURL, artifactDir: out }) => {
  const browser = await launchBrowser(), errors = []
  const p = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  collectErrors(p, errors)
  await p.goto(baseURL)
  await pdfInput(p).setInputFiles(pdf('zwei-teilmengen.pdf', await twoSubsetsPdf()))
  await pageReady(p)
  await chooseTool(p, 'Text ändern')
  await openInline(p, 'Strasse')
  await setInlineText(p, 'Die Straße von Xaver ist lang.')
  await sourceWay(p, 'Als Textfeld darüberlegen').waitFor()
  await p.screenshot({ path: join(out, 'zeichen-fehlt.png') })
  await sourceWay(p, 'Als Textfeld darüberlegen').click()
  // Nothing is left open: „Text ändern“ ends without asking, and the textbox carries the whole text.
  await p.locator('.source-correction').waitFor({ state: 'detached' })
  const box = p.locator('.pages').getByRole('textbox', { name: 'Textfeld-Inhalt', exact: true })
  await box.waitFor()
  assert.equal((await box.evaluate(element => element.value ?? element.innerText)).trim(), 'Die Straße von Xaver ist lang.')
  await p.screenshot({ path: join(out, 'zeichen-als-textfeld.png') })
  assert.deepEqual(errors, [])
})
