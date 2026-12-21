// qa: dev-server (test hooks, /src modules or page.route)
// The confirmation shows the first page with areas as a miniature in the chosen fill; the fill is a switch there, by keyboard too,
// and what it says is what the export redacts with.
import { chooseTool, collectErrors, confirmRedaction, pdfInput, withSingleKeys } from './browser-helper.mjs'
import { confirmDefaultExport } from './export-smoke-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('redaction confirmation preview and fill switch', async ({ launchBrowser, baseURL }) => {
  const out = process.env.SMOKE_ARTIFACT_DIR ?? mkdtempSync(join(tmpdir(), 'pdf-redaction-preview-')); mkdirSync(out, { recursive: true })
  const browser = await launchBrowser()
  const p = await browser.newPage({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true }), errors = []
  await withSingleKeys(p)
  collectErrors(p, errors)
  const btn = name => p.getByRole('button', { name, exact: true })
  /** A frame over the top half of a page, from its top left corner. */
  async function frameTopHalf(index) {
    const sheet = p.locator('.pages .page').nth(index)
    // The page's top must be in view (a centred page taller than the view hides it under the bar).
    await sheet.evaluate(el => el.scrollIntoView({ block: 'start' }))
    // A page still being drawn is a placeholder, which takes no frames.
    await sheet.locator('canvas').waitFor()
    const box = await sheet.boundingBox()
    await p.mouse.move(box.x + 16, box.y + 16); await p.mouse.down()
    await p.mouse.move(box.x + box.width - 16, box.y + box.height / 2, { steps: 4 }); await p.mouse.up()
  }
  try {
    const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
    doc.addPage([600, 800]).drawText('PUBLIC-FIRST', { x: 40, y: 200, size: 20, font })
    doc.addPage([600, 800]).drawText('SECRET-SECOND', { x: 40, y: 600, size: 20, font })
    doc.addPage([600, 800]).drawText('SECRET-THIRD', { x: 40, y: 600, size: 20, font })
    await p.goto(baseURL ?? 'http://localhost:5220')
    await pdfInput(p).setInputFiles({ name: 'preview.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
    await p.locator('.pages .page canvas').first().waitFor()
    await chooseTool(p, 'Schwärzen')
    // Drawn on page 3 first: the miniature still takes page 2, the first in the document.
    await frameTopHalf(2); await frameTopHalf(1)
    await p.locator('.redaction-overlay').nth(1).waitFor()

    // The bar's fill is a switch too, not a list.
    const bar = p.getByRole('region', { name: 'Schwärzung vormerken und anwenden', exact: true })
    assert.equal(await bar.getByRole('combobox').count(), 0)
    assert.equal(await bar.getByRole('group', { name: 'Füllung', exact: true }).getByRole('radio').count(), 2)

    await btn('Schwärzung anwenden …').click()
    const dialog = p.getByRole('dialog', { name: 'Endgültig schwärzen?', exact: true })
    await dialog.waitFor()
    assert.equal(await p.evaluate(() => document.activeElement?.textContent), 'Abbrechen', 'the focus still starts on „Abbrechen“')
    const miniature = dialog.getByRole('img', { name: 'Seite 2: ein Bereich wird schwarz gefüllt.', exact: true })
    await miniature.waitFor()
    await p.waitForFunction(() => document.querySelector('.redaction-miniature canvas')?.dataset.renderState === 'ready')
    assert.match(await dialog.locator('.redaction-miniature figcaption').textContent(), /^Seite 2und 1 weitere Seite$/)
    const area = dialog.locator('.redaction-miniature-area')
    assert.equal(await area.count(), 1)
    assert.equal(await area.getAttribute('data-fill'), 'black')
    // The page is drawn, not blank: some of its pixels are dark (the text outside the area).
    assert.ok(await p.evaluate(() => { const c = document.querySelector('.redaction-miniature canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) return true; return false }), 'the miniature shows the rendered page')
    const paperBox = await dialog.locator('.redaction-miniature-paper').boundingBox(), areaBox = await area.boundingBox()
    assert.ok(areaBox.width > paperBox.width * .8 && areaBox.height > paperBox.height * .35 && areaBox.height < paperBox.height * .6, 'the area sits where it was drawn: the top half')

    // By keyboard: the arrow key moves the switch to „Weiß“, the miniature follows and the check runs again.
    const fill = dialog.getByRole('group', { name: 'Füllung', exact: true })
    const black = fill.getByRole('radio', { name: 'Schwarz', exact: true }), white = fill.getByRole('radio', { name: 'Weiß', exact: true })
    assert.equal(await black.isChecked(), true)
    await btn('Jetzt endgültig schwärzen').and(p.locator(':enabled')).waitFor()
    await black.focus(); await p.keyboard.press('ArrowRight')
    assert.equal(await white.isChecked(), true)
    assert.equal(await p.evaluate(() => document.activeElement?.closest('fieldset') !== null && document.activeElement?.getAttribute('value')), 'white')
    await dialog.getByRole('img', { name: 'Seite 2: ein Bereich wird weiß gefüllt.', exact: true }).waitFor()
    assert.equal(await area.getAttribute('data-fill'), 'white')
    // Every area took the fill, the ones on other pages too.
    assert.deepEqual(await p.locator('.redaction-overlay').evaluateAll(all => all.map(el => el.classList.contains('white'))), [true, true])
    await p.screenshot({ path: join(out, 'desktop-confirm-white.png') })

    // On a phone the dialog still fits, the miniature and the switch inside it.
    await p.setViewportSize({ width: 360, height: 740 })
    await p.waitForFunction(() => { const c = document.querySelector('.redaction-miniature-paper'); return c && c.getBoundingClientRect().width <= 90 })
    const dialogBox = await dialog.boundingBox()
    assert.ok(dialogBox.x >= 0 && dialogBox.x + dialogBox.width <= 360, 'the dialog fits the phone')
    for (const part of ['.redaction-miniature', '.redaction-confirm-fill']) {
      const box = await dialog.locator(part).boundingBox()
      assert.ok(box.x >= dialogBox.x && box.x + box.width <= dialogBox.x + dialogBox.width, `${part} stays inside the dialog`)
    }
    // The bar shows only chips on phones; the confirmation (inside the bar's region) keeps its words.
    assert.ok((await fill.locator('.fill-choice-word').last().boundingBox()).width > 16, 'the switch in the confirmation keeps its words on a phone')
    await p.screenshot({ path: join(out, 'phone-confirm-white.png') })
    await p.setViewportSize({ width: 1280, height: 1000 })

    // The export redacts with the fill the switch shows.
    await btn('Jetzt endgültig schwärzen').and(p.locator(':enabled')).waitFor()
    await confirmRedaction(p)
    await p.locator('.textbox textarea').first().waitFor(); await p.locator('.textbox textarea').first().press('Escape')
    await p.waitForFunction(() => !document.querySelector('.redaction-overlay'))
    const download = p.waitForEvent('download')
    await btn('Exportieren').click(); await confirmDefaultExport(p)
    const file = join(out, 'white.pdf'); await (await download).saveAs(file)
    const pages = await p.evaluate(async data => {
      const { getDocument, GlobalWorkerOptions } = await import('/node_modules/pdfjs-dist/build/pdf.mjs')
      GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs'
      const task = getDocument({ data: new Uint8Array(data) }), pdf = await task.promise, result = []
      try {
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i), text = (await page.getTextContent()).items.map(item => item.str ?? '').join(' ')
          const viewport = page.getViewport({ scale: 1 }), canvas = document.createElement('canvas')
          canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height)
          await page.render({ canvas, viewport }).promise
          result.push({ text, pixel: Array.from(canvas.getContext('2d').getImageData(60, 195, 1, 1).data) })
        }
        return result
      } finally { await task.destroy() }
    }, Array.from(new Uint8Array(readFileSync(file))))
    assert.ok(pages[0].text.includes('PUBLIC-FIRST'))
    for (const index of [1, 2]) {
      assert.ok(!pages[index].text.includes('SECRET'), `page ${index + 1} is redacted`)
      assert.deepEqual(pages[index].pixel, [255, 255, 255, 255], `page ${index + 1} is redacted in white, as the switch said`)
    }
    assert.deepEqual(errors, [])
    console.log('PASS the confirmation shows page 2 (the first with areas) as a drawn miniature with its area in place, „und 1 weitere Seite“; the fill is a radio switch in bar and dialog, the arrow key moves it, the miniature, its name and every area follow; it fits a 360 px phone; the export redacts in white as chosen.')
  } finally { await browser.close() }
})
