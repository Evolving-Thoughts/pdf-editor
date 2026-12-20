// qa: dev-server (test hooks, /src modules or page.route)
// Codex 12: a first load whose app files do not arrive (connection cut) shows help and a way to load again, not an empty page;
// a normal start replaces the loading note with the app. Works against the dev server and a build alike.
import { collectErrors } from './browser-helper.mjs'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('boot', async ({ launchBrowser, baseURL }) => {
const url = baseURL ?? 'http://localhost:5193'

const browser = await launchBrowser()
const errors = []
try {
  const context = await browser.newContext({ viewport: { width: 800, height: 700 }, serviceWorkers: 'block' })
  const page = await context.newPage()
  collectErrors(page, errors)

  // The app's script is cut off: the page says so and offers to load again.
  await page.route(url => /\/(src\/main\.tsx|assets\/index-[^/]+\.js)$/.test(url.pathname), route => route.abort('internetdisconnected'))
  await page.goto(url)
  await page.getByText('Die App wurde nicht vollständig geladen', { exact: false }).waitFor({ timeout: 20_000 })
  const again = page.getByRole('button', { name: 'Neu laden', exact: true })
  await again.waitFor()

  // The connection is back: „Neu laden“ starts the app, the note is gone.
  await page.unrouteAll()
  await again.click()
  await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 30_000 })
  assert.equal(await page.locator('#boot').count(), 0, 'the loading note is replaced by the app')

  assert.deepEqual(errors.filter(error => !/main\.tsx|index-|ERR_INTERNET_DISCONNECTED|Failed to load|net::/i.test(String(error))), [])
  console.log('PASS boot: abgerissener erster Ladevorgang zeigt Hilfe mit „Neu laden“, danach startet die App')
} finally {
  await browser.close()
}
})
