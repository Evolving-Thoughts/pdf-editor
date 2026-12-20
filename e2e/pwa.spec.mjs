// qa: dev-server (test hooks, /src modules or page.route)
// T39.2: the built app installs, starts and works without a network, and a new version waits while a document is open.
// Serves dist itself (after npm run build or build:pages, at the base the build was made for), so it can change sw.js to
// stand for a new version and switch the network off by closing the server.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile, stat, mkdir } from 'node:fs/promises'
import { resolve, extname, sep, join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync } from 'node:fs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chooseTool, clickExport, collectErrors, pageReady, pdfInput } from './browser-helper.mjs'
import { confirmDefaultExport } from './export-smoke-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('pwa', async ({ launchBrowser }) => {
const dist = resolve('dist')
const html = await readFile(join(dist, 'index.html'), 'utf8').catch(() => '')
assert.ok(html, 'Build first: npm run build (or build:pages)')
const prefix = html.includes('/pdf-editor/assets/') ? '/pdf-editor/' : '/'
const out = process.env.SMOKE_ARTIFACT_DIR ?? mkdtempSync(join(tmpdir(), 'pdf-editor-pwa-'))
await mkdir(out, { recursive: true })
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' }
/** How many builds later sw.js claims to be: a new version, as a new build with other files would have. */
let later = 0
const sockets = new Set()
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    if (req.method !== 'GET' || !path.startsWith(prefix)) { res.writeHead(404).end(); return }
    const file = resolve(dist, path.slice(prefix.length) || 'index.html')
    if (!file.startsWith(dist + sep) || !(await stat(file)).isFile()) { res.writeHead(404).end(); return }
    let body = await readFile(file)
    if (file === join(dist, 'sw.js')) body = Buffer.from(body.toString().replace(/const VERSION = "([0-9a-f]+)"/, (_, version) => `const VERSION = "${later ? `${version}-${later}` : version}"`))
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' })
    res.end(body)
  } catch { res.writeHead(404).end() }
})
server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)) })
await new Promise(done => server.listen(0, '127.0.0.1', done))
const origin = `http://127.0.0.1:${server.address().port}`
const app = origin + prefix

const appCaches = page => page.evaluate(async () => (await caches.keys()).filter(name => name.startsWith('pdf-editor-app-')).sort())
const controlled = page => page.waitForFunction(() => !!navigator.serviceWorker.controller)
const newVersion = async page => {
  later++
  await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update() })
}

let browser
try {
  browser = await launchBrowser()
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  const errors = []
  collectErrors(page, errors)

  // Installable: manifest with icons and a start inside the base path.
  await page.goto(app)
  const manifestHref = await page.locator('link[rel=manifest]').getAttribute('href')
  assert.equal(manifestHref, `${prefix}manifest.webmanifest`)
  const manifest = await (await fetch(origin + manifestHref)).json()
  assert.equal(new URL(manifest.start_url, origin + manifestHref).href, app)
  assert.equal(new URL(manifest.scope, origin + manifestHref).href, app)
  assert.equal(manifest.display, 'standalone')
  for (const icon of manifest.icons) assert.equal((await fetch(new URL(icon.src, origin + manifestHref))).status, 200, icon.src)
  assert.ok(manifest.icons.some(icon => icon.sizes === '512x512' && icon.purpose === 'maskable'))

  // First visit: the service worker keeps the app's own files, and nothing else.
  await controlled(page)
  assert.equal(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL), `${app}sw.js`)
  const [first] = await appCaches(page)
  assert.ok(first, 'The app cache exists')
  const kept = await page.evaluate(async name => (await (await caches.open(name)).keys()).map(request => request.url), first)
  assert.ok(kept.includes(`${app}index.html`) && kept.some(url => url.includes('/assets/')) && kept.some(url => url.includes('/pdfjs/')))
  assert.ok(kept.every(url => url.startsWith(app)), 'Only files under the base path')
  assert.ok(!kept.some(url => url.includes('/ocr/')), 'Text recognition data is kept on first use, not with the app')
  // Codex 12: the start page says that the app is ready without a network.
  await page.getByText('Die App läuft auf diesem Gerät auch ohne Internet.', { exact: true }).waitFor({ timeout: 15_000 })

  // A new version while a document is open waits, and the document stays.
  const doc = await PDFDocument.create()
  doc.addPage([600, 800]).drawText('PWA fixture', { x: 50, y: 700, size: 20, font: await doc.embedFont(StandardFonts.Helvetica) })
  const bytes = Buffer.from(await doc.save())
  await pdfInput(page).setInputFiles({ name: 'offline.pdf', mimeType: 'application/pdf', buffer: bytes })
  await pageReady(page)
  await page.evaluate(() => { window.__sameLoad = true })
  await newVersion(page)
  const notice = page.locator('.app-update')
  await notice.waitFor()
  assert.match(await notice.textContent(), /Neue Version bereit/)
  assert.equal(await page.evaluate(() => window.__sameLoad), true, 'No reload in the middle of the work')
  assert.equal(await page.locator('.page canvas').count() > 0, true)
  await page.screenshot({ path: join(out, 'update-waits.png') })

  // „Neu laden“ lets it take over; the page reloads once.
  await Promise.all([page.waitForEvent('load'), notice.getByRole('button', { name: 'Neu laden', exact: true }).click()])
  await page.locator('.start').waitFor()
  assert.equal(await page.evaluate(() => window.__sameLoad), undefined)
  await controlled(page)
  const second = await appCaches(page)
  assert.equal(second.length, 2, 'The version before stays one round for tabs still on it')

  // Without an open document a new version takes over at once.
  await page.evaluate(() => { window.__sameLoad = true })
  await Promise.all([page.waitForEvent('load', { timeout: 30000 }), newVersion(page)])
  await page.locator('.start').waitFor()
  const third = await appCaches(page)
  assert.equal(third.length, 2, 'Older versions are removed')
  assert.ok(!third.includes(first), 'The first version is gone')

  // Offline: the server is gone; the app starts, opens, edits and exports a PDF.
  await new Promise(done => { server.close(done); for (const socket of sockets) socket.destroy() })
  await page.reload()
  await page.locator('.start').waitFor()
  await pdfInput(page).setInputFiles({ name: 'offline.pdf', mimeType: 'application/pdf', buffer: bytes })
  await pageReady(page)
  await chooseTool(page, 'Ausfüllen')
  await page.locator('.page').first().click({ position: { x: 200, y: 300 } })
  await page.keyboard.type('Ohne Netz')
  await page.keyboard.press('Escape')
  const download = page.waitForEvent('download')
  await clickExport(page)
  await confirmDefaultExport(page)
  const file = join(out, 'offline-export.pdf')
  await (await download).saveAs(file)
  const exported = await PDFDocument.load(await readFile(file))
  assert.equal(exported.getPageCount(), 1)
  await page.screenshot({ path: join(out, 'offline.png') })
  assert.deepEqual(errors.filter(text => !/Failed to load resource|ERR_CONNECTION_REFUSED|ERR_INTERNET_DISCONNECTED/.test(text)), [])
  await context.close()
  console.log(`pwa smoke: ok (${prefix}, artifacts in ${out})`)
} finally {
  await browser?.close()
  server.close()
}
})
