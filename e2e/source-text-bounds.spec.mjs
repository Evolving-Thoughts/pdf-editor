// T38 through the real panel (Gemini review, finding 1): what the app adds to a page's limits reaches the worker.
// A precisely redacted page: a paragraph that would grow under an applied area is refused. A page cropped in the
// app: a paragraph that would grow out of the visible part is refused. Both grow freely on the untouched page.
// The painted bar already stops growth by itself; the crop exists only in the app, so that step failed while the
// panel dropped `bounds`.
import { chooseTool, closePages, collectErrors, confirmRedaction, pageReady, pdfInput, SOURCE_CHECKED, sourceStatus, togglePages } from './browser-helper.mjs'
import { finishSource, inlineInput, openInline, setInlineText } from './source-inline-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('source-text-bounds', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5199'
const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
doc.addPage([595, 842]).drawText('The account number is 12345678 and it is closed now.\nPlease keep this letter for your own records.', { x: 50, y: 760, font, size: 12, lineHeight: 16 })
const input = Buffer.from(await doc.save())
const GROWN = 'The account number is 12345678 and it is closed now. Please keep this letter for your own records. Thank you very much for staying with us for so long and for all the good years together.'

const browser = await launchBrowser()
const errors = []

/** Opens the letter in a fresh page, lets `prepare` change it, then grows the paragraph in Text ändern. */
async function grow(prepare) {
  const p = await browser.newPage({ viewport: { width: 1280, height: 1100 } })
  collectErrors(p, errors)
  await p.goto(base)
  await pdfInput(p).setInputFiles({ name: 'letter.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(p)
  await prepare(p)
  await chooseTool(p, 'Text ändern')
  await p.locator('.source-selection-layer[data-analysis-state="ready"]').waitFor()
  await openInline(p, 'The account')
  await setInlineText(p, GROWN)
  await inlineInput(p).focus()
  await p.keyboard.press('Escape')
  // Either the check takes it in, or it says what stops it (the worker's refusal, or the panel's own count of the room).
  const outcome = await (await p.waitForFunction(() => {
    const panel = document.querySelector('.source-correction'), status = panel?.querySelector('.source-status')?.textContent ?? ''
    if (/^Geprüft · passt/.test(status)) return 'checked'
    if (panel?.querySelector('.source-alert') || /Passt nicht|passt nicht|zu lang/.test(panel?.textContent ?? '')) return 'refused'
    return null
  }, null, { timeout: 30_000 }).catch(() => ({ jsonValue: () => 'neither' }))).jsonValue()
  const said = await p.locator('.source-correction').innerText()
  return { p, outcome, said }
}

try {
  {
    const { p, outcome } = await grow(async () => {})
    assert.equal(outcome, 'checked', 'on the untouched page the paragraph grows')
    await finishSource(p).catch(() => {})
    await p.close()
  }
  {
    const { p, outcome, said } = await grow(async p => {
      // An area below the paragraph, where its next line would go (page points 40–340 × 720–738).
      await chooseTool(p, 'Schwärzen')
      const page = p.locator('.pages .page').first(), box = await page.boundingBox(), k = box.width / 595
      await p.mouse.move(box.x + 40 * k, box.y + (842 - 738) * k); await p.mouse.down()
      await p.mouse.move(box.x + 340 * k, box.y + (842 - 720) * k, { steps: 4 }); await p.mouse.up()
      await p.locator('.redaction-overlay.selected').waitFor()
      await p.getByRole('button', { name: 'Schwärzung anwenden …', exact: true }).click()
      await p.getByRole('dialog', { name: 'Endgültig schwärzen?' }).locator('.redaction-plan').waitFor({ timeout: 60_000 })
      await confirmRedaction(p)
      await p.waitForFunction(() => !document.querySelector('.redaction-overlay') && !document.querySelector('.pages[data-rebuilding]'))
      await p.keyboard.press('Escape')
    })
    assert.equal(outcome, 'refused', `on the redacted page the paragraph must not grow under the area: ${said}`)
    await p.close()
  }
  {
    const { p, outcome, said } = await grow(async p => {
      // Cut the page off just below the paragraph's second line (842 − 735 pt from the top stay).
      await togglePages(p)
      await p.getByRole('button', { name: 'Zuschneiden', exact: true }).click()
      await p.getByLabel('Unten · mm').fill(String(Math.round(735 / 72 * 25.4)))
      await p.getByRole('button', { name: 'Zuschnitt anwenden', exact: true }).click()
      await p.locator('.page-crop-controls').waitFor({ state: 'detached' })
      await closePages(p)
      await pageReady(p)
    })
    assert.equal(outcome, 'refused', `on the cropped page the paragraph must not grow out of the visible part: ${said}`)
    await p.close()
  }
  assert.deepEqual(errors, [])
  console.log('PASS source-text-bounds: the untouched page grows, the precisely redacted page refuses text under its area, the cropped page refuses text outside the visible part (through the real panel).')
} finally { await browser.close() }
})
