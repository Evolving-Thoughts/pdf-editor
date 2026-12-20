// Critique 2026-12-05T18-34-55Z, P1: a click on a comment pin – its middle, its edge or the wider target around it – opens the
// note with the focus in its text, so what is typed next lands in the note and never reaches the single-key tool shortcuts.
// A drag moves the pin and leaves the focus on it, not in the toolbar. At 1440 (notes in the column) and 768 (only the pin).
// Usage: SMOKE_URL=http://localhost:5199 node scripts/comment-pin-focus-smoke.mjs
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chooseTool, collectErrors, pageReady, pdfInput, signatureDialog, task, topBar, withSingleKeys } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('comment-pin-focus', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://localhost:5199'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/comment-pin-focus-smoke'
mkdirSync(artifacts, { recursive: true })

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
const sheet = doc.addPage([595, 842])
sheet.drawText('Die Grundmiete beträgt 850 Euro monatlich. Dazu kommen Vorauszahlungen auf die\nBetriebskosten von 180 Euro.', { x: 70, y: 700, size: 11, font, lineHeight: 16 })
const input = Buffer.from(await doc.save())

const errors = []
const browser = await launchBrowser()
const focused = page => page.evaluate(() => {
  const el = document.activeElement
  return { tag: el?.tagName ?? '', label: el?.getAttribute('aria-label') ?? '', pin: el?.hasAttribute('data-comment-id') ?? false }
})
const pins = page => page.locator('.pages .comment-pin')
const note = page => page.getByRole('textbox', { name: 'Kommentartext', exact: true })

try {
  for (const view of [{ name: '1440', width: 1440, height: 900 }, { name: '768', width: 768, height: 1000 }]) {
    const context = await browser.newContext({ viewport: { width: view.width, height: view.height } })
    // Single keys on (T26.5: they start off), so a typed letter that missed the note would show as a tool switch.
    await withSingleKeys(context)
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    collectErrors(page, errors)
    await page.goto(base)
    await pdfInput(page).setInputFiles({ name: 'Mietvertrag.pdf', mimeType: 'application/pdf', buffer: input })
    await pageReady(page)

    await chooseTool(page, 'Kommentieren')
    const sheetBox = await page.locator('.pages .page').first().boundingBox()
    await page.mouse.click(sheetBox.x + sheetBox.width * 0.6, sheetBox.y + sheetBox.height * 0.3)
    await page.keyboard.type('Erster')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    assert.equal(await pins(page).count(), 1, `${view.name}: one comment set`)

    let expected = 'Erster'
    const presses = [
      { name: 'middle', at: box => [box.x + box.width / 2, box.y + box.height / 2] },
      { name: 'edge', at: box => [box.x + box.width - 2, box.y + box.height - 2] },
      { name: 'target around the pin', at: box => [box.x + box.width + 1, box.y + box.height / 2] },
    ]
    for (const press of presses) {
      await chooseTool(page, 'Kommentieren')
      const box = await pins(page).first().boundingBox()
      const [x, y] = press.at(box)
      await page.mouse.click(x, y)
      await page.waitForTimeout(150)
      const where = await focused(page)
      assert.equal(where.label, 'Kommentartext', `${view.name}, ${press.name}: the click puts the focus in the note, not ${where.tag} "${where.label}"`)
      // „r“ is Rectangle and „u“ Sign as single keys: typed here they belong to the note.
      await page.keyboard.type(' Grundmiete prüfen')
      expected += ' Grundmiete prüfen'
      assert.equal(await note(page).inputValue(), expected, `${view.name}, ${press.name}: the typing lands in the note`)
      assert.equal(await topBar(page).getByRole('button', task('Kommentieren')).first().getAttribute('aria-pressed'), 'true', `${view.name}, ${press.name}: no shortcut changed the tool`)
      assert.equal(await signatureDialog(page).count(), 0, `${view.name}, ${press.name}: no shortcut opened the signature`)
      assert.equal(await pins(page).count(), 1, `${view.name}, ${press.name}: the click set no second comment`)
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
    }

    // A drag moves the pin; the focus stays with it.
    await chooseTool(page, 'Kommentieren')
    const before = await pins(page).first().boundingBox()
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
    await page.mouse.down()
    await page.mouse.move(before.x + before.width / 2 + 40, before.y + before.height / 2 + 30, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(150)
    const after = await pins(page).first().boundingBox()
    assert.ok(Math.abs(after.x - before.x - 40) < 3 && Math.abs(after.y - before.y - 30) < 3, `${view.name}: the drag moved the pin`)
    assert.ok((await focused(page)).pin, `${view.name}: after a drag the focus is on the pin, not in the toolbar`)
    await page.screenshot({ path: `${artifacts}/${view.name}-after-drag.png` })
    await context.close()
  }
  assert.deepEqual(errors, [], 'no page errors')
  console.log('PASS comment-pin-focus-smoke')
} finally {
  await browser.close()
}
})
