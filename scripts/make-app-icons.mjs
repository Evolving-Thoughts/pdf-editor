// T39.2: renders the app icons for the manifest from the favicon's shapes. Run once after changing the favicon.
import { chromium } from 'playwright'
import { chromiumPath } from '../e2e/browser-paths.mjs'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('..', import.meta.url))
const browser = await chromium.launch({ executablePath: chromiumPath() })
const page = await browser.newPage()
const glyph = `<rect x="5.5" y="8" width="10" height="11.5" rx="1.5" fill="#fff" stroke="#fff" stroke-width="1.5"/><path d="M9 5h8.5a1.5 1.5 0 0 1 1.5 1.5V16" stroke="#7fd3d4" stroke-width="1.75" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
const any = size => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="1 1 22 22"><rect x="1" y="1" width="22" height="22" rx="5" fill="#12343b"/>${glyph}</svg>`
// Maskable: full-bleed background, the glyph inside the 80 % safe zone.
const maskable = size => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="-2.5 -1.75 28 28"><rect x="-2.5" y="-1.75" width="28" height="28" fill="#12343b"/>${glyph}</svg>`
for (const [name, svg, size] of [['icon-192.png', any, 192], ['icon-512.png', any, 512], ['icon-maskable-512.png', maskable, 512], ['apple-touch-icon.png', maskable, 180]]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${svg(size)}`)
  await page.locator('svg').screenshot({ path: `${root}/public/${name}`, omitBackground: true })
}
await browser.close()
