// What every smoke gets from Playwright Test: `launchBrowser()` as the smokes knew it, an artifact folder of its own, and the
// browser Playwright launched, so traces, timeouts and the worker's isolation hold for every context a smoke opens.
import { test as base } from '@playwright/test'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { keepVaultOpen, withPasswordVault } from './browser-helper.mjs'

const ARTIFACTS = resolve(process.env.QA_ARTIFACT_DIR ?? 'qa-artifacts')

export const test = base.extend({
  /** Appended to the folder name when one spec holds tests that write the same files (the font groups). */
  artifactSuffix: ['', { option: true }],
  /** SMOKE_ARTIFACT_DIR: qa-artifacts/<spec>[-<suffix>][-webkit], made before the test; the CI reads exported PDFs there. */
  artifactDir: [async ({ artifactSuffix }, use, testInfo) => {
    const name = [basename(testInfo.file, '.spec.mjs'), artifactSuffix, ['webkit', 'firefox'].includes(testInfo.project.name) ? testInfo.project.name : '']
      .filter(Boolean).join('-')
    const dir = join(ARTIFACTS, name)
    mkdirSync(dir, { recursive: true })
    const before = process.env.SMOKE_ARTIFACT_DIR
    process.env.SMOKE_ARTIFACT_DIR = dir
    await use(dir)
    if (before === undefined) delete process.env.SMOKE_ARTIFACT_DIR
    else process.env.SMOKE_ARTIFACT_DIR = before
  }, { auto: true }],
  /**
   * The browser of this worker, set up as the smokes expect it. Every context starts as a German browser (T30.2) unless a test
   * asks for another `locale` (en-smoke); `newPage` goes through `newContext`. T39.1: the app remembers nothing without a vault,
   * so contexts keep drafts in a password vault (no authenticator in a headless browser), set up on the first visit and unlocked
   * after every reload. `vault: false` leaves the vault to the smoke (vault-smoke); `passkeys: true` keeps the browser's own
   * answer about passkeys. `close()` closes what this test opened, not the browser the next test gets.
   */
  launchBrowser: async ({ browser, artifactDir, baseURL }, use, testInfo) => {
    if (testInfo.project.name === 'build' && !process.env.SMOKE_URL && !existsSync('dist/index.html'))
      throw new Error(`${baseURL} serves dist/, which is missing: npm run build first.`)
    const coverage = process.env.SMOKE_COVERAGE ? new Coverage(artifactDir) : null
    const contexts = new Set()
    const newContext = browser.newContext.bind(browser)
    const closeAll = async () => {
      await coverage?.stopAll()
      await Promise.all([...contexts].map(context => context.close()))
    }
    browser.newContext = async ({ passkeys = false, vault = !passkeys, ...options } = {}) => {
      const context = await newContext({ locale: 'de-DE', ...options })
      contexts.add(context)
      context.once('close', () => contexts.delete(context))
      if (!passkeys) await withPasswordVault(context)
      if (vault) {
        const newPage = context.newPage.bind(context)
        context.newPage = async () => keepVaultOpen(await newPage())
      }
      coverage?.record(context)
      return context
    }
    browser.close = closeAll
    try {
      await use(async () => browser)
    } finally {
      await closeAll()
      delete browser.newContext
      delete browser.close
    }
  },
})

/** SMOKE_COVERAGE=1: the app's JS coverage of every page (main thread, Chromium only) goes to <artifact folder>/coverage, as
 *  covered lines of the served source, and which CSS selectors matched, for scripts/css-usage.mjs. */
class Coverage {
  pages = new Set()
  css = new Map()
  constructor(dir) { this.dir = join(dir, 'coverage') }
  record(context) {
    const newPage = context.newPage.bind(context)
    context.newPage = async (...args) => {
      const page = await newPage(...args)
      if (context.browser()?.browserType().name() !== 'chromium') return page
      await page.coverage.startJSCoverage({ resetOnNavigation: false })
      this.css.set(page, await trackCssRules(page))
      this.pages.add(page)
      const close = page.close.bind(page)
      page.close = async (...a) => { await this.stop(page); return close(...a) }
      return page
    }
    const close = context.close.bind(context)
    context.close = async (...a) => { await Promise.all([...this.pages].filter(p => p.context() === context).map(p => this.stop(p))); return close(...a) }
  }
  stopAll() { return Promise.all([...this.pages].map(page => this.stop(page))) }
  async stop(page) {
    if (!this.pages.delete(page)) return
    const entries = await page.coverage.stopJSCoverage().catch(() => [])
    const css = await this.css.get(page)?.stop().catch(() => ({}))
    this.css.delete(page)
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
    mkdirSync(this.dir, { recursive: true })
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    writeFileSync(join(this.dir, `${stamp}.json`), JSON.stringify(lines))
    if (css && Object.keys(css).length) writeFileSync(join(this.dir, `${stamp}.css.json`), JSON.stringify(css))
  }
}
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
function cssRules(text) {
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
