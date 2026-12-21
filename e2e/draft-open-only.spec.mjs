// qa: dev-server (test hooks, /src modules or page.route)
// A tab that only opens a draft writes nothing: the tab working on the same draft goes on saving into it, without a
// conflict copy. Opening used to save the draft again, which the other tab took for a change made elsewhere.
import { chooseTool, collectErrors, openDrafts, pageReady, pdfInput, savedDrafts } from './browser-helper.mjs'
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('draft-open-only', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5199'
const doc = await PDFDocument.create()
doc.addPage([595, 842])
const input = Buffer.from(await doc.save())

const browser = await launchBrowser()
const errors = []
try {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } })
  // Without Web Locks (older browsers) every tab writes: the saver's own check keeps both versions. With them, a second tab
  // asks before it opens the same PDF (draft-one-tab).
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'locks', { get: () => undefined }))
  const a = await context.newPage(), b = await context.newPage()
  collectErrors(a, errors); collectErrors(b, errors)
  const addBox = async (page, at, text) => {
    await chooseTool(page, 'Ausfüllen')
    await page.locator('.page').first().click({ position: at })
    await page.waitForFunction(() => document.activeElement?.matches('.textbox textarea'))
    await page.keyboard.type(text)
    await page.keyboard.press('Escape')
  }
  const stored = async (page, text) => {
    const deadline = Date.now() + 15_000
    while (!(await savedDrafts(page)).some(draft => draft.overlays.some(overlay => overlay.text === text))) assert.ok(Date.now() < deadline, `${text} is saved`)
  }

  await a.goto(base)
  await pdfInput(a).setInputFiles({ name: 'nur-offen.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(a)
  await addBox(a, { x: 120, y: 120 }, 'Erste')
  await stored(a, 'Erste')

  // Tab B only opens the draft and looks at it, longer than the autosave waits.
  await b.goto(base)
  await openDrafts(b)
  await b.locator('.draft-open').first().click()
  await b.waitForFunction(() => document.querySelector('.textbox textarea')?.value === 'Erste')
  await b.waitForTimeout(1500)

  // Tab A goes on: its change lands in the same draft.
  await addBox(a, { x: 120, y: 320 }, 'Zweite')
  await stored(a, 'Zweite')
  const drafts = await savedDrafts(a)
  assert.equal(drafts.length, 1, `one draft, no conflict copy: ${drafts.length}`)
  assert.deepEqual(drafts[0].overlays.map(overlay => overlay.text).filter(Boolean).sort(), ['Erste', 'Zweite'])
  assert.deepEqual(errors, [])
  console.log('PASS draft-open-only: ein Tab, der einen Entwurf nur öffnet, schreibt nichts; der andere Tab speichert ohne Konfliktkopie weiter.')
} finally { await browser.close() }
})
