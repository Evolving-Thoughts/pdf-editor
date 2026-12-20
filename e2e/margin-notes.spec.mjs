// T25.3: notes and states never lie on the text. Comment notes stand in the column beside the page (on the page only the pin),
// states in „Text ändern“ („Gesperrt · …“, „Offen · …“, „Geprüft · passt“, the room flag) in the column or on free paper,
// else only as a mark at the page edge. Checked against the boxes of the page's text at 1440, 1280 and 768 with the panel and
// on a phone. The rail shows where on a page the edits lie, its notes stand under the thumbnail, not on it.
// T26.7: at 1280 with the panel the page keeps its place and the notes go to the strip under it (note-strip-smoke); the
// states of „Text ändern“ keep their column there, left of the page, which stands where the document has it (T26.13b).
// T26.8: the label of a pending area that ends inside a word („Schneidet ein Wort an“), the note on hover at a pin without the
// column, the hints on hover in „Text ändern“ and the search docked under the pages touch no text either.
// T26.14: leaving a changed paragraph re-renders the pages; the page of „Text ändern“ keeps its shifted place meanwhile.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/margin-notes-smoke.mjs
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chooseTool, collectErrors, openFoil, pageReady, pdfInput, returnToSelection, zoomButton } from './browser-helper.mjs'
import { inlineInput, openInline, setInlineText } from './source-inline-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('margin-notes', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://localhost:5199'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/margin-notes-smoke'
mkdirSync(artifacts, { recursive: true })

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold)
const sheet = doc.addPage([595, 842])
sheet.drawText('Mietvertrag', { x: 70, y: 760, size: 20, font: bold })
sheet.drawText('§ 1 Mietsache', { x: 70, y: 710, size: 13, font: bold })
sheet.drawText('Vermietet wird die Wohnung im zweiten Obergeschoss links, bestehend aus drei\nZimmern, Küche, Bad und Balkon, zur Nutzung als Wohnraum für zwei Personen.', { x: 70, y: 688, size: 11, font, lineHeight: 16 })
sheet.drawText('§ 2 Miete', { x: 70, y: 630, size: 13, font: bold })
sheet.drawText('Die Grundmiete beträgt 850 Euro monatlich. Dazu kommen Vorauszahlungen auf die\nBetriebskosten von 180 Euro. Die Miete ist bis zum dritten Werktag zu zahlen auf\ndas Konto IBAN DE89 3704 0044 0532 0130 00 bei der Sparkasse.', { x: 70, y: 608, size: 11, font, lineHeight: 16 })
sheet.drawText('§ 3 Kaution', { x: 70, y: 530, size: 13, font: bold })
sheet.drawText('Die Mieterin leistet eine Kaution in Höhe von drei Nettokaltmieten. Sie kann in drei\ngleichen Raten gezahlt werden.', { x: 70, y: 508, size: 11, font, lineHeight: 16 })
const input = Buffer.from(await doc.save())

const errors = []
const browser = await launchBrowser()

/** Boxes of the visible elements that must keep off the text, and the ones they touch. */
async function onText(page, cover, text) {
  return page.evaluate(([coverSelector, textSelector]) => {
    const seen = el => { const r = el.getBoundingClientRect(), style = getComputedStyle(el); return r.width > 2 && r.height > 2 && style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.05 }
    const texts = [...document.querySelectorAll(textSelector)].filter(el => el.textContent.trim() && seen(el)).map(el => ({ text: el.textContent.trim().slice(0, 30), box: el.getBoundingClientRect() }))
    const meets = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
    const covers = [...document.querySelectorAll(coverSelector)].filter(seen)
    return { count: covers.length, over: covers.flatMap(el => texts.filter(t => meets(el.getBoundingClientRect(), t.box)).map(t => `${el.textContent.trim().slice(0, 30)} → ${t.text}`)) }
  }, [cover, text])
}

/** What the docked search covers: lines shown in the pages' view, notes in the column, the current hit. */
async function underSearch(page) {
  return page.evaluate(() => {
    const bar = document.querySelector('.search-window').getBoundingClientRect(), view = document.querySelector('.pages').getBoundingClientRect()
    const meets = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
    const shown = r => ({ left: Math.max(r.left, view.left), top: Math.max(r.top, view.top), right: Math.min(r.right, view.right), bottom: Math.min(r.bottom, view.bottom) })
    const boxes = selector => [...document.querySelectorAll(selector)].map(el => ({ text: el.textContent.trim().slice(0, 30), box: shown(el.getBoundingClientRect()) }))
      .filter(item => item.text && item.box.right > item.box.left && item.box.bottom > item.box.top)
    const lines = boxes('.pages .textLayer span')
    return {
      lines: lines.length,
      over: [...lines, ...boxes('.margin-note'), ...boxes('[data-search-active=true]').map(hit => ({ ...hit, text: 'Treffer' }))].filter(item => meets(item.box, bar)).map(item => item.text),
      active: document.querySelectorAll('[data-search-active=true]').length,
    }
  })
}

const cases = [
  { name: '1440+panel', width: 1440, height: 900, panel: true, column: true },
  { name: '1280+panel', width: 1280, height: 900, panel: true, column: false, states: 'left' },
  { name: '768+panel', width: 768, height: 1000, panel: true, column: false },
  { name: '390', width: 390, height: 844, phone: true, column: false },
]
try {
  for (const view of cases) {
    const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, ...(view.phone ? { isMobile: true, hasTouch: true } : {}) })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    collectErrors(page, errors)
    const act = view.phone ? 'tap' : 'click'
    await page.goto(base)
    await pdfInput(page).setInputFiles({ name: 'Mietvertrag.pdf', mimeType: 'application/pdf', buffer: input })
    await pageReady(page)
    if (view.panel && !(await page.locator('#foil-panel:not([data-collapsed])').count())) await openFoil(page)
    await page.waitForTimeout(700)

    // Comments on the text: the title, § 2 (two close together, so their notes have to stack) and § 3; § 1 stays free for Text ändern.
    const notes = [[100, 772, 'Titel mit Datum ergänzen?'], [130, 604, 'Grundmiete 850 Euro prüfen'], [200, 590, 'IBAN gegenprüfen'], [300, 506, 'Kaution klären']]
    for (const [x, y, text] of notes) {
      await chooseTool(page, 'Kommentieren', act)
      const target = page.locator('.pages .page').first()
      const box = await target.boundingBox(), k = box.width / 595
      await page.mouse.click(box.x + x * k, box.y + (842 - y) * k)
      await page.getByRole('textbox', { name: 'Kommentartext' }).fill(text)
      await page.getByRole('button', { name: 'Fertig', exact: true })[act]()
      await page.keyboard.press('Escape')
    }
    await page.waitForTimeout(300)
    await page.locator('.pages .page').first().scrollIntoViewIfNeeded()
    const pins = await page.locator('.comment-pin').count()
    assert.equal(pins, 4, `${view.name}: four pins`)
    const marginNotes = await onText(page, '.margin-note, .comment-preview', '.pages .textLayer span')
    if (view.column) {
      assert.equal(marginNotes.count, 4, `${view.name}: every note stands in the column`)
      const stacked = await page.locator('.margin-note').evaluateAll(els => els.map(el => el.getBoundingClientRect()).sort((a, b) => a.top - b.top).every((box, i, all) => !i || all[i - 1].bottom <= box.top + 0.5))
      assert.ok(stacked, `${view.name}: notes close together are stacked, not on each other`)
    } else {
      assert.equal(marginNotes.count, 0, `${view.name}: no column, only the pins`)
      assert.equal(await page.locator('.note-strip-row').count(), 4, `${view.name}: the notes stand in the strip under the page`)
    }
    assert.deepEqual(marginNotes.over, [], `${view.name}: no note lies on the text`)
    // Screen readers: the pin names its note, the column is hidden.
    assert.equal(await page.getByRole('button', { name: 'Kommentar 2: Grundmiete 850 Euro prüfen' }).count(), 1, `${view.name}: the pin carries the note`)
    if (view.column) assert.equal(await page.locator('.comment-margin').first().getAttribute('aria-hidden'), 'true')
    await page.screenshot({ path: `${artifacts}/${view.name}-notes.png` })

    // T26.8: without the column the note shows beside the lines on hover, not over them.
    await returnToSelection(page)
    await page.locator('.pages .textLayer span').first().waitFor()
    if (!view.phone && !view.column) {
      for (let i = 0; i < 4; i++) {
        const pin = await page.locator('.comment-pin').nth(i).boundingBox()
        await page.mouse.move(pin.x + pin.width / 2, pin.y + pin.height / 2)
        await page.waitForTimeout(150)
        const preview = await onText(page, '.comment-preview', '.pages .textLayer span')
        assert.equal(preview.count, 1, `${view.name}: pin ${i + 1} shows its note on hover`)
        assert.deepEqual(preview.over, [], `${view.name}: the note of pin ${i + 1} on hover lies on no text`)
      }
      await page.mouse.move(1, 1)
    }

    // T26.8: the search docks under the pages – on wide views it covers no note in the column, narrow it is one row; no line
    // shown in the pages, and never the current hit, lies under it.
    if (view.phone) await page.getByRole('button', { name: 'Suchen', exact: true }).tap()
    else await page.keyboard.press('Control+f')
    await page.getByRole('textbox', { name: 'Suchtext', exact: true }).fill('Miete')
    await page.locator('[data-search-active=true]').waitFor()
    for (let step = 0; step < 3; step++) {
      await page.getByRole('button', { name: 'Nächster Treffer', exact: true })[act]()
      await page.waitForTimeout(250)
      const covered = await underSearch(page)
      assert.ok(covered.lines > 0 && covered.active === 1, `${view.name}: lines and the current hit are measured: ${JSON.stringify(covered)}`)
      assert.deepEqual(covered.over, [], `${view.name}: the search covers no line, note or hit (step ${step + 1})`)
    }
    const row = await page.locator('.search-window').evaluate(el => {
      const box = el.getBoundingClientRect(), input = el.querySelector('.search-query input').getBoundingClientRect()
      return { height: box.height, sameRow: [...el.querySelectorAll('.search-controls button')].every(b => Math.abs(b.getBoundingClientRect().top - input.top) < 2) }
    })
    assert.ok(row.sameRow, `${view.name}: query, arrows and close share one row`)
    if (view.width < 1024) {
      assert.ok(row.height <= 64, `${view.name}: narrow, the search is one row: ${row.height}`)
      await page.getByRole('button', { name: 'Weitere Suchoptionen', exact: true })[act]()
      await page.getByRole('checkbox', { name: 'Nur ganze Wörter', exact: true }).waitFor()
      await page.waitForTimeout(250)
      const opened = await underSearch(page)
      assert.deepEqual(opened.over, [], `${view.name}: with its options open the search still covers no line or hit`)
    }
    await page.screenshot({ path: `${artifacts}/${view.name}-search.png` })
    await page.getByRole('button', { name: 'Suche schließen', exact: true })[act]()
    await page.locator('.search-window').waitFor({ state: 'detached' })

    // T26.8: an area ending inside „0532“ (Alt draws freely): its label stands in the column, on free paper or as a bar at the edge.
    await chooseTool(page, 'Schwärzen', act)
    {
      const box = await page.locator('.pages .page').first().boundingBox(), k = box.width / 595, line = 842 - 576
      await page.keyboard.down('Alt')
      await page.mouse.move(box.x + 160 * k, box.y + (line - 10) * k)
      await page.mouse.down()
      await page.mouse.move(box.x + 300 * k, box.y + (line + 3) * k, { steps: 5 })
      await page.mouse.up()
      await page.keyboard.up('Alt')
    }
    await page.locator('.redaction-overlay[data-cover="partial"]').waitFor()
    await page.keyboard.press('Escape')
    await returnToSelection(page)
    await page.locator('.pages .textLayer span').first().waitFor()
    await page.locator('.redaction-cut-badge, .redaction-cut-mark').first().waitFor()
    const label = await onText(page, '.redaction-cut-badge, .redaction-cut-mark', '.pages .textLayer span')
    assert.deepEqual(label.over, [], `${view.name}: the label of the area lies on no text`)
    const placed = await page.locator('.redaction-cut-badge, .redaction-cut-mark').first().evaluate(el => el.dataset.place ?? 'mark')
    if (view.column) assert.equal(placed, 'margin', `${view.name}: with the column the label stands in it`)
    if (placed !== 'mark') assert.match(await page.locator('.redaction-cut-badge').first().textContent(), /^Schneidet ein Wort an$/)
    assert.match(await page.locator('.redaction-overlay').first().evaluate(el => document.getElementById(el.getAttribute('aria-describedby'))?.textContent), /^Schneidet ein Wort an/,
      `${view.name}: screen readers hear it at the area`)
    await page.screenshot({ path: `${artifacts}/${view.name}-label.png` })
    await page.getByRole('button', { name: 'Rückgängig', exact: true }).first()[act]()
    await page.locator('.redaction-overlay').waitFor({ state: 'detached' })

    // The rail (not on phones, and not at 768 with the panel): marks where the edits lie, its notes under the thumbnail.
    if (await page.locator('.page-rail').isVisible()) {
      const rail = await page.evaluate(() => {
        const sheetBox = document.querySelector('.rail-sheet').getBoundingClientRect()
        const meets = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
        return {
          marks: [...document.querySelectorAll('.rail-places i')].map(i => (i.getBoundingClientRect().top - sheetBox.top) / sheetBox.height),
          onSheet: [...document.querySelectorAll('.rail-edits, .rail-lock, .rail-mark, .rail-places i')].filter(el => meets(el.getBoundingClientRect(), sheetBox)).map(el => el.className),
        }
      })
      assert.equal(rail.marks.length, 3, `${view.name}: the rail marks three places (two notes in § 2 are one mark): ${JSON.stringify(rail.marks)}`)
      assert.ok(rail.marks.every((at, i) => at > 0.05 && at < 0.5 && (!i || at > rail.marks[i - 1])), `${view.name}: at the heights of the edits: ${JSON.stringify(rail.marks)}`)
      assert.deepEqual(rail.onSheet, [], `${view.name}: nothing covers the thumbnail`)
    }

    // Text ändern: states beside their paragraphs, never on a glyph.
    await chooseTool(page, 'Text ändern', act)
    await page.locator('.source-block-locked').first().waitFor()
    await page.waitForTimeout(300)
    const states = () => onText(page, '.source-flag, .source-tag', '.source-run-hit')
    let found = await states()
    assert.deepEqual(found.over, [], `${view.name}: no lock label on the text`)
    // T26.8: the hints on hover stand in the column or beside the lines, never over them.
    if (!view.phone) {
      const hits = page.locator('.source-run-hit[tabindex="0"]')
      for (let i = 0, n = await hits.count(); i < n; i++) {
        const b = await hits.nth(i).boundingBox()
        if (!b) continue
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
        await page.waitForTimeout(150)
        const hint = await states()
        assert.deepEqual(hint.over, [], `${view.name}: the hint on hover at paragraph ${i + 1} lies on no text`)
      }
      await page.mouse.move(1, 1)
    }
    if (view.column || view.states) assert.equal(await page.locator('.source-flag[data-tone="lock"][data-place="margin"]:visible').count(), 3, `${view.name}: each lock explains itself in the column`)
    if (view.states === 'left') {
      const side = await page.evaluate(() => {
        const sheet = document.querySelector('.source-page-stage canvas').getBoundingClientRect(), view = document.querySelector('.source-scroller').getBoundingClientRect()
        return [...document.querySelectorAll('.source-flag[data-tone="lock"][data-place="margin"]')].map(el => { const r = el.getBoundingClientRect(); return { left: r.left - view.left, right: r.right, page: sheet.left } })
      })
      assert.ok(side.every(flag => flag.right <= flag.page - 8 && flag.left >= 0), `${view.name}: the lock labels stand left of the page, whole in the view (${JSON.stringify(side)})`)
    }
    // T26.14: zoomed in at 1280 the page stands shifted; leaving the changed paragraph re-renders the pages, the page stays put.
    const stage = () => page.locator('.source-page-stage:not(.source-page-loading)').waitFor()
    if (view.states === 'left') {
      await zoomButton(page, 'in').click()
      await stage()
      await page.waitForTimeout(600)
      const shift = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.workspace')).getPropertyValue('--source-shift')))
      assert.ok(shift > 0, `${view.name}: zoomed in, the page of „Text ändern“ stands shifted (${shift})`)
    }
    await openInline(page, 'Vermietet')
    await setInlineText(page, 'Vermietet wird die Wohnung im zweiten Obergeschoss rechts, bestehend aus drei Zimmern, Küche, Bad und Balkon.')
    await page.waitForTimeout(300)
    found = await states()
    assert.deepEqual(found.over, [], `${view.name}: the room flag lies on no text`)
    // On the phone the paragraph's zoom closes here, so the page moves on purpose.
    const xs = view.phone ? Promise.resolve([0]) : page.evaluate(() => new Promise(resolve => {
      const seen = new Set(), start = performance.now()
      const look = () => {
        seen.add(Math.round(document.querySelector('.source-page-stage').getBoundingClientRect().x))
        if (performance.now() - start < 2500) requestAnimationFrame(look); else resolve([...seen])
      }
      look()
    }))
    await inlineInput(page).focus()
    await page.keyboard.press('Escape')
    await page.locator('.source-flag-checked').waitFor({ state: 'attached' })
    await page.locator('.source-selection-layer[data-analysis-state="ready"]').waitFor()
    const moved = await xs
    assert.equal(moved.length, 1, `${view.name}: the page stays put while the change is checked (${moved})`)
    if (view.states === 'left') {
      await zoomButton(page, 'out').click()
      await stage()
    }
    await page.waitForTimeout(300)
    found = await states()
    assert.deepEqual(found.over, [], `${view.name}: „Geprüft · passt“ lies on no text`)
    await openInline(page, 'Vermietet')
    await setInlineText(page, 'Vermietet wird die Wohnung im zweiten Obergeschoss rechts, bestehend aus drei Zimmern, Küche, Bad und Balkon. ' + 'Noch mehr Worte, die nicht mehr passen. '.repeat(6))
    await page.waitForTimeout(300)
    await inlineInput(page).focus()
    await page.keyboard.press('Escape')
    const open = page.locator('.source-flag[data-tone="bad"]').filter({ hasText: /^Offen · / })
    await open.waitFor({ state: 'attached' })
    await page.waitForTimeout(400)
    found = await states()
    assert.deepEqual(found.over, [], `${view.name}: „Offen · …“ lies on no text`)
    const place = await open.getAttribute('data-place')
    if (view.column || view.states) assert.equal(place, 'margin', `${view.name}: „Offen“ stands in the column`)
    else if (place === 'mark' || place === 'none') assert.ok(await page.locator('.source-marks .source-mark-bar').count(), `${view.name}: without free paper a mark at the page edge`)
    await page.screenshot({ path: `${artifacts}/${view.name}-states.png` })
    console.log(`PASS ${view.name}: ${marginNotes.count} notes in the column, states (${place}) off the text`)
    await context.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
})
