// Shared by smoke tests: supports Windows and Playwright-installed browsers.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { chromium, webkit } from 'playwright'

/** Everything a browser test does the same way, so a change in the app lands here once. */
/**
 * The smokes read the German interface (T30.2): the app speaks the browser's language, so every context starts as a German
 * browser unless a test asks for another `locale` (en-smoke). `newPage` goes through `newContext`.
 */
export async function launchBrowser() {
  // SMOKE_BROWSER=webkit runs a smoke in WebKit, the engine of Safari (T36): Playwright's WebKit build, not Safari itself.
  const browser = process.env.SMOKE_BROWSER === 'webkit'
    ? await webkit.launch({ executablePath: webkitPath() })
    : await chromium.launch({ executablePath: chromiumPath(), args: ['--no-sandbox', '--lang=de-DE'] })
  const newContext = browser.newContext.bind(browser)
  // T39.1: the app remembers nothing without a vault. Smokes keep drafts in a password vault (no authenticator in a headless
  // browser), set up on the first visit and unlocked after every reload, so a smoke about drafts reads as before.
  // `vault: false` leaves the vault to the smoke (vault-smoke); `passkeys: true` keeps the browser's own answer about passkeys.
  browser.newContext = async ({ passkeys = false, vault = !passkeys, ...options } = {}) => {
    const context = await newContext({ locale: 'de-DE', ...options })
    if (!passkeys) await withPasswordVault(context)
    if (vault) {
      const newPage = context.newPage.bind(context)
      context.newPage = async () => keepVaultOpen(await newPage())
    }
    if (process.env.SMOKE_COVERAGE) recordCoverage(context)
    return context
  }
  if (process.env.SMOKE_COVERAGE) {
    const close = browser.close.bind(browser)
    browser.close = async (...args) => { await Promise.all([...coveredPages].map(stopCoverage)); return close(...args) }
  }
  return browser
}

/** SMOKE_COVERAGE=1: the app's JS coverage of every page (main thread, Chromium only) goes to SMOKE_ARTIFACT_DIR/coverage,
 *  as covered lines of the served source, to compare what the smokes reach. */
const coveredPages = new Set()
function recordCoverage(context) {
  const newPage = context.newPage.bind(context)
  context.newPage = async (...args) => {
    const page = await newPage(...args)
    if (context.browser()?.browserType().name() !== 'chromium') return page
    await page.coverage.startJSCoverage({ resetOnNavigation: false })
    cssUsage.set(page, await trackCssRules(page))
    coveredPages.add(page)
    const close = page.close.bind(page)
    page.close = async (...a) => { await stopCoverage(page); return close(...a) }
    return page
  }
  const close = context.close.bind(context)
  context.close = async (...a) => { await Promise.all([...coveredPages].filter(p => p.context() === context).map(stopCoverage)); return close(...a) }
}
async function stopCoverage(page) {
  if (!coveredPages.delete(page)) return
  const entries = await page.coverage.stopJSCoverage().catch(() => [])
  const css = await cssUsage.get(page)?.stop().catch(() => ({}))
  cssUsage.delete(page)
  const lines = {}
  for (const { url, source, functions } of entries) {
    const path = new URL(url).pathname
    if (!path.startsWith('/src/') || !source) continue
    const counts = new Uint32Array(source.length)
    // Inner blocks after the outer ones that contain them.
    const ranges = functions.flatMap(fn => fn.ranges).sort((a, b) => (b.endOffset - b.startOffset) - (a.endOffset - a.startOffset))
    for (const r of ranges) counts.fill(r.count, r.startOffset, r.endOffset)
    const covered = new Set(lines[path] ?? [])
    let line = 1
    for (let i = 0; i < source.length; i++) { if (source[i] === '\n') line++; else if (counts[i] > 0 && source[i] !== ' ') covered.add(line) }
    lines[path] = [...covered]
  }
  const { mkdirSync, writeFileSync } = await import('node:fs')
  const dir = join(process.env.SMOKE_ARTIFACT_DIR ?? '.', 'coverage')
  mkdirSync(dir, { recursive: true })
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  writeFileSync(join(dir, `${stamp}.json`), JSON.stringify(lines))
  if (css && Object.keys(css).length) writeFileSync(join(dir, `${stamp}.css.json`), JSON.stringify(css))
}
const cssUsage = new Map()
/** Rule usage over CDP, for built and dev-server styles alike (Vite's injected <style> tags have no URL, Playwright's CSS
 *  coverage skips them). Polled, because a navigation drops the stylesheets: what a page used in its last half second
 *  before a reload is missed, so a rule reported unused is a candidate to check, never proof. `stop` gives selector → used,
 *  one entry per selector of a comma list (used when any rule holding it was). */
async function trackCssRules(page) {
  const cdp = await page.context().newCDPSession(page)
  const sheets = new Map(), used = new Map()
  cdp.on('CSS.styleSheetAdded', ({ header }) => sheets.set(header.styleSheetId, { header, text: undefined, hits: [] }))
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  await cdp.send('CSS.startRuleUsageTracking')
  const poll = async () => {
    const { coverage } = await cdp.send('CSS.takeCoverageDelta')
    for (const rule of coverage) if (rule.used) sheets.get(rule.styleSheetId)?.hits.push(rule)
    await Promise.all([...sheets].filter(([, sheet]) => sheet.text === undefined).map(async ([id, sheet]) => {
      sheet.text = await cdp.send('CSS.getStyleSheetText', { styleSheetId: id }).then(r => r.text, () => '')
    }))
    for (const [id, sheet] of sheets) {
      if (!sheet.text || sheet.header.origin !== 'regular') continue
      for (const rule of cssRules(sheet.text)) {
        const hit = sheet.hits.some(r => r.startOffset < rule.end && r.endOffset > rule.start)
        for (const part of selectorParts(rule.selector)) used.set(part, (used.get(part) ?? false) || hit)
      }
      sheet.hits = []
      if (sheet.gone) sheets.delete(id)
    }
  }
  cdp.on('CSS.styleSheetRemoved', ({ styleSheetId }) => { const sheet = sheets.get(styleSheetId); if (sheet) sheet.gone = true })
  let polling = Promise.resolve()
  const timer = setInterval(() => { polling = polling.then(poll).catch(() => {}) }, 500)
  return {
    async stop() {
      clearInterval(timer)
      await polling
      await poll().catch(() => {})
      await cdp.detach().catch(() => {})
      return Object.fromEntries(used)
    },
  }
}
/** The selectors of a rule's comma list, spelled the same in the dev server's source and the minified build. */
export function selectorParts(selector) {
  const parts = []
  let depth = 0, start = 0
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i]
    if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (c === ',' && !depth) { parts.push(selector.slice(start, i)); start = i + 1 }
  }
  parts.push(selector.slice(start))
  return parts.map(part => part.trim().replace(/\s+/g, ' ').replace(/\s*([>+~(),])\s*/g, '$1')
    .replace(/::(before|after|first-line|first-letter)\b/g, ':$1').replace(/=(["'])([\w-]*)\1\]/g, '=$2]')).filter(Boolean)
}
/** Style rules of a stylesheet with their character range; at-rule groups (@media, @supports …) are looked into, @keyframes and @font-face are not. */
export function cssRules(text) {
  const rules = [], css = text.replace(/\/\*[\s\S]*?\*\//g, m => ' '.repeat(m.length))
  let start = 0
  const scan = (from, until) => {
    let i = from, prelude = from
    while (i < until) {
      const c = css[i]
      if (c === '"' || c === "'") { i = css.indexOf(c, i + 1) + 1 || until; continue }
      if (c === ';' || c === '}') { prelude = i + 1; i++; continue }
      if (c === '{') {
        const head = css.slice(prelude, i).trim()
        let depth = 1, j = i + 1
        for (; j < until && depth; j++) { if (css[j] === '{') depth++; else if (css[j] === '}') depth-- }
        if (/^@(media|supports|container|layer|scope)\b/.test(head)) scan(i + 1, j - 1)
        else if (!head.startsWith('@')) rules.push({ selector: head.replace(/\s+/g, ' '), start: prelude + css.slice(prelude, i).search(/\S/), end: j })
        i = j; prelude = j; continue
      }
      i++
    }
  }
  scan(start, css.length)
  return rules
}
/** A text-analysis worker that failed (the pool drops it) is written to the log with its ErrorEvent, without failing the smoke. */
export const collectErrors = (page, errors) => {
  page.on('pageerror', error => errors.push(String(error)))
  page.on('console', message => { if (message.text().startsWith('Source text worker failed')) console.log(`worker failure: ${message.text()}`) })
}
export const pdfInput = page => page.locator('input[accept="application/pdf"]')
/**
 * Resolves once the page has drawn a frame since the call (T26.14). A new viewport is laid out at once, but resize observers
 * (the steady reading point, bar homes) only run in the next frame; reading or setting the scroll before that measures a layout
 * the app has not answered yet.
 */
export const frameDrawn = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
/**
 * Load as on a busy CI runner, made certain (T27.8). After a click on a button whose text matches `armedBy`, every reply of a
 * worker (pdf.js) comes `ms` late for the next few seconds, while frames keep running. Call before `page.goto`.
 */
export const lateWorkerReplies = (page, armedBy, ms = 600) => page.addInitScript(([source, ms]) => {
  let armedUntil = 0
  const wrapped = new WeakMap(), add = Worker.prototype.addEventListener, remove = Worker.prototype.removeEventListener
  const late = listener => function (event) { if (performance.now() < armedUntil) setTimeout(() => listener.call(this, event), ms); else listener.call(this, event) }
  Worker.prototype.addEventListener = function (type, listener, options) {
    if (type !== 'message' || typeof listener !== 'function') return add.call(this, type, listener, options)
    if (!wrapped.has(listener)) wrapped.set(listener, late(listener))
    return add.call(this, type, wrapped.get(listener), options)
  }
  Worker.prototype.removeEventListener = function (type, listener, options) { return remove.call(this, type, wrapped.get(listener) ?? listener, options) }
  document.addEventListener('click', event => {
    if (new RegExp(source).test(event.target.closest?.('button')?.textContent ?? '')) armedUntil = performance.now() + 5000
  }, true)
}, [armedBy.source, ms])
/**
 * After a click on `armedBy` (a selector), React's scheduler task comes 40 ms late for a moment, so the next animation frame
 * runs before the commit, as under load (T27.8). Call before `page.goto`.
 */
export const lateCommits = (page, armedBy) => page.addInitScript(selector => {
  let armedUntil = 0
  const post = MessagePort.prototype.postMessage
  MessagePort.prototype.postMessage = function (...args) {
    if (performance.now() < armedUntil) { setTimeout(() => post.apply(this, args), 40); return }
    return post.apply(this, args)
  }
  document.addEventListener('click', event => { if (event.target.closest?.(selector)) armedUntil = performance.now() + 1500 }, true)
}, armedBy)
/**
 * T26.9: „Text ändern“ opens with its page where the document showed it; at the start of the document the top of the page then
 * lies under the head, as under a docked bar. Scrolls up to the start of the page, as a reader would, before pointing at text there.
 */
export async function sourcePageStart(page) {
  await page.locator('.source-scroller').evaluate(el => { el.scrollTop = 0 })
  await frameDrawn(page)
}
/** Resolves once no CSS transition runs (panels glide in width): under load a pointer path measured mid-glide misses its target. */
export async function transitionsDone(page) {
  await page.waitForFunction(() => document.getAnimations().every(a => !(a instanceof CSSTransition) || a.playState !== 'running'))
  await frameDrawn(page)
}
/** Resolves once the element stood still for `frames` frames in a row: a state flag beside a paragraph widens the scroll area a moment later and moves the centred page. */
export async function steadyBox(locator, frames = 10) {
  await locator.evaluate((el, need) => new Promise(resolve => {
    let last = '', same = 0
    const look = () => {
      const r = el.getBoundingClientRect(), now = `${r.x},${r.y},${r.width},${r.height}`
      same = now === last ? same + 1 : 0
      last = now
      if (same >= need) resolve(); else requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }), frames)
}
export const pageReady = page => page.locator('.page canvas[data-render-state="ready"]').first().waitFor()
/** T39.4 suggests form fields on lines like the one after „Name:“; a smoke that sets its own textbox there lets them go first. */
export async function dismissFieldSuggestions(page, act = 'click') {
  const banner = page.locator('.field-banner')
  await banner.getByRole('button', { name: 'Alle verwerfen', exact: true })[act]()
  await page.locator('.field-suggestion').first().waitFor({ state: 'detached' })
}
export const clickExport = page => page.getByRole('button', { name: 'Exportieren', exact: true }).click()
/* T21.6 export dialog: „Änderungen ins PDF schreiben“, main button „PDF herunterladen“ (direct, protected or prepared; T24.2: the name is the field „Dateiname“). */
export const EXPORT_TITLE = 'Änderungen ins PDF schreiben'
export const exportDialog = page => page.getByRole('dialog', { name: EXPORT_TITLE, exact: true })
export const DOWNLOAD = /herunterladen$/
/** The suggested or typed export name (T24.2): „Mietvertrag-geschwärzt.pdf“, „…-bearbeitet.pdf“. */
export const exportName = page => exportDialog(page).getByRole('textbox', { name: 'Dateiname', exact: true })
/** T22.6/T24.2: after the download the same dialog says „Fertig – gespeichert als ‹Datei›“, then how it differs from the original and where it went. */
export const EXPORT_DONE = 'Fertig – gespeichert als '
export const exportDone = (page, file) => page.getByRole('dialog', file ? { name: EXPORT_DONE + file, exact: true } : { name: new RegExp(`^${EXPORT_DONE}`) })
/** „Auf der Folie“ (T21.6): opens the panel or sheet if it is closed and returns it. */
export async function openFoil(page) {
  if (!(await page.locator('#foil-panel').count())) await page.getByRole('button', { name: /^Auf der Folie:/ }).first().click()
  return page.locator('#foil-panel')
}
export const liftSwitch = page => page.getByRole('switch', { name: 'Folie abheben' })
/** The folded corner at a page with edits (T22.4): „Folie abheben“, while lifted „Folie wieder auflegen“. */
export const foilGrip = (page, index = 0, lifted = false) =>
  page.locator('.pages .page-slot').nth(index).getByRole('button', { name: lifted ? 'Folie wieder auflegen' : 'Folie abheben', exact: true })

/* T21.2 bar: tools, menus and zoom by their current names, so a rename lands here once.
   T23.4: on phones the tab bar follows the page and the footer in the DOM (`.tab-dock`), so the bar is both.
   T26.10: on phones foil and zoom stand in the row above the tabs (`.view-dock`), part of the bar too. */
export const topBar = page => page.locator('header.toolbar, .view-dock, .tab-dock')
/** T23.4: phone tabs with a short word keep the full name and add the word that is seen: „Unterschreiben (Signieren)“. */
export const PHONE_SHORT = { Unterschreiben: 'Signieren', Kommentieren: 'Notiz' }
/** getByRole options for a task by its full name, on every width. */
export const task = name => PHONE_SHORT[name] ? { name: new RegExp(`^${name}( \\(${PHONE_SHORT[name]}\\))?$`) } : { name, exact: true }

/** Makes the named tool active: directly in the bar, else through „Mehr“. Never toggles an active tool off. */
/** A tool's button in the bar: its task, or the place of the last tool from „Mehr“ („Zuletzt: Rechteck“, T26.13); null if neither shows. */
export async function barButton(page, name) {
  for (const options of [task(name), { name: `Zuletzt: ${name}`, exact: true }]) {
    const button = topBar(page).getByRole('button', options)
    if (await button.count() && await button.isVisible()) return button
  }
  return null
}

export async function chooseTool(page, name, action = 'click') {
  const direct = await barButton(page, name)
  if (direct) {
    if (await direct.getAttribute('aria-pressed') !== 'true') await direct[action]()
    return
  }
  await topBar(page).getByRole('button', { name: 'Mehr', exact: true })[action]()
  await page.getByRole('menu', { name: 'Weitere Werkzeuge' }).getByRole('menuitem', { name, exact: true })[action]()
}

/* T21.4 phone: the tasks sit in a tab bar at the bottom, zoom and history in a slim row below the bar. */
export const tabBar = page => topBar(page).locator('.bar-tasks')
/** What the phone tabs show (T23.4: short words, at least 12 px). */
export const PHONE_TABS = ['Ausfüllen', 'Signieren', 'Notiz', 'Text ändern', 'Mehr']
/** Whether a tool is active, also when its button is not shown (the fifth button on phones). */
export const toolPressed = (page, name) => topBar(page).locator('.bar-tasks button').filter({ hasText: new RegExp(`^${name}$`) }).first().getAttribute('aria-pressed')
/** Leaves a tool by keyboard: Space on its button (Enter there sets the tool's object, T22.1), or Esc where the button is not shown. */
export async function leaveToolByKey(page, name) {
  const button = await barButton(page, name)
  if (button) await button.press(' ')
  else await page.keyboard.press('Escape')
}

/** Back to the selection tool the way a user would: click the active tool again. */
export async function returnToSelection(page) {
  const active = topBar(page).locator('.bar-tasks [aria-pressed="true"]')
  if (!await active.count()) return
  // Symbol and stamp buttons open their picker, and on phones the fifth button is not shown; Esc is their way back.
  if (await active.first().getAttribute('aria-expanded') !== null || !await active.first().isVisible()) await page.keyboard.press('Escape')
  else await active.first().click()
}

/* T21.5: without a document the drafts are listed on the start page („Zuletzt bearbeitet“), with one in the file menu. */
const draftLists = page => page.locator('.drafts-menu, .start .recent')
/** The drafts list entry for a file, not the file button that carries the same name. */
// The start page lists buttons; the file menu's list follows the menu pattern (T21.9).
const listItem = (page, name) => draftLists(page).getByRole('button', { name }).or(draftLists(page).getByRole('menuitem', { name }))
export const draftEntry = (page, name) => listItem(page, name)
/** The open buttons of all listed drafts, wherever the list is shown. */
export const draftRows = page => draftLists(page).locator('.draft-open')
/** The delete button of a draft; names of drafts sharing a file name end in „(2)“, „(3)“ … */
export const draftDeleteButton = (page, fileName) =>
  listItem(page, new RegExp(`^„${fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\(\\d+\\))?“ aus „Zuletzt bearbeitet“ entfernen$`))
/* T21.7 Text ändern: a paragraph is checked when it is left; open changes are asked about on finishing. */
/** T21.9: names start with their visible text. */
export const fontSizeButton = scope => scope.getByRole('button', { name: /^Schriftgröße \d/ })
/* T22.3: Text ändern keeps the editor frame – the page rail, the bar's zoom, the foil panel. */
export const pageRail = page => page.getByRole('navigation', { name: 'Seiten', exact: true })
export const sourcePageButton = (page, n) => pageRail(page).getByRole('button', { name: `Seite ${n}`, exact: true })
/** Messages of Text ändern (refused selection, failed check), above the page. */
export const sourceAlert = page => page.locator('.source-correction .source-alert')
/** Open changes of Text ändern: their own group „Offen“ on the foil (being typed, checked or open). */
export const sourceDraftItems = page => page.locator('#foil-panel .foil-item[data-kind="draft"]')
export const discardSourceDraft = page => page.locator('#foil-panel').getByRole('button', { name: /^Änderung verwerfen:/ })
/** The number beside „Auf der Folie“ in the open panel. */
export const foilCount = async page => Number(await page.locator('#foil-panel .foil-head .foil-count').textContent())
export const SOURCE_CHECKED = /^Geprüft · passt/
export const sourceStatus = page => page.locator('.source-correction .source-status')
export const finishSourceButton = page => page.getByRole('button', { name: 'Text ändern beenden', exact: true })
export const discardOpenDialog = page => page.getByRole('dialog', { name: /^(Offene Änderung|\d+ offene Änderungen) verwerfen\?$/ })
export const confirmDiscardOpen = page => discardOpenDialog(page).getByRole('button', { name: 'Verwerfen und beenden', exact: true }).click()
export const sourceWays = page => page.locator('.source-ways[role="group"]')
export const sourceWay = (page, name) => page.locator('.source-ways').getByRole('button', { name: new RegExp(`^${name}`) })
/** T21.8: the one-click stand-in for a character the typeface lacks („„-“ statt „–““). */
export const substituteWay = page => page.locator('.source-ways').getByRole('button', { name: /statt/ })
export const previewBar = page => page.locator('.source-preview-bar')
/** The question before deleting a draft. */
export const deleteDraftDialog = page => page.getByRole('dialog', { name: 'Aus „Zuletzt bearbeitet“ entfernen?' })
export const confirmDeleteDraft = page => deleteDraftDialog(page).getByRole('button', { name: 'Entfernen', exact: true }).click()

/** Runs an entry of the file menu (the button carrying the file name). */
export async function fileMenu(page, name) {
  await topBar(page).locator('.bar-file').click()
  await page.getByRole('menu', { name: 'Datei' }).getByRole(name === 'Seiten verwalten' ? 'menuitemcheckbox' : 'menuitem', { name, exact: true }).click()
}

/* T22.1 „Tastenkürzel“: the overview with the switch for single-letter keys, from „?“ or the file menu. */
export const SHORTCUTS_ENTRY = 'Tastenkürzel …'
export const shortcutsDialog = page => page.getByRole('dialog', { name: 'Tastenkürzel', exact: true })
export const singleKeysSwitch = page => shortcutsDialog(page).getByRole('switch', { name: 'Einzeltasten-Kürzel', exact: true })
export const SINGLE_KEYS_STORAGE = 'pdf-editor.singleKeyShortcuts'
/** T26.5: single keys start off. A test that presses tool letters turns them on for its page or context before the app loads. */
export const withSingleKeys = target => target.addInitScript(key => localStorage.setItem(key, 'on'), SINGLE_KEYS_STORAGE)

/* T22.5 Unterschreiben: the signature pad, the menu of a remembered signature, and placed signatures. */
export const SIGN_BUTTON = task('Unterschreiben')
export const SIGNATURE_DB = 'pdf-editor-signature'
export const signatureDialog = page => page.getByRole('dialog', { name: 'Unterschrift', exact: true })
export const signatureSurface = page => signatureDialog(page).locator('.signature-surface')
export const rememberSignature = page => signatureDialog(page).getByRole('checkbox', { name: /^Auf diesem Gerät merken/ })
export const setSignature = page => signatureDialog(page).getByRole('button', { name: /^(Setzen|Wird vorbereitet …)$/ })
export const signatureMenu = page => page.getByRole('menu', { name: 'Unterschreiben', exact: true })
export const deleteSignatureDialog = page => page.getByRole('dialog', { name: 'Gespeicherte Unterschrift löschen?', exact: true })
export const signatureObjects = page => page.locator('.pages').getByRole('group', { name: 'Unterschrift', exact: true })

/** Shows the drafts list: on the start page it is already there once loaded (after the vault is open), with a document
 *  through the file menu. */
export async function openDrafts(page) {
  if (await page.locator('.start').count()) {
    await vaultReady(page)
    await page.locator('.start .recent[aria-busy="false"]').waitFor()
  } else {
    await fileMenu(page, 'Zuletzt bearbeitet …')
    const menu = page.locator('.drafts-menu')
    await menu.waitFor()
    const open = menu.getByRole('menuitem', { name: /^(Entsperren|Tresor einrichten)$/ })
    if (await open.count()) {
      const setUp = (await open.textContent()).includes('einrichten')
      await open.click()
      await fillVaultDialog(page, setUp)
      await fileMenu(page, 'Zuletzt bearbeitet …')
      await menu.waitFor()
    }
  }
}

/* T39.1 Tresor: everything kept in the browser lies encrypted in it, and nothing is saved without it. Smokes that keep
   something set it up with a password (no authenticator needed); vault-smoke covers the passkey. */
export const VAULT_DB = 'pdf-editor-vault'
export const VAULT_PASSWORD = 'smoke-tresor-1'
/** German, or English where a smoke asks for it (en-smoke): the vault is set up on its first visit there too. */
export const vaultDialog = page => page.getByRole('dialog', { name: /^(Tresor (einrichten|entsperren)|Set up the vault|Unlock the vault)$/ })
/** Call before the app loads: the browser says a passkey cannot give a key here, so the vault asks for a password. */
export const withPasswordVault = target => target.addInitScript(() => {
  if (globalThis.PublicKeyCredential) PublicKeyCredential.getClientCapabilities = async () => ({ 'extension:prf': false })
})
/** The button that sets up or unlocks: on the start page, or in the save line of an open document. */
export const vaultButton = page => page.locator('.start .vault-state .vault-go, .draft-save-status .vault-open').first()
async function fillVaultDialog(page, setUp, password = VAULT_PASSWORD) {
  const dialog = vaultDialog(page)
  await dialog.getByLabel(/^(Passwort für den Tresor|Password for the vault)$/).fill(password)
  if (setUp) await dialog.getByLabel(/^(Passwort wiederholen|Repeat password)$/).fill(password)
  await dialog.getByRole('button', { name: setUp ? /^(Mit Passwort einrichten|Set up with a password)$/ : /^(Entsperren|Unlock)$/ }).click()
  await dialog.waitFor({ state: 'detached' })
}
/** On the start page or with a document: sets the vault up the first time, unlocks it after a reload; nothing if it is open.
 *  Call it before editing when a later reload should find the draft. */
export async function vaultReady(page, password = VAULT_PASSWORD) {
  // The app shows the start page, or a document; checking the vault takes a moment.
  const settled = page.locator('.start .vault-state[aria-busy="false"] .vault-go, .start .recent, header.toolbar .bar-file').first()
  if (!await settled.waitFor({ timeout: 15000 }).then(() => true, () => false)) return
  const button = vaultButton(page)
  if (!await button.count()) return
  const setUp = /einrichten|Set up/.test(await button.textContent())
  await button.click()
  await fillVaultDialog(page, setUp, password)
}
function keepVaultOpen(page) {
  for (const name of ['goto', 'reload']) {
    const navigate = page[name].bind(page)
    page[name] = async (...args) => {
      const response = await navigate(...args)
      await vaultReady(page)
      return response
    }
  }
  return page
}
export async function setUpVault(page, password = VAULT_PASSWORD) {
  await vaultButton(page).click()
  const dialog = vaultDialog(page)
  await dialog.getByLabel('Passwort für den Tresor').fill(password)
  await dialog.getByLabel('Passwort wiederholen').fill(password)
  await dialog.getByRole('button', { name: 'Mit Passwort einrichten', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
}
export async function unlockVault(page, password = VAULT_PASSWORD) {
  await vaultButton(page).click()
  const dialog = vaultDialog(page)
  await dialog.getByLabel('Passwort für den Tresor').fill(password)
  await dialog.getByRole('button', { name: 'Entsperren', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
}

/** Opens the symbol or stamp picker, through „Mehr“ until it has its own button (phones always go through „Mehr“). */
export async function openPicker(page, kind) {
  const trigger = topBar(page).getByRole('button', { name: `${kind} auswählen`, exact: true })
  if (await trigger.count() && await trigger.isVisible()) {
    if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click()
  } else await chooseTool(page, kind)
}

/** T22.6: „Speichern“ says what it saves, apart from automatic saving and the export. */
export const SAVE_DRAFT = 'Jetzt speichern'
export const SAVING_DRAFT = 'Wird gespeichert …'
/** „Jetzt speichern“; without an open vault it asks for one first (T39.1), and the smoke's password opens it. */
export async function saveDraft(page) {
  const closed = await page.locator('.draft-save-status .vault-open').count()
  const setUp = closed && /einrichten/.test(await page.locator('.draft-save-status .vault-open').first().textContent())
  await fileMenu(page, SAVE_DRAFT)
  if (closed) await fillVaultDialog(page, setUp)
}
export const togglePages = page => fileMenu(page, 'Seiten verwalten')
export const zoomButton = (page, direction) =>
  topBar(page).getByRole('button', { name: direction === 'in' ? 'Vergrößern' : 'Verkleinern', exact: true })

/* T21.3: names that changed with the plain-language pass, kept in one place. */
export const closePages = page => topBar(page).getByRole('button', { name: 'Seitenverwaltung schließen', exact: true }).click()
export const closeTable = page => page.getByRole('button', { name: 'Tabellenansicht schließen', exact: true }).click()
/** The footer after a manual save: „Gespeichert · 10:42 · nur auf diesem Gerät“. Phones show it shorter and read out
 *  this full line (T27.4), so there it is the spoken part. */
export const savedStatus = page => page.locator('.draft-save-status:not(:has(.save-spoken)), .draft-save-status .save-spoken')
  .filter({ hasText: /^Gespeichert · [^·]+ · nur auf diesem Gerät$/ })
/** The footer while only automatic saving speaks, before or after its first write. */
export const AUTO_SAVE_STATUS = /^(Automatisch gespeichert · [^·]+|Automatisches Speichern ist aktiv) · nur auf diesem Gerät$/
export const confirmRedaction = page => page.getByRole('button', { name: 'Jetzt endgültig schwärzen', exact: true }).click()
export const redactionFill = page => page.getByRole('combobox', { name: 'Füllung', exact: true })
/* T22.2: text becomes pending redaction areas from a selection or from search hits. */
export const redactSelectionButton = page => page.getByRole('button', { name: 'Auswahl schwärzen', exact: true })
export const redactHitButton = page => page.getByRole('group', { name: 'Treffer schwärzen', exact: true }).getByRole('button', { name: 'Diesen Treffer schwärzen', exact: true })
/** „Alle Treffer schwärzen (N)“: N counts the hits in PDF text not yet marked. */
export const redactAllHitsButton = page => page.getByRole('group', { name: 'Treffer schwärzen', exact: true }).getByRole('button', { name: /^Alle Treffer schwärzen \(\d+\)$/ })
/** The bar's count: „N Bereiche vorgemerkt“ (or „1 Bereich …“), 0 when nothing is pending. */
export const pendingRedactions = async page => {
  const state = page.locator('.redaction-bar .redaction-state strong')
  const text = await state.count() ? await state.textContent() : ''
  return Number(/^(\d+) Bereich/.exec(text ?? '')?.[1] ?? 0)
}
const EXPORT_SIZE = { none: 'Nicht optimieren', lossless: 'Ohne Qualitätsverlust verkleinern', images: 'Bilder verkleinern' }
/** Opens „Weitere Einstellungen“ in the export dialog (file size and password, T26.13) unless it is open. */
export async function exportSettings(page) {
  const toggle = page.getByRole('button', { name: /^Weitere Einstellungen/ })
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click()
}
/** A control under „Weitere Einstellungen“: reading or setting it opens them first. */
const exportSetting = (page, locator) => ({
  check: async options => { await exportSettings(page); return locator.check(options) },
  isChecked: async () => { await exportSettings(page); return locator.isChecked() },
  locator,
})
/** A file size choice in the export dialog: 'none', 'lossless' or 'images'. */
export const exportSizeOption = (page, kind) => exportSetting(page, page.getByRole('radio', { name: new RegExp(`^${EXPORT_SIZE[kind]}`) }))
/** „Mit Passwort schützen“ in the export dialog. */
export const exportProtect = page => exportSetting(page, page.getByRole('checkbox', { name: /Mit Passwort schützen/ }))

/** Pages mount near the view only (T20): scroll until an overlay on a later page exists. */
export async function revealInPages(page, selector) {
  await page.waitForSelector('.pages .page-slot')
  const height = await page.locator('.pages').evaluate(el => el.scrollHeight)
  const step = await page.locator('.pages').evaluate(el => el.clientHeight)
  for (let top = 0; top <= height; top += step) {
    await page.locator('.pages').evaluate((el, value) => { el.scrollTop = value }, top)
    await page.waitForTimeout(120)
    if (await page.locator(selector).count()) break
  }
  await page.locator(selector).first().waitFor()
}

/** WEBKIT_PATH, else Playwright's own WebKit build; else the newest installed one of another Playwright release, which this
 *  Playwright still drives as long as it is the same WebKit version (checked in T36: 2359 and 2388 are WebKit 27.2 like 2370). */
export function webkitPath() {
  if (process.env.WEBKIT_PATH) {
    if (!existsSync(process.env.WEBKIT_PATH)) throw new Error(`WEBKIT_PATH does not exist: ${process.env.WEBKIT_PATH}`)
    return process.env.WEBKIT_PATH
  }
  if (existsSync(webkit.executablePath())) return webkit.executablePath()
  const home = join(webkit.executablePath(), '..', '..')
  const installed = existsSync(home) ? readdirSync(home).filter(name => /^webkit-\d+$/.test(name)).sort((a, b) => Number(b.slice(7)) - Number(a.slice(7))) : []
  for (const name of installed) {
    const path = join(home, name, process.platform === 'win32' ? 'Playwright.exe' : 'pw_run.sh')
    if (existsSync(path)) return path
  }
  throw new Error('WebKit missing. Run npx playwright install webkit or set WEBKIT_PATH.')
}

export function chromiumPath() {
  if (process.env.CHROMIUM_PATH) {
    if (!existsSync(process.env.CHROMIUM_PATH))
      throw new Error(
        `CHROMIUM_PATH does not exist: ${process.env.CHROMIUM_PATH}`,
      )
    return process.env.CHROMIUM_PATH
  }
  if (existsSync(chromium.executablePath())) return chromium.executablePath()
  for (const name of ['chromium', 'chromium-browser', 'google-chrome']) {
    try {
      const command = process.platform === 'win32' ? 'where' : 'which'
      const path = execFileSync(command, [name], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .trim()
        .split(/\r?\n/)[0]
      if (existsSync(path)) return path
    } catch {
      /* Try the next installed browser. */
    }
  }
  throw new Error(
    'Chromium missing. Run npx playwright install chromium or set CHROMIUM_PATH.',
  )
}

/* T24.3: the shape bar is one row of pickers; each choice keeps its name („Füllung: Weiß“, „36 pt Textmarkerbreite“) inside a popover. */
const SHAPE_PICKER = { Füllung: 'Füllung', Kontur: 'Kontur', Farbe: 'Farbe', Konturstärke: 'Konturstärke', Textmarkerbreite: 'Textmarkerbreite' }
export const shapeBar = page => page.getByRole('group', { name: 'Formoptionen', exact: true })
/** The picker that opens a popover, by its name without the current value. */
export const shapePicker = (page, name) => shapeBar(page).getByRole('button', { name: new RegExp(`^${name} \\(`) })
/** Opens the matching popover of the shape bar and picks the choice. */
export async function pickShapeStyle(page, choice) {
  const picker = choice.includes(':') ? choice.split(':')[0] : Object.keys(SHAPE_PICKER).find(name => choice.endsWith(` ${name}`))
  await shapePicker(page, picker).click()
  await shapeBar(page).getByRole('menuitemradio', { name: choice, exact: true }).click()
}
/** Opens „Mehr Formoptionen“ (angle, 90° turns, reset) unless open. */
export async function openShapeMore(page) {
  const more = shapeBar(page).getByRole('button', { name: 'Mehr Formoptionen', exact: true })
  if (await more.getAttribute('aria-expanded') !== 'true') await more.click()
  return shapeBar(page).getByRole('group', { name: 'Mehr Formoptionen', exact: true })
}
/** What „Zuletzt bearbeitet“ holds, opened with this tab's key (dev server only, T39.1): the stores themselves are sealed. */
export const savedDrafts = page => page.evaluate(() => window.__savedDrafts())
