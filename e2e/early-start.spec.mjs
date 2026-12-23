// qa: dev-server (test hooks, /src modules or page.route)
// The start page stands before the editor is loaded (Start.tsx): what is asked for meanwhile is done once it is there, the keyboard
// stays on its button, and an editor that does not arrive is said instead of leaving dead buttons.
import { collectErrors, pageReady, pdfInput } from './browser-helper.mjs'
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

const APP = /\/src\/ui\/App\.tsx/

test('early start', async ({ launchBrowser, baseURL, artifactDir }) => {
  const doc = await PDFDocument.create()
  doc.addPage([400, 500])
  const file = { name: 'frueh.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }
  const browser = await launchBrowser(), errors = []
  /** A page whose editor waits until `arrive()` is called. */
  const early = async (options = {}) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, vault: false, ...options })
    collectErrors(page, errors)
    let arrive
    const held = new Promise(resolve => { arrive = resolve })
    await page.route(APP, async route => { await held; await route.continue() })
    await page.goto(baseURL)
    await page.getByRole('heading', { name: 'Zuletzt bearbeitet' }).waitFor()
    return { page, arrive }
  }
  const loaded = page => page.getByRole('button', { name: 'Tresor einrichten' }).waitFor()

  await Promise.all([
    (async () => { // chosen before the editor is there
      const { page, arrive } = await early()
      const before = await page.locator('.start-open .drop').boundingBox()
      await page.screenshot({ path: `${artifactDir}/vor-dem-editor.png` })
      await pdfInput(page).setInputFiles(file)
      await page.getByText('PDF wird geöffnet …').waitFor()
      assert.deepEqual(await page.locator('.start-open .drop').boundingBox(), before)
      arrive()
      await pageReady(page)
      assert.match((await page.locator('header.toolbar').innerText()).replace(/\s/g, ''), /frueh\.pdf/)
    })(),
    (async () => { // the picker opened before, answered after the editor came
      const { page, arrive } = await early()
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'PDF öffnen', exact: true }).click()])
      arrive()
      await loaded(page)
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'PDF öffnen', 'the keyboard stays on its button')
      await chooser.setFiles(file)
      await pageReady(page)
    })(),
    (async () => { // help asked for early; dropped files are never opened by the browser itself
      const { page, arrive } = await early()
      const dropped = await page.evaluate(() => {
        const data = new DataTransfer()
        data.items.add(new File(['x'], 'a.txt', { type: 'text/plain' }))
        return !document.querySelector('.start').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }))
      })
      assert.equal(dropped, true)
      await page.getByRole('button', { name: 'Hilfe', exact: true }).click()
      await page.getByText('Der Editor lädt noch, gleich geht es weiter …').waitFor()
      arrive()
      await page.locator('#help-panel').waitFor()
    })(),
    (async () => { // the editor's file never arrives
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, vault: false })
      await page.route(APP, route => route.abort())
      await page.goto(baseURL)
      await page.getByRole('alert').getByText('Ein Teil der App konnte nicht geladen werden').waitFor()
    })(),
  ])
  assert.deepEqual(errors, [])
})
