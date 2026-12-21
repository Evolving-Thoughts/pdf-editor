// qa: dev-server (test hooks, /src modules or page.route)
// Gemini review 2 (round 4): a save that finds the draft changed in another tab goes on as a conflict copy under a new id. The
// pages must stay mounted meanwhile: text being typed in a box when the copy is saved stays in it.
import { chooseTool, collectErrors, openDrafts, pageReady, pdfInput, savedDrafts } from './browser-helper.mjs'
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('draft-conflict-typing', async ({ launchBrowser, baseURL }) => {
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
    if (text) await page.keyboard.type(text)
  }
  const texts = page => page.locator('.textbox textarea').evaluateAll(areas => areas.map(area => area.value))
  const stored = async (page, text) => {
    const deadline = Date.now() + 15_000
    while (!(await savedDrafts(page)).some(draft => draft.overlays.some(overlay => overlay.text === text))) assert.ok(Date.now() < deadline, `${text} is saved`)
  }

  await a.goto(base)
  await pdfInput(a).setInputFiles({ name: 'konflikt.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(a)
  await addBox(a, { x: 120, y: 120 }, 'Erste')
  await a.keyboard.press('Escape')
  await stored(a, 'Erste')

  // Tab B opens the same draft and saves a change to it: tab A's next save finds a state it does not know.
  await b.goto(base)
  await openDrafts(b)
  await b.locator('.draft-open').first().click()
  await b.waitForFunction(() => document.querySelector('.textbox textarea')?.value === 'Erste')
  await addBox(b, { x: 300, y: 120 }, 'Aus B')
  await b.keyboard.press('Escape')
  await stored(b, 'Aus B')

  // Tab A places a box and types: the autosave of the new box saves a conflict copy while the text is still being typed.
  await addBox(a, { x: 120, y: 320 }, 'Hallo')
  const deadline = Date.now() + 15_000
  while ((await savedDrafts(a)).length < 2) assert.ok(Date.now() < deadline, 'the conflict copy is saved')
  await a.keyboard.type(' Welt')
  await a.keyboard.press('Escape')
  assert.ok((await texts(a)).includes('Hallo Welt'), `typed text stays: ${(await texts(a)).join(' | ')}`)
  assert.deepEqual(errors, [])
  console.log('PASS draft-conflict-typing: während eine Konfliktkopie gespeichert wird, bleibt der gerade getippte Text im Feld.')
} finally { await browser.close() }
})
