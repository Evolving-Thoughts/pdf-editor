// qa: dev-server (test hooks, /src modules or page.route)
// T39.10: scanning with a camera that is played by the test (a canvas stream with a sheet seen at a slant), and the picture file
// for a browser without camera permission. Edges found, a corner moved by key, two pages as a new PDF with text recognition
// offered for exactly them; a photo inserted behind page 1 in one undo step; „Gerade rücken“ in the page manager with undo.
// Runs in Chromium and in WebKit (add it to WEBKIT in playwright.config.ts).
import { collectErrors, fileMenu, pageReady, togglePages } from './browser-helper.mjs'
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { test } from './smoke-fixtures.mjs'

test('scan', async ({ launchBrowser, baseURL, browserName }) => {
const url = baseURL ?? 'http://localhost:5191'

/** Draws a sheet with a frame and lines of text, its corners at a slant, on a dark textured table. Runs in the page. */
const DRAW_SHEET = `window.__drawSheet = (canvas, corners) => {
  const g = canvas.getContext('2d'), w = canvas.width, h = canvas.height
  g.fillStyle = '#4a3b30'; g.fillRect(0, 0, w, h)
  for (let i = 0; i < 400; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.08)'; g.fillRect((i * 97) % w, (i * 53) % h, 9, 3) }
  const at = (u, v) => {
    const [a, b, c, d] = corners
    const top = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], bottom = [d[0] + (c[0] - d[0]) * u, d[1] + (c[1] - d[1]) * u]
    return [top[0] + (bottom[0] - top[0]) * v, top[1] + (bottom[1] - top[1]) * v]
  }
  g.fillStyle = '#f2f2ee'; g.beginPath(); corners.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill()
  g.strokeStyle = '#222'; g.lineWidth = 3
  g.beginPath(); [[.1, .1], [.9, .1], [.9, .9], [.1, .9]].forEach(([u, v], i) => { const [x, y] = at(u, v); i ? g.lineTo(x, y) : g.moveTo(x, y) }); g.closePath(); g.stroke()
  g.lineWidth = 2
  for (let v = .2; v < .8; v += .05) { g.beginPath(); g.moveTo(...at(.18, v)); g.lineTo(...at(.7, v)); g.stroke() }
}`
const CORNERS = [[230, 60], [600, 90], [640, 650], [170, 620]]

/** A camera played by a canvas: `getUserMedia` answers with its stream, or refuses like a person who said no. */
const fakeCamera = allowed => `${DRAW_SHEET}
  window.__engineCamera = !!navigator.mediaDevices?.getUserMedia
  if (window.__engineCamera)
  navigator.mediaDevices.getUserMedia = async constraints => {
    window.__cameraAsked = constraints
    if (!${allowed}) throw new DOMException('Permission denied', 'NotAllowedError')
    const canvas = document.createElement('canvas'); canvas.width = 800; canvas.height = 700
    const draw = () => window.__drawSheet(canvas, ${JSON.stringify(CORNERS)})
    draw(); setInterval(draw, 100)
    return canvas.captureStream(10)
  }`

const browser = await launchBrowser()
const errors = []
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.addInitScript(fakeCamera(true))
  await page.goto(url)
  const dialog = page.getByRole('dialog', { name: 'Scannen', exact: true })
  const btn = name => dialog.getByRole('button', { name, exact: true })

  // The camera is asked for only on „Kamera verwenden“, for the back camera.
  await page.getByRole('button', { name: 'Mit der Kamera scannen', exact: true }).click()
  await dialog.waitFor()
  assert.equal(await page.evaluate(() => window.__cameraAsked ?? null), null, 'no camera before the person asks for it')
  // Playwright's WebKit for Windows has no camera at all (no navigator.mediaDevices): there the dialog must say so at once and
  // the same flow runs with picture files.
  const engineCamera = await page.evaluate(() => window.__engineCamera)
  const photo = Buffer.from((await page.evaluate(corners => {
    const canvas = document.createElement('canvas'); canvas.width = 800; canvas.height = 700
    window.__drawSheet(canvas, corners)
    return canvas.toDataURL('image/png')
  }, CORNERS)).split(',')[1], 'base64')
  if (engineCamera) {
    await btn('Kamera verwenden').click()
    await dialog.locator('video').waitFor()
    assert.deepEqual(await page.evaluate(() => window.__cameraAsked.video.facingMode), { ideal: 'environment' })
  } else {
    await dialog.getByRole('alert').filter({ hasText: 'Dieser Browser gibt die Kamera nicht frei' }).waitFor()
    assert.equal(await btn('Kamera verwenden').count(), 0)
  }
  const takeOne = async () => {
    if (engineCamera) await btn('Aufnehmen').click({ timeout: 10_000 })
    else {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), btn('Foto oder Bild wählen …').click()])
      await chooser.setFiles({ name: 'foto.png', mimeType: 'image/png', buffer: photo })
    }
    await dialog.getByText('Blattkanten erkannt.', { exact: false }).waitFor({ timeout: 20_000 })
  }
  await takeOne()
  const corner = dialog.getByRole('button', { name: /^Ecke oben links\./ })
  const before = await corner.boundingBox()
  // Found at the drawn corner (the picture is shown smaller than its 800 px): within a few pixels of the drawn place.
  const stage = await dialog.locator('.corner-stage').boundingBox()
  const scale = stage.width / 800
  assert.ok(Math.abs(before.x + before.width / 2 - stage.x - CORNERS[0][0] * scale) < 8 && Math.abs(before.y + before.height / 2 - stage.y - CORNERS[0][1] * scale) < 8,
    `top left corner found near the sheet's corner: ${JSON.stringify(before)} in ${JSON.stringify(stage)}`)
  await corner.focus()
  await page.keyboard.press('Shift+ArrowRight')
  const after = await corner.boundingBox()
  assert.ok(after.x > before.x + 5, 'a corner moves by key')
  await btn('Seite übernehmen').click()
  await dialog.getByRole('heading', { name: 'Gescannt: 1 Seite', exact: true }).waitFor({ timeout: 20_000 })
  await takeOne()
  await btn('Seite übernehmen').click()
  await dialog.getByRole('heading', { name: 'Gescannt: 2 Seiten', exact: true }).waitFor({ timeout: 20_000 })
  assert.ok(await dialog.getByRole('checkbox', { name: /^Danach Text erkennen/ }).isChecked(), 'recognition is offered')
  await btn('Als PDF öffnen (2 Seiten)').click()

  // A new PDF of two A4 pages; the recognition dialog opens for exactly them (it starts only on its own button).
  const ocr = page.getByRole('dialog', { name: 'Text erkennen', exact: true })
  await ocr.waitFor({ timeout: 20_000 })
  assert.equal(await ocr.getByRole('textbox').first().inputValue(), '1-2')
  await dialog.waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => document.querySelector('video')?.srcObject ?? null), null)
  await ocr.getByRole('button', { name: 'Abbrechen', exact: true }).click()
  await pageReady(page)
  assert.equal(await page.locator('.pages .page').count(), 2)
  const sheet = await page.locator('.pages .page').first().boundingBox()
  assert.ok(Math.abs(sheet.height / sheet.width - Math.SQRT2) < 0.02, `an A4 page: ${sheet.width}×${sheet.height}`)
  assert.match(await page.locator('.bar-file').getAttribute('data-tip'), /^Scan .*\.pdf$/)

  // Without camera permission: the dialog says why and the picture file is the way in.
  const denied = await context.newPage()
  collectErrors(denied, errors)
  await denied.addInitScript(fakeCamera(false))
  await denied.goto(url)
  await denied.locator('input[accept="application/pdf"]').setInputFiles({ name: 'zwei.pdf', mimeType: 'application/pdf',
    buffer: Buffer.from(await twoPages()) })
  await pageReady(denied)
  await fileMenu(denied, 'Scannen …')
  const scan = denied.getByRole('dialog', { name: 'Scannen', exact: true })
  if (engineCamera) {
    await scan.getByRole('button', { name: 'Kamera verwenden', exact: true }).click()
    await scan.getByRole('alert').filter({ hasText: 'nicht erlaubt' }).waitFor()
    assert.equal(await scan.getByRole('button', { name: 'Kamera verwenden', exact: true }).count(), 0, 'no second ask after a no')
  }
  const [chooser] = await Promise.all([denied.waitForEvent('filechooser'), scan.getByRole('button', { name: 'Foto oder Bild wählen …', exact: true }).click()])
  await chooser.setFiles({ name: 'foto.png', mimeType: 'image/png', buffer: photo })
  await scan.getByText('Blattkanten erkannt.', { exact: false }).waitFor({ timeout: 20_000 })
  await scan.getByRole('button', { name: 'Seite übernehmen', exact: true }).click()
  await scan.getByRole('heading', { name: 'Gescannt: 1 Seite', exact: true }).waitFor({ timeout: 20_000 })
  await scan.getByRole('checkbox', { name: /^Danach Text erkennen/ }).uncheck()
  await scan.getByRole('button', { name: 'Hinter Seite 1 einfügen (1 Seite)', exact: true }).click()
  await scan.waitFor({ state: 'detached', timeout: 20_000 })
  await denied.waitForFunction(() => document.querySelectorAll('.pages .page').length === 3 && !document.querySelector('.pages[data-rebuilding]'), null, { timeout: 20_000 })
  await denied.keyboard.press('Control+z')
  await denied.waitForFunction(() => document.querySelectorAll('.pages .page').length === 2, null, { timeout: 20_000 })

  // „Gerade rücken“ for a page that is a slanted photo: the sheet is found, the page swapped in one undo step.
  await denied.keyboard.press('Control+y')
  await denied.waitForFunction(() => document.querySelectorAll('.pages .page').length === 3, null, { timeout: 20_000 })
  await togglePages(denied)
  await denied.locator('.page-manager-row').nth(1).click()
  await denied.getByRole('button', { name: 'Gerade rücken', exact: true }).click()
  const straighten = denied.getByRole('dialog', { name: 'Seite 2 gerade rücken', exact: true })
  await straighten.waitFor()
  await straighten.locator('.corner-stage').waitFor({ timeout: 20_000 })
  await straighten.getByRole('button', { name: 'Gerade rücken', exact: true }).click()
  await straighten.waitFor({ state: 'detached', timeout: 20_000 })
  await denied.getByText('Seite gerade gerückt.', { exact: true }).waitFor()
  await denied.screenshot({ path: `${process.env.SMOKE_ARTIFACT_DIR ?? (await import('node:os')).tmpdir()}/scan-straightened.png` })

  assert.deepEqual(errors, [])
  console.log(`PASS scan (${browserName ?? 'chromium'}${engineCamera ? '' : ', ohne Kamera im Browser: Fotos statt Aufnahmen'}): Kamera erst auf Wunsch, Kanten gefunden, Ecke per Taste, zwei Seiten als neues PDF mit Texterkennung, ohne Erlaubnis Foto als Rückfall, Einfügen mit Rückgängig, Gerade rücken`)
} finally {
  await browser.close()
}

async function twoPages() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText('Seite eins', { x: 60, y: 700, size: 20, font })
  doc.addPage([595, 842]).drawText('Seite zwei', { x: 60, y: 700, size: 20, font })
  return doc.save()
}
})
