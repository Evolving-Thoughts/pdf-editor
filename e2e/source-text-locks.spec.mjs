// T23.2: an edit locks only the paragraph it lies on. The lock is seen before a click (badge, outline,
// rail, bar button) and explained at the paragraph; the other paragraphs of the page stay changeable.
// T24.4: the card names the comment (#N and its start) and leads to it first: move it beside the paragraph
// (one undoable command, the paragraph opens at once) or show it (Text ändern ends, the comment is selected).
// T28.4: an edit locks only the paragraph it really covers (a signature over the first of two paragraphs locks one); the first
// lock in a document is said once by a quiet note with „Mehr dazu“; on touch a tap on the locked thumbnail or tab explains it.
import { chooseTool, collectErrors, lateWorkerReplies, pageRail, pageReady, pdfInput, setSignature, SIGN_BUTTON, signatureDialog, signatureObjects, signatureSurface, sourcePageButton, tabBar, task, topBar } from './browser-helper.mjs'
import { checkInPdf, finishSource, openInline, setInlineText } from './source-inline-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('source-text-locks', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5237'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? '/tmp/pdf-editor-source-text-locks'
mkdirSync(artifacts, { recursive: true })

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
const first = doc.addPage([595, 842])
first.drawText('This paragraph contains several short words\nthat can flow naturally through the existing\nlines without moving the following paragraph.', { x: 50, y: 700, size: 12, font, lineHeight: 20 })
first.drawText('Following paragraph stays here.', { x: 50, y: 540, size: 12, font })
doc.addPage([595, 842]).drawText('Only paragraph on the second page.', { x: 50, y: 700, size: 12, font })
const input = Buffer.from(await doc.save())

const browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
const errors = []; collectErrors(page, errors)
// T27.8: after „Kommentar #1 zeigen“ the page (and with it the pin) waits for the PDF worker, as on a busy runner.
await lateWorkerReplies(page, /zeigen$/)
const sheet = n => page.locator(`.page[data-page-index="${n}"]`)
/** A comment with its pin's top-left corner at a page point (PDF points, y up). */
async function comment(n, x, y) {
  await chooseTool(page, 'Kommentieren')
  const target = sheet(n)
  await target.scrollIntoViewIfNeeded()
  const box = await target.boundingBox(), k = box.width / 595
  await target.click({ position: { x: x * k, y: (842 - y) * k } })
  await page.getByRole('textbox', { name: 'Kommentartext' }).fill(`Hinweis ${n + 1}`)
  await page.getByRole('button', { name: 'Fertig' }).click()
}
const textButton = () => topBar(page).getByRole('button', { name: 'Text ändern', exact: true })
const railSays = n => sourcePageButton(page, n).getAttribute('aria-description')

try {
  await page.goto(base)
  await pdfInput(page).setInputFiles({ name: 'locks.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(page)
  await comment(0, 80, 548)
  // T28.4: the first lock in this document is said once, quietly, with „Mehr dazu“.
  const lockNote = page.locator('.lock-note[data-visible]')
  await lockNote.waitFor()
  assert.match(await lockNote.innerText(), /Diesen Absatz kann „Text ändern“ nicht mehr ändern/)
  assert.ok(await lockNote.getByRole('button', { name: 'Mehr dazu', exact: true }).isVisible(), 'the note offers „Mehr dazu“')
  await lockNote.getByRole('button', { name: 'Hinweis zur Sperre schließen', exact: true }).click()
  await lockNote.waitFor({ state: 'detached' })
  await comment(1, 80, 708)
  await page.keyboard.press('Escape')

  // Document view: the rail notes the edits and, once the pages are analysed, the locked paragraphs.
  await page.waitForFunction(() => [1, 2].every(n => document.querySelector(`.page-rail [data-rail-index="${n - 1}"] .rail-page`)?.getAttribute('aria-description')?.includes('gesperrt')))
  assert.equal(await railSays(1), '1 Bearbeitung · Text ändern: 1 Absatz gesperrt, weil darauf etwas ergänzt ist')
  assert.equal(await railSays(2), '1 Bearbeitung · Text ändern: alle Absätze gesperrt, weil darauf etwas ergänzt ist')
  assert.equal(await pageRail(page).locator('.rail-edits').count(), 2, 'both pages show their edits')
  assert.equal(await pageRail(page).locator('.rail-lock').count(), 2, 'both pages show a lock')
  assert.equal(await pageRail(page).locator('.rail-lock-word').count(), 0, 'without the word „gesperrt“ outside Text ändern (T27.6)')
  assert.equal(await page.locator('.lock-note[data-visible]').count(), 0, 'the next lock in the same document is not said again (T28.4)')

  // The bar button names the limit before the mode is entered – only where nothing can be changed.
  await sourcePageButton(page, 2).click()
  await page.waitForFunction(() => document.querySelector('.toolbar [data-command="sourceText"]')?.getAttribute('aria-description')?.startsWith('Auf Seite 2'))
  assert.match(await textButton().getAttribute('aria-description'), /^Auf Seite 2 liegt auf dem einzigen Absatz eine Ergänzung/)
  assert.match(await textButton().getAttribute('data-tip'), /Auf Seite 2/)
  // T26.11: the lock sits on the icon, so neither the button nor the file name beside it changes width.
  const barWidths = () => page.evaluate(() => {
    const width = selector => Math.round(document.querySelector(selector).getBoundingClientRect().width * 10) / 10
    return { text: width('.toolbar [data-command="sourceText"]'), file: width('.toolbar .bar-file') }
  })
  const lockShown = () => page.waitForFunction(() => document.querySelector('.toolbar [data-command="sourceText"]')?.hasAttribute('data-limit'))
  const lockGone = () => page.waitForFunction(() => !document.querySelector('.toolbar [data-command="sourceText"]')?.hasAttribute('data-limit'))
  for (const width of [1440, 1280]) {
    await page.setViewportSize({ width, height: 1000 })
    await sourcePageButton(page, 2).click()
    await lockShown()
    await page.waitForTimeout(100)
    const locked = await barWidths()
    await sourcePageButton(page, 1).click()
    await lockGone()
    await page.waitForTimeout(100)
    const free = await barWidths()
    assert.ok(Math.abs(locked.text - free.text) <= 0.5 && Math.abs(locked.file - free.file) <= 0.5, `${width}: the lock widens nothing (${JSON.stringify({ locked, free })})`)
  }
  await page.setViewportSize({ width: 1440, height: 1000 })

  // Text ändern: the commented paragraph is locked and says why; the other one opens and is checked into the PDF.
  await chooseTool(page, 'Text ändern')
  await page.locator('.source-block-outline').first().waitFor()
  const locked = page.locator('.source-block-locked')
  await locked.first().waitFor()
  assert.equal(await locked.count(), 1, 'only the paragraph under the comment is locked')
  assert.match(await locked.textContent(), /Following paragraph/)
  assert.equal(await page.locator('.source-lock-badge').count(), 1, 'the lock is visible before any click')
  assert.equal(await page.locator('.source-edit-ghost').count(), 1, 'the comment\'s place shows on the page')
  const lockedHit = locked.getByRole('button')
  assert.match(await lockedHit.getAttribute('aria-label'), /^Zeile gesperrt, Kommentar #1 darauf: Following paragraph/)
  assert.equal(await page.locator('.source-correction .source-refuse').count(), 0, 'no refusal for the whole page')
  await lockedHit.click()
  const card = page.locator('.source-refuse-beside')
  await card.waitFor()
  assert.match(await card.innerText(), /Diesen Absatz kannst du nicht ändern, weil Kommentar #1 „Hinweis 1“ darauf liegt\./)
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Kommentar #1 neben den Absatz schieben', 'the way to the cause takes the focus')
  for (const name of ['Kommentar #1 zeigen', 'Stattdessen Textfeld darüberlegen']) assert.ok(await card.getByRole('button', { name, exact: true }).isVisible(), name)
  assert.equal(await page.locator('.source-inline').count(), 0, 'the locked paragraph does not open')
  await page.keyboard.press('Escape')
  await card.waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label')?.startsWith('Zeile gesperrt'), null, { timeout: 3000 }).catch(() => assert.fail('Esc returns to the paragraph'))
  assert.equal(await page.locator('.source-correction').count(), 1, 'Esc on the card does not end Text ändern')

  // Moving the comment beside the paragraph frees it: it opens at once, and Rückgängig puts the comment back.
  const pinAt = () => page.evaluate(() => { const b = document.querySelector('.source-edit-ghost')?.getBoundingClientRect(); return b && { x: Math.round(b.x), y: Math.round(b.y) } })
  const before = await pinAt()
  await lockedHit.click()
  await card.getByRole('button', { name: 'Kommentar #1 neben den Absatz schieben', exact: true }).click()
  await page.locator('.source-inline:not(.source-inline-passive)').waitFor()
  assert.equal(await page.locator('.source-block-locked').count(), 0, 'the paragraph is no longer locked')
  assert.match(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? ''), /^Absatz bearbeiten/, 'the freed paragraph is open for typing')
  await page.locator('.source-status').filter({ hasText: 'Kommentar #1 „Hinweis 1“ liegt jetzt neben dem Absatz.' }).waitFor()
  const after = await pinAt(), outline = await page.locator('.source-inline-frame').boundingBox()
  assert.ok(after.x > before.x && after.x >= outline.x + outline.width, `the pin moved beside the paragraph: ${JSON.stringify(before)} → ${JSON.stringify(after)}`)
  await page.screenshot({ path: `${artifacts}/locks-moved-1440.png` })
  await page.keyboard.press('ControlOrMeta+z')
  await card.waitFor()
  assert.equal(await page.locator('.source-block-locked').count(), 1, 'Rückgängig puts the comment back on the paragraph')
  assert.deepEqual(await pinAt(), before)
  assert.equal(await page.locator('.source-inline:not(.source-inline-passive)').count(), 0, 'the locked paragraph closes again')
  await page.keyboard.press('Escape')
  await card.waitFor({ state: 'detached' })

  // T25.2: the head's message belongs to the paragraph before; the next one clears it and the head keeps its height.
  const head = page.locator('.source-correction .source-head')
  const headBefore = (await head.boundingBox()).height, said = await page.locator('.source-status').textContent()
  await openInline(page, 'This paragraph')
  assert.equal(await page.locator('.source-status').textContent(), '', `the next paragraph clears „${said}“`)
  assert.ok(Math.abs((await head.boundingBox()).height - headBefore) <= 1, 'and the head keeps its height')
  await setInlineText(page, 'This paragraph has several short words that can flow naturally through the existing lines without moving the following paragraph.')
  await checkInPdf(page)
  assert.equal(await page.locator('.source-block-locked').count(), 1, 'after the change the commented paragraph is still locked')
  await page.screenshot({ path: `${artifacts}/locks-1440.png` })
  // In Text ändern the rail also notes the open state of the lock.
  assert.match(await railSays(2), /alle Absätze gesperrt/)
  // „Kommentar #1 zeigen“ ends Text ändern and selects the comment with its note open.
  await page.locator('.source-block-locked').getByRole('button').click()
  await card.getByRole('button', { name: 'Kommentar #1 zeigen', exact: true }).click()
  await page.locator('.source-correction').waitFor({ state: 'detached' })
  const pin = page.locator('.comment-pin[aria-expanded="true"]')
  await pin.waitFor()
  assert.equal(await pin.textContent(), '1')
  await page.waitForFunction(() => document.activeElement?.classList.contains('comment-pin'), null, { timeout: 3000 }).catch(() => assert.fail('the pin of the shown comment has the focus'))
  assert.equal(await page.getByRole('textbox', { name: 'Kommentartext' }).inputValue(), 'Hinweis 1', 'its note is open')
  await signatureLocksOne()
  await tapExplainsLock()
  assert.deepEqual(errors, [])
  console.log('source-text-locks-smoke passed')
} finally {
  await browser.close()
}

/** T28.4, the critique: a signature over the first of two paragraphs 16 pt apart locks that one only. Its note leads to the help. */
async function signatureLocksOne() {
  const pdf = await PDFDocument.create(), helvetica = await pdf.embedFont(StandardFonts.Helvetica)
  const sheet = pdf.addPage([595, 842])
  ;['Zwischen Anna Weber (Vermieterin) und Lena Hoffmann (Mieterin) wird folgender',
    'Mietvertrag über die Wohnung Gartenstraße 12, 2. Obergeschoss, geschlossen.',
    'Die Grundmiete beträgt 820 Euro monatlich, zahlbar bis zum dritten Werktag.',
    'Die Kaution beträgt drei Monatsmieten und wird auf das Konto der Vermieterin',
    'IBAN DE89 3704 0044 0532 0130 00, überwiesen. Nebenkosten werden jährlich',
    'nach Verbrauch abgerechnet. Haustiere sind nach Absprache erlaubt.'].forEach((text, i) => sheet.drawText(text, { x: 70, y: 708 - i * 16, size: 11, font: helvetica }))
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const signing = await context.newPage()
  collectErrors(signing, errors)
  await signing.goto(base)
  await pdfInput(signing).setInputFiles({ name: 'Unterschrift.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) })
  await pageReady(signing)
  await topBar(signing).getByRole('button', SIGN_BUTTON).click()
  await signatureDialog(signing).waitFor()
  const pad = await signatureSurface(signing).boundingBox()
  await signing.mouse.move(pad.x + pad.width * 0.15, pad.y + pad.height * 0.6)
  await signing.mouse.down()
  for (let step = 0; step < 24; step++) await signing.mouse.move(pad.x + pad.width * (0.15 + step * 0.028), pad.y + pad.height * (0.6 - Math.sin(step / 3) * 0.22))
  await signing.mouse.up()
  await setSignature(signing).click()
  await signatureDialog(signing).waitFor({ state: 'detached' })
  const first = signing.locator('.pages .page').first(), box = await first.boundingBox(), k = box.width / 595
  await signing.mouse.click(box.x + 150 * k, box.y + (842 - 690) * k)
  await signatureObjects(signing).first().waitFor()
  await signing.keyboard.press('Escape')
  await signing.waitForFunction(() => document.querySelector('.page-rail [data-rail-index="0"] .rail-page')?.getAttribute('aria-description')?.includes('gesperrt'))
  assert.equal(await sourcePageButton(signing, 1).getAttribute('aria-description'), '1 Bearbeitung · Text ändern: 1 Absatz gesperrt, weil darauf etwas ergänzt ist', 'the signature locks one paragraph, not two')
  const note = signing.locator('.lock-note[data-visible]')
  await note.waitFor()
  await note.getByRole('button', { name: 'Mehr dazu', exact: true }).click()
  await signing.getByRole('complementary', { name: 'Hilfe', exact: true }).locator('#help-text-aendern').waitFor()
  assert.match(await signing.locator('#help-text-aendern').innerText(), /Liegt eine Ergänzung auf einem Absatz/, '„Mehr dazu“ opens the help on locked paragraphs')
  assert.equal(await note.count(), 0, '„Mehr dazu“ ends the note')
  await chooseTool(signing, 'Text ändern')
  await signing.locator('.source-block-outline').first().waitFor()
  await signing.locator('.source-block-locked').first().waitFor()
  assert.equal(await signing.locator('.source-block-locked').count(), 1, 'in Text ändern one paragraph is locked')
  assert.match(await signing.locator('.source-block-locked').textContent(), /Zwischen Anna Weber/)
  await signing.screenshot({ path: `${artifacts}/locks-signature-1440.png` })
  await context.close()
}

/** T28.4: without hover, a tap on the locked „Text ändern“ tab (phone) or thumbnail (tablet) says what the lock means. */
async function tapExplainsLock() {
  for (const [width, height] of [[390, 844], [768, 1024]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true })
    const touch = await context.newPage()
    collectErrors(touch, errors)
    await touch.goto(base)
    await pdfInput(touch).setInputFiles({ name: 'locks.pdf', mimeType: 'application/pdf', buffer: input })
    await pageReady(touch)
    await chooseTool(touch, 'Kommentieren', 'tap')
    const target = touch.locator('.page[data-page-index="0"]'), box = await target.boundingBox(), k = box.width / 595
    await touch.touchscreen.tap(box.x + 80 * k, box.y + (842 - 548) * k)
    await touch.getByRole('textbox', { name: 'Kommentartext' }).fill('Hinweis')
    await touch.getByRole('button', { name: 'Fertig' }).tap()
    const hint = touch.locator('.lock-hint[data-visible]')
    if (width === 390) {
      // Only the commented paragraph of page 1 is locked: the tab shows no lock. Page 2 has one paragraph: comment it.
      await touch.locator('.pages').evaluate(el => el.querySelector('.page[data-page-index="1"]').scrollIntoView({ block: 'start' }))
      await touch.waitForTimeout(300)
      const second = touch.locator('.page[data-page-index="1"]'), on = await second.boundingBox()
      await touch.touchscreen.tap(on.x + 80 * k, on.y + (842 - 708) * k)
      await touch.getByRole('textbox', { name: 'Kommentartext' }).fill('Hinweis 2')
      await touch.getByRole('button', { name: 'Fertig' }).tap()
      const tab = tabBar(touch).getByRole('button', task('Text ändern'))
      await touch.waitForFunction(() => document.querySelector('.bar-tasks [data-command="sourceText"]')?.hasAttribute('data-limit'))
      await tab.tap()
      await hint.waitFor()
      assert.match(await hint.innerText(), /^Auf Seite 2 liegt auf dem einzigen Absatz eine Ergänzung/, `${width}: a tap on the locked tab says why`)
      await touch.locator('.source-correction').waitFor()
    } else {
      await touch.waitForFunction(() => document.querySelector('.page-rail [data-rail-index="0"] .rail-page')?.getAttribute('aria-description')?.includes('gesperrt'))
      await touch.keyboard.press('Escape')
      await sourcePageButton(touch, 1).tap()
      await hint.waitFor()
      assert.equal(await hint.innerText(), 'Text ändern: 1 Absatz gesperrt, weil darauf etwas ergänzt ist', `${width}: a tap on the locked thumbnail says why`)
    }
    const shown = await hint.boundingBox()
    assert.ok(shown.x >= 0 && shown.x + shown.width <= width && shown.y >= 0 && shown.y + shown.height <= height, `${width}: the explanation is on screen`)
    await touch.screenshot({ path: `${artifacts}/locks-tap-${width}.png` })
    await context.close()
  }
}
})
