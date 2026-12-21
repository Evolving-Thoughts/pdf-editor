// Review 3: the preview of a typed signature writes every letter in Caveat, not only the Latin ones. Caveat comes in parts by
// script (Fontsource); each part has its own @font-face with its unicode-range, so „Łukasz“ loads Latin Extended and „Анна“
// Cyrillic instead of falling back to another handwriting font. Both weights as before.
import assert from 'node:assert/strict'
import { collectErrors } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('signature font scripts', async ({ launchBrowser, baseURL }) => {
const url = baseURL ?? 'http://localhost:5199'
const browser = await launchBrowser()
const errors = []
try {
  const context = await browser.newContext({ viewport: { width: 900, height: 700 }, serviceWorkers: 'block' })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(url)
  await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 30_000 })

  /** The Caveat faces the browser loads for this text, each with the code points it says it covers. */
  const facesFor = (text, weight) => page.evaluate(async ({ text, weight }) => {
    const faces = await document.fonts.load(`${weight} 48px Caveat`, text)
    return faces.map(face => ({ family: face.family.replace(/["']/g, ''), status: face.status, weight: face.weight, range: face.unicodeRange }))
  }, { text, weight })
  const covers = (range, codePoint) => range.split(',').some(part => {
    const [from, to = from] = part.trim().replace(/^U\+/i, '').split('-').map(hex => parseInt(hex, 16))
    return codePoint >= from && codePoint <= to
  })
  /** A face of its own for this letter: not the one that claims every code point and has no glyph for it. */
  const ownFace = (faces, char) => faces.some(face => face.family === 'Caveat' && face.status === 'loaded'
    && covers(face.range, char.codePointAt(0)) && !covers(face.range, 0x10ffff))

  for (const weight of ['400', '700']) {
    for (const [text, char] of [['Łukasz', 'Ł'], ['Анна', 'А'], ['Ѣ', 'Ѣ']]) {
      const faces = await facesFor(text, weight)
      assert.ok(ownFace(faces, char), `„${text}“ (${weight}) loads a Caveat part for „${char}“: ${JSON.stringify(faces)}`)
    }
    // Latin stays the part it was.
    assert.ok(ownFace(await facesFor('Jonas', weight), 'J'), `Latin keeps its own part (${weight})`)
  }
  assert.deepEqual(errors, [])
  console.log('PASS signature font scripts: Latin Extended und Kyrillisch laden ihre Caveat-Teile, in beiden Gewichten')
} finally {
  await browser.close()
}
})
