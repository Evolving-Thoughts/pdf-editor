// T27.6: „gesperrt“ only in „Text ändern“. After a signature on text the thumbnail carries no word, only a sign whose tooltip
// says which paragraphs „Text ändern“ must leave alone and why (the sign has its own tooltip, and the thumbnail's name says
// what it means); in „Text ändern“ the word is there. The label stays inside the
// thumbnail's button.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chooseTool, collectErrors, pageRail, pageReady, pdfInput, setSignature, SIGN_BUTTON, signatureDialog, signatureObjects, signatureSurface, sourcePageButton, topBar } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('page-marks', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://localhost:5199'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/page-marks-smoke'
mkdirSync(artifacts, { recursive: true })

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
const first = doc.addPage([595, 842])
first.drawText('Mieter: Lena Hoffmann, wohnhaft in der Lindenstraße 4.', { x: 60, y: 700, size: 12, font })
first.drawText('Die Kaution beträgt drei Monatsmieten.', { x: 60, y: 600, size: 12, font })
doc.addPage([595, 842]).drawText('Seite zwei bleibt frei.', { x: 60, y: 700, size: 12, font })
const pdf = Buffer.from(await doc.save())

/** What a person reads in the rail: rendered text, not the screen-reader-only parts. */
const railText = page => pageRail(page).locator('ol').evaluate(list => list.innerText)
/** Parts of the label that stand out of their thumbnail's button, or beside the thumbnail itself, in px. */
const overflow = page => pageRail(page).locator('.rail-page').evaluateAll(buttons => buttons.flatMap(button => {
  const outer = button.getBoundingClientRect(), sheet = button.querySelector('.rail-sheet').getBoundingClientRect()
  return [...button.querySelectorAll('.rail-label, .rail-label > *')].flatMap(part => {
    const box = part.getBoundingClientRect()
    const out = Math.max(outer.left - box.left, box.right - outer.right, outer.top - box.top, box.bottom - outer.bottom, sheet.left - box.left, box.right - sheet.right)
    return out > 0.5 ? [`${button.getAttribute('aria-label')} ${part.className} ${out.toFixed(1)} px`] : []
  })
}))

const browser = await launchBrowser()
const errors = []
try {
  for (const width of [1440, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } })
    const page = await context.newPage()
    collectErrors(page, errors)
    await page.goto(base)
    await pdfInput(page).setInputFiles({ name: 'mietvertrag.pdf', mimeType: 'application/pdf', buffer: pdf })
    await pageReady(page)

    // A signature drawn on the pad and set on the first paragraph.
    await topBar(page).getByRole('button', SIGN_BUTTON).click()
    await signatureDialog(page).waitFor()
    const pad = await signatureSurface(page).boundingBox()
    await page.mouse.move(pad.x + pad.width * 0.2, pad.y + pad.height * 0.6)
    await page.mouse.down()
    for (let step = 1; step <= 16; step++) await page.mouse.move(pad.x + pad.width * (0.2 + step * 0.03), pad.y + pad.height * (0.6 - Math.sin(step / 3) * 0.2))
    await page.mouse.up()
    await setSignature(page).click()
    await signatureDialog(page).waitFor({ state: 'detached' })
    const sheet = page.locator('.pages .page').first(), box = await sheet.boundingBox(), k = box.width / 595
    await page.mouse.click(box.x + 150 * k, box.y + (842 - 704) * k)
    await signatureObjects(page).first().waitFor()
    await page.keyboard.press('Escape')

    // Editing: the lock is known (the description says so), the thumbnail shows a sign without a word.
    await page.waitForFunction(() => document.querySelector('.page-rail [data-rail-index="0"] .rail-page')?.getAttribute('aria-description')?.includes('gesperrt'))
    const thumb = sourcePageButton(page, 1)
    assert.equal(await thumb.getAttribute('data-tip'), '1 Bearbeitung · Text ändern: 1 Absatz gesperrt, weil darauf etwas ergänzt ist', 'the tooltip says what is locked and why')
    assert.equal(await thumb.getAttribute('aria-description'), await thumb.getAttribute('data-tip'), 'and screen readers hear the same')
    assert.equal(await pageRail(page).locator('.rail-lock').count(), 1, 'the page carries a sign')
    // The sign stays, and says what it means: in the thumbnail's name, and in its own tooltip on hover.
    assert.equal(await thumb.getAttribute('aria-label'), 'Seite 1, Text ändern: Absätze gesperrt', 'the name says what the lock means')
    await pageRail(page).locator('.rail-lock').hover()
    await page.locator('#app-tip[data-shown]').waitFor()
    assert.equal(await page.locator('#app-tip').innerText(), 'Text ändern: 1 Absatz gesperrt, weil darauf etwas ergänzt ist', 'the lock’s own tooltip says what is locked and why')
    await page.mouse.move(0, 0)
    assert.equal(await pageRail(page).locator('.rail-lock-word').count(), 0, 'without a word')
    assert.doesNotMatch(await railText(page), /gesperrt/, `no „gesperrt“ to read under the thumbnail after the signature (${width})`)
    assert.deepEqual(await overflow(page), [], 'the label stays inside the thumbnail’s button and under the thumbnail')
    await page.screenshot({ path: join(artifacts, `edit-${width}.png`) })

    // „Text ändern“: here the word belongs, still inside the button.
    await chooseTool(page, 'Text ändern')
    await page.locator('.source-correction').waitFor()
    await pageRail(page).locator('.rail-lock-word').first().waitFor()
    assert.deepEqual(await pageRail(page).locator('.rail-lock-word').allInnerTexts(), ['gesperrt'], 'in „Text ändern“ the thumbnail says „gesperrt“')
    assert.deepEqual(await overflow(page), [], 'the label with its word stays inside the button')
    await page.screenshot({ path: join(artifacts, `source-${width}.png`) })
    await page.getByRole('button', { name: 'Text ändern beenden', exact: true }).click()
    await page.locator('.source-correction').waitFor({ state: 'detached' })
    assert.equal(await pageRail(page).locator('.rail-lock-word').count(), 0, 'after „Text ändern“ the word goes again')
    assert.equal(await sourcePageButton(page, 1).getAttribute('aria-label'), 'Seite 1, Text ändern: Absätze gesperrt', 'and the name says the sign’s meaning again')
    await context.close()
  }
  assert.deepEqual(errors, [])
  console.log('PASS page-marks: after a signature on text the thumbnail shows a wordless sign with the reason in its tooltip, „gesperrt“ only in „Text ändern“, the label inside the button (1440, 1280)')
} finally {
  await browser.close()
}
})
