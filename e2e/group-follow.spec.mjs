// qa: dev-server
// Seitenobjekte nachgeprüft (offene Punkte aus T27.7/T28): beim Ziehen einer Gruppe gehen Rahmen, Gruppenleiste und der Punkt
// eines Pins neben dem Text mit dem Zeiger, nicht erst nach dem Loslassen; „Ausrichten und verteilen“ öffnet am Desktop weg von
// der Gruppe und verdeckt keine Gewählte.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chooseTool, collectErrors, pdfInput, returnToSelection } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

const fixture = fileURLToPath(new URL('../tests/fixtures/zweiseitig.pdf', import.meta.url))
const groupFrame = page => page.locator('.group-frame')
const groupBar = page => page.getByRole('toolbar', { name: 'Aktionen für die Auswahl', exact: true })
const rect = locator => locator.evaluate(el => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom } })
const near = (a, b, label) => assert.ok(Math.abs(a - b) < 1.5, `${label}: ${a} vs ${b}`)

async function open(page, baseURL) {
  await page.goto(baseURL)
  await pdfInput(page).setInputFiles(fixture)
  await page.waitForFunction(() => document.querySelector('.page canvas')?.width > 0)
  return page.locator('.pages .page').first().boundingBox()
}

/** A pin on the title line (it stands beside the words, a dot marks its point) and two rectangles below. */
async function pinAndRectangles(page, sheet) {
  await chooseTool(page, 'Kommentieren')
  await page.mouse.click(sheet.x + sheet.width * 0.2, sheet.y + sheet.height * 0.063)
  await page.getByRole('textbox', { name: 'Kommentartext' }).fill('Pin neben dem Titel')
  await page.getByRole('button', { name: 'Fertig', exact: true }).click()
  await page.keyboard.press('Escape')
  await chooseTool(page, 'Rechteck')
  for (const [fx, fy] of [[0.13, 0.5], [0.36, 0.56]]) {
    const x = sheet.x + fx * sheet.width, y = sheet.y + fy * sheet.height
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 60, y + 30, { steps: 5 })
    await page.mouse.up()
  }
  await returnToSelection(page)
}

test('group drag: frame, bar and the pin\'s dot go along with the pointer', async ({ launchBrowser, baseURL, artifactDir }) => {
  const browser = await launchBrowser()
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  const errors = []
  collectErrors(page, errors)
  const sheet = await open(page, baseURL)
  await pinAndRectangles(page, sheet)
  assert.equal(await page.locator('.comment-anchor').count(), 1, 'the pin stands beside the title, a dot marks its point')
  await page.keyboard.press('Control+a')
  assert.equal(await groupFrame(page).getAttribute('aria-label'), '3 Ergänzungen gewählt')
  const frameBefore = await rect(groupFrame(page)), barBefore = await rect(groupBar(page))
  const pinBefore = await rect(page.locator('.pages .comment-pin')), dotBefore = await rect(page.locator('.comment-anchor circle'))

  const from = await page.locator('.pages .shape-overlay').first().boundingBox()
  const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 }, by = { x: 80, y: 60 }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + by.x, start.y + by.y, { steps: 8 })
  const frameDuring = await rect(groupFrame(page)), barDuring = await rect(groupBar(page))
  const pinDuring = await rect(page.locator('.pages .comment-pin')), dotDuring = await rect(page.locator('.comment-anchor circle'))
  await page.screenshot({ path: join(artifactDir, 'group-drag.png') })
  near(pinDuring.left - pinBefore.left, by.x, 'the pin follows the pointer')
  near(frameDuring.left - frameBefore.left, by.x, 'the frame goes as far as the pointer, not twice as far')
  near(frameDuring.top - frameBefore.top, by.y, 'the frame goes as far as the pointer (down)')
  near(barDuring.left - barBefore.left, by.x, 'the group bar goes along while dragging')
  near(barDuring.top - barBefore.top, by.y, 'the group bar goes along while dragging (down)')
  near(dotDuring.left - dotBefore.left, by.x, 'the dot of the pin goes along')
  near(dotDuring.top - dotBefore.top, by.y, 'the dot of the pin goes along (down)')

  await page.mouse.up()
  const frameAfter = await rect(groupFrame(page)), barAfter = await rect(groupBar(page))
  near(frameAfter.bottom, frameDuring.bottom, 'after letting go the frame stays where it was shown')
  near(barAfter.bottom - frameAfter.top, barDuring.bottom - frameDuring.top, 'after letting go the bar keeps its place at the frame')
  // Off the title the pin stands at its point again, where the dot was shown.
  assert.equal(await page.locator('.comment-anchor').count(), 0)
  const pinAfter = await rect(page.locator('.pages .comment-pin'))
  assert.ok(Math.abs(pinAfter.left - dotDuring.left) < 4 && Math.abs(pinAfter.top - dotDuring.top) < 4,
    `the pin stands at the point the dot showed: ${JSON.stringify(pinAfter)} vs ${JSON.stringify(dotDuring)}`)
  assert.deepEqual(errors, [])
})

test('„Ausrichten und verteilen“ leaves every chosen one in sight', async ({ launchBrowser, baseURL, artifactDir }) => {
  const browser = await launchBrowser()
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  const errors = []
  collectErrors(page, errors)
  const sheet = await open(page, baseURL)
  await pinAndRectangles(page, sheet)
  await page.keyboard.press('Control+a')
  await groupBar(page).getByRole('button', { name: 'Ausrichten und verteilen', exact: true }).click()
  const list = groupBar(page).getByRole('group', { name: 'Ausrichten und verteilen', exact: true })
  await list.waitFor()
  await page.screenshot({ path: join(artifactDir, 'arrange-open.png') })
  const shown = await rect(list)
  const covered = await page.locator('.pages [data-grouped]').evaluateAll((members, list) => members.map(member => member.getBoundingClientRect())
    .filter(r => r.left < list.right && r.right > list.left && r.top < list.bottom && r.bottom > list.top).length, shown)
  assert.equal(covered, 0, `the list covers none of the chosen ones (${JSON.stringify(shown)})`)
  const frame = await rect(groupFrame(page))
  // Away from the group, or – at the top of the page, where there is no room above the bar – next to it.
  assert.ok(shown.bottom <= frame.top || shown.top >= frame.bottom || shown.right <= frame.left || shown.left >= frame.right,
    `the list stays off the group's frame: ${JSON.stringify({ shown, frame })}`)
  // Still a short list under the keyboard: the first choice has the focus, Esc goes back to the button.
  assert.equal(await list.evaluate(el => el.contains(document.activeElement)), true)
  await page.keyboard.press('Escape')
  assert.equal(await list.count(), 0)
  assert.deepEqual(errors, [])
})
