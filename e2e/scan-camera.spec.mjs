// qa: dev-server (test hooks, /src modules or page.route)
// Codex 8, Gemini 9: the camera of the scan dialog stops on its own (screen lock, permission taken back, another app took it).
// The dialog says so, keeps the pages taken so far and starts the camera again on „Kamera verwenden“. A photo chosen while the
// camera runs stops it (its light goes out), and closing the dialog stops every track. Needs a browser with a camera API.
import { collectErrors } from './browser-helper.mjs'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('scan-camera', async ({ launchBrowser, baseURL }) => {
const url = baseURL ?? 'http://localhost:5193'

/** A camera played by a canvas: a light sheet on a dark table. Every stream it hands out is kept for the test. */
const FAKE_CAMERA = `
  window.__streams = []
  if (navigator.mediaDevices?.getUserMedia) navigator.mediaDevices.getUserMedia = async () => {
    const canvas = document.createElement('canvas'); canvas.width = 800; canvas.height = 700
    const draw = () => {
      const g = canvas.getContext('2d')
      g.fillStyle = '#3a3029'; g.fillRect(0, 0, 800, 700)
      g.fillStyle = '#f2f2ee'; g.beginPath(); g.moveTo(230, 60); g.lineTo(600, 90); g.lineTo(640, 650); g.lineTo(170, 620); g.closePath(); g.fill()
      g.fillStyle = '#222'; for (let y = 160; y < 560; y += 30) g.fillRect(260, y, 280, 6)
    }
    draw(); setInterval(draw, 100)
    const stream = canvas.captureStream(10)
    window.__streams.push(stream)
    return stream
  }`

const browser = await launchBrowser()
const errors = []
try {
  const context = await browser.newContext({ viewport: { width: 1000, height: 1000 } })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.addInitScript(FAKE_CAMERA)
  await page.goto(url)
  if (!await page.evaluate(() => !!navigator.mediaDevices?.getUserMedia)) {
    console.log('SKIP scan-camera: dieser Browser hat keine Kamera-Schnittstelle')
    test.skip(true, 'dieser Browser hat keine Kamera-Schnittstelle')
  }
  const dialog = page.getByRole('dialog', { name: 'Scannen', exact: true })
  const btn = name => dialog.getByRole('button', { name, exact: true })
  const live = () => page.evaluate(() => window.__streams.flatMap(stream => stream.getVideoTracks()).filter(track => track.readyState === 'live').length)

  await page.getByRole('button', { name: 'Mit der Kamera scannen', exact: true }).click()
  await btn('Kamera verwenden').click()
  await btn('Aufnehmen').click({ timeout: 10_000 })
  await dialog.getByText('Blattkanten erkannt.', { exact: false }).waitFor({ timeout: 20_000 })
  await btn('Seite übernehmen').click()
  await dialog.getByRole('heading', { name: 'Gescannt: 1 Seite', exact: true }).waitFor({ timeout: 20_000 })
  await btn('Aufnehmen').waitFor()
  // Claude 10: the pages are held only in memory; the dialog says so honestly.
  await dialog.getByText('Die gescannten Seiten liegen nur in diesem Fenster', { exact: false }).waitFor()

  // The phone locks, the camera track ends: the dialog says so and keeps the page; the camera starts again.
  await page.evaluate(() => { const track = window.__streams.at(-1).getVideoTracks()[0]; track.stop(); track.dispatchEvent(new Event('ended')) })
  await dialog.getByRole('alert').filter({ hasText: 'Die Kamera wurde unterbrochen' }).waitFor()
  assert.equal(await btn('Aufnehmen').count(), 0, 'no capture from a dead camera')
  await dialog.getByRole('heading', { name: 'Gescannt: 1 Seite', exact: true }).waitFor()
  assert.equal(await live(), 0)
  await btn('Kamera verwenden').click()
  await btn('Aufnehmen').click({ timeout: 10_000 })
  await dialog.getByText('Blattkanten erkannt.', { exact: false }).waitFor({ timeout: 20_000 })
  await btn('Seite übernehmen').click()
  await dialog.getByRole('heading', { name: 'Gescannt: 2 Seiten', exact: true }).waitFor({ timeout: 20_000 })

  // Back in the foreground with a track that ended unnoticed: said the same way.
  await page.evaluate(() => window.__streams.at(-1).getVideoTracks()[0].stop())
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await dialog.getByRole('alert').filter({ hasText: 'Die Kamera wurde unterbrochen' }).waitFor()

  // A photo chosen while the camera runs: the camera stops.
  await btn('Kamera verwenden').click()
  await btn('Aufnehmen').waitFor()
  assert.equal(await live(), 1)
  const photo = Buffer.from((await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 400; canvas.height = 300
    const g = canvas.getContext('2d'); g.fillStyle = '#333'; g.fillRect(0, 0, 400, 300); g.fillStyle = '#fff'; g.fillRect(80, 40, 240, 220)
    return canvas.toDataURL('image/png')
  })).split(',')[1], 'base64')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), btn('Foto oder Bild wählen …').click()])
  await chooser.setFiles({ name: 'foto.png', mimeType: 'image/png', buffer: photo })
  await btn('Seite übernehmen').waitFor({ timeout: 20_000 })
  assert.equal(await live(), 0, 'the camera stops when a photo is chosen')

  // Closing: no track stays live.
  await btn('Seite übernehmen').click()
  await dialog.getByRole('heading', { name: 'Gescannt: 3 Seiten', exact: true }).waitFor({ timeout: 20_000 })
  await btn('Kamera verwenden').click()
  await btn('Aufnehmen').waitFor()
  await btn('Abbrechen').click()
  await page.getByRole('dialog', { name: 'Gescannte Seiten verwerfen?' }).getByRole('button', { name: 'Verwerfen', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  assert.equal(await live(), 0, 'closing stops every track')

  assert.deepEqual(errors, [])
  console.log('PASS scan-camera: Kamera-Abbruch gesagt, Seiten bleiben, Neustart; beim Zurückkehren geprüft; Foto und Schließen stoppen die Kamera')
} finally {
  await browser.close()
}
})
