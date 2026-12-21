// qa: dev-server (test hooks, /src modules or page.route)
// T26.4: precise redaction in the browser (R1, R8, R13 with a JPEG, R15, R27): the dry run's
// sentences in the dialog, apply, export, the exported file read with pdf.js, then search.
import { chooseTool, collectErrors, confirmRedaction, DOWNLOAD, exportDialog, pdfInput, pendingRedactions, redactAllHitsButton } from './browser-helper.mjs'
import { confirmExportRisks, finishExport } from './export-smoke-helper.mjs'
import { redactionFixtures } from '../scripts/fixtures/redaction-fixtures.mjs'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('precise-redaction', async ({ launchBrowser, baseURL }) => {
const out = process.env.SMOKE_ARTIFACT_DIR ?? mkdtempSync(join(tmpdir(), 'pdf-precise-redaction-')); mkdirSync(out, { recursive: true })
const fixtures = new Map((await redactionFixtures()).map(f => [f.id, f]))
const browser = await launchBrowser()
const p = await browser.newPage({ viewport: { width: 1280, height: 1100 }, acceptDownloads: true }), errors = []
collectErrors(p, errors)
const btn = name => p.getByRole('button', { name, exact: true })
const ONE_PAGE = '1 Seite wird genau geschwärzt. Text und Bilder daneben bleiben erhalten.'

async function open(id) {
  const f = fixtures.get(id)
  await pdfInput(p).setInputFiles({ name: `${id}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(f.bytes) })
  await p.locator('.bar-file').filter({ hasText: `${id}.pdf` }).waitFor()
  await p.locator('.pages .page canvas[data-render-state="ready"]').first().waitFor()
  return f
}
/** Draws an area in page points (origin bottom left) with the redaction tool. */
async function drawArea({ pageIndex, x, y, width, height }) {
  const page = p.locator('.pages .page').nth(pageIndex); await page.scrollIntoViewIfNeeded()
  const box = await page.boundingBox(), scale = box.width / 595, top = box.height / scale
  await p.mouse.move(box.x + x * scale, box.y + (top - y - height) * scale); await p.mouse.down()
  await p.mouse.move(box.x + (x + width) * scale, box.y + (top - y) * scale, { steps: 4 }); await p.mouse.up()
}
async function search(text, status) {
  if (!await p.getByRole('textbox', { name: 'Suchtext', exact: true }).isVisible()) await p.keyboard.press('Control+f')
  await p.getByRole('textbox', { name: 'Suchtext', exact: true }).fill(text)
  await p.waitForFunction(expected => document.querySelector('.search-controls [role="status"]')?.textContent === expected, status)
}
async function closeSearch() { await p.getByRole('textbox', { name: 'Suchtext', exact: true }).press('Escape') }
async function markHits(text, hits) {
  await search(text, `1 / ${hits}`)
  await redactAllHitsButton(p).click(); await p.waitForFunction(n => document.querySelectorAll('.redaction-overlay').length === n, hits)
  await closeSearch()
}
/** Opens the dialog, waits for the dry run and checks its sentences and „Was passiert genau?“. */
async function confirm(plan, shot) {
  await btn('Schwärzung anwenden …').click()
  const dialog = p.getByRole('dialog', { name: 'Endgültig schwärzen?' }); await dialog.waitFor()
  assert.equal(await p.evaluate(() => document.activeElement?.textContent), 'Abbrechen', 'Focus starts on „Abbrechen“')
  await dialog.locator('.redaction-plan').waitFor({ timeout: 60_000 })
  assert.deepEqual(await dialog.locator('.redaction-plan li').allInnerTexts(), plan)
  assert.match(await dialog.getAttribute('aria-describedby'), /redaction-plan/)
  assert.equal(await dialog.locator('details li').count(), 3, '„Was passiert genau?“ in three points')
  assert.match(await dialog.locator('details li').first().textContent(), /auch Unsichtbares/)
  assert.equal(await btn('Jetzt endgültig schwärzen').isEnabled(), true)
  if (shot) await p.screenshot({ path: join(out, shot) })
  await confirmRedaction(p)
  await p.waitForFunction(() => !document.querySelector('.redaction-overlay') && !document.querySelector('.pages[data-rebuilding]'))
}
async function exportChecked(file, pages) {
  const event = p.waitForEvent('download'); await btn('Exportieren').click()
  const checked = p.locator('.export-check .export-redaction-checked'); await checked.waitFor({ timeout: 60_000 })
  const text = await checked.innerText()
  assert.ok(text.includes(`Gegenprüfung: Unter den geschwärzten Bereichen auf ${pages} steht nichts mehr.`), text)
  assert.ok(!text.includes('zum Bild'), '„wurde zum Bild“ only for fallback pages')
  assert.equal(await p.locator('.export-check .export-cut').count(), 0)
  await confirmExportRisks(p); await exportDialog(p).getByRole('button', { name: DOWNLOAD }).click()
  const download = await event; await finishExport(p); await download.saveAs(join(out, file))
  return new Uint8Array(readFileSync(join(out, file)))
}
/** pdf.js on the exported file: text, text items reaching into an area, paths, pixels at given points (points, origin bottom left). */
async function read(bytes, areas, points = []) {
  return p.evaluate(async ({ data, areas, points }) => {
    const { getDocument, GlobalWorkerOptions, OPS } = await import('/node_modules/pdfjs-dist/build/pdf.mjs')
    GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs'
    const task = getDocument({ data: new Uint8Array(data) }), doc = await task.promise, pages = []
    try {
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i), content = await page.getTextContent(), ops = await page.getOperatorList(), v = page.getViewport({ scale: 1 })
        const own = areas.filter(a => a.pageIndex === i - 1)
        const inside = content.items.filter(item => item.str?.trim() && own.some(a => {
          const x = item.transform[4], y = item.transform[5], w = item.width, h = Math.max(item.height, 1)
          return x < a.x + a.width - .25 && a.x + .25 < x + w && y < a.y + a.height - .25 && a.y + .25 < y + h
        })).map(item => item.str)
        const canvas = document.createElement('canvas'); canvas.width = Math.ceil(v.width); canvas.height = Math.ceil(v.height)
        await page.render({ canvas, viewport: v }).promise
        const context = canvas.getContext('2d')
        const pixels = points.filter(pt => pt.pageIndex === i - 1).map(pt => Array.from(context.getImageData(Math.round(pt.x), Math.round(v.height - pt.y), 1, 1).data))
        pages.push({ text: content.items.map(t => t.str ?? '').join(' '), inside, paths: ops.fnArray.filter(fn => fn === OPS.constructPath).length, images: ops.fnArray.filter(fn => fn === OPS.paintImageXObject).length, pixels })
        canvas.width = 1; canvas.height = 1
      }
      return pages
    } finally { await task.destroy() }
  }, { data: Array.from(bytes), areas, points })
}
const centre = a => ({ pageIndex: a.pageIndex, x: a.x + a.width / 2, y: a.y + a.height / 2 })
const BLACK = [0, 0, 0, 255]

try {
  await p.goto(baseURL ?? 'http://localhost:5220')

  // R1: a word in the middle of a line goes, its neighbours stay text and stay searchable.
  {
    const f = await open('R1')
    // Counter-test of the file check: the original still has the word in the area.
    assert.deepEqual((await read(f.bytes, f.areas))[0].inside, ['Mieterin Erika Mustermann wohnt hier.'])
    await markHits('Mustermann', 1); assert.equal(await pendingRedactions(p), 1)
    await confirm([ONE_PAGE], 'r1-confirm.png')
    // The panel names how the page was redacted.
    if (await p.locator('.foil-expand').isVisible()) await p.locator('.foil-expand').click()
    await p.locator('.foil-group[data-group="redacted"]').waitFor()
    assert.match(await p.locator('.foil-panel').innerText(), /Seite 1\s+Genau geschwärzt/)
    const [page] = await read(await exportChecked('R1.pdf', 'Seite 1'), f.areas, [centre(f.areas[0])])
    assert.ok(!page.text.includes('Mustermann'), page.text); assert.deepEqual(page.inside, [])
    assert.ok(page.text.includes('Mieterin Erika') && page.text.includes('Zweite Zeile bleibt lesbar.'), page.text)
    assert.deepEqual(page.pixels[0], BLACK, 'The bar is drawn')
    await search('Mustermann', 'Nichts gefunden.'); await search('Erika', '1 / 1'); await closeSearch()
  }

  // R8: a scanned page with an invisible OCR layer: the number goes from text and image, the rest stays searchable.
  {
    const f = await open('R8')
    await markHits('98765', 1)
    await confirm([ONE_PAGE])
    const [page] = await read(await exportChecked('R8.pdf', 'Seite 1'), f.areas, [centre(f.areas[0])])
    assert.ok(!page.text.includes('98765'), page.text); assert.deepEqual(page.inside, []); assert.ok(page.images >= 1, 'The scan stays an image')
    assert.deepEqual(page.pixels[0], BLACK)
    await search('98765', 'Nichts gefunden.'); await search('Rechnung', '1 / 1'); await closeSearch()
  }

  // R13: an area over the JPEG only; the image keeps its other pixels (the JPEG decoder runs in the export worker).
  {
    const f = await open('R13'), jpeg = f.areas[1]
    await chooseTool(p, 'Schwärzen'); await drawArea(jpeg); await p.locator('.redaction-overlay.selected').waitFor()
    await confirm([ONE_PAGE])
    const [page] = await read(await exportChecked('R13.pdf', 'Seite 1'), [jpeg], [centre(jpeg), { pageIndex: 0, x: 210, y: 660 }])
    assert.deepEqual(page.pixels[0], BLACK); assert.notDeepEqual(page.pixels[1], [255, 255, 255, 255], 'The JPEG outside the area is still there')
    assert.equal(page.images, 5, 'All five images stay images')
  }

  // R15: a signature drawn as paths across the area: cut at the edge, the rest stays vector.
  {
    const f = await open('R15'), area = f.areas[0]
    await chooseTool(p, 'Schwärzen'); await drawArea(area); await p.locator('.redaction-overlay.selected').waitFor()
    await confirm([ONE_PAGE], 'r15-confirm.png')
    const [page] = await read(await exportChecked('R15.pdf', 'Seite 1'), f.areas, [centre(area), { pageIndex: 0, x: 120, y: 580 }])
    assert.ok(page.paths >= 1, 'The signature outside the area stays vector paths')
    assert.deepEqual(page.pixels[0], BLACK)
  }

  // R27: the IBAN on two pages; both precise, the account holder stays searchable on both.
  {
    const f = await open('R27')
    await markHits('DE89 3704 0044 0532 0130 00', 2)
    await confirm(['2 Seiten werden genau geschwärzt. Text und Bilder daneben bleiben erhalten.'], 'r27-confirm.png')
    const pages = await read(await exportChecked('R27.pdf', 'Seiten 1 und 2'), f.areas, f.areas.map(centre))
    for (const page of pages) {
      assert.ok(!page.text.replace(/\s+/g, '').includes('DE89370400440532013000'), page.text); assert.deepEqual(page.inside, [])
      assert.ok(page.text.includes('Kontoinhaberin: Weber'), page.text); assert.deepEqual(page.pixels[0], BLACK)
    }
    await search('0532', 'Nichts gefunden.'); await search('Weber', '1 / 2'); await closeSearch()
  }

  assert.deepEqual(errors, [])
  console.log('PASS precise redaction R1, R8, R13 (JPEG), R15, R27: dry run sentences and „Was passiert genau?“ in three points, focus on „Abbrechen“, panel „Genau geschwärzt“, export check with the verification and no „zum Bild“, exported file without the text under the areas (pdf.js), bars drawn, neighbours, images and paths kept, search finds the rest and not the redacted words.')
} finally { await browser.close() }
})
