// The browser smokes under Playwright Test (e2e/*.spec.mjs). `npm run qa:ci` runs them after the unit tests, lint and build.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { defineConfig, type PlaywrightTestConfig, type Project } from '@playwright/test'
import { chromiumPath, webkitPath } from './e2e/browser-paths.mjs'
import { smokePorts } from './e2e/ports.mjs'
import { workerCount } from './e2e/workers.mjs'

const ports = smokePorts()
const DEV = `http://127.0.0.1:${ports.dev}`
const BUILD = `http://127.0.0.1:${ports.build}`
const root = process.env.QA_ARTIFACT_DIR ?? 'qa-artifacts'

/** A spec runs against the build unless its first line says `// qa: dev-server`: only the dev server has the test hooks
 *  (src/ui/devHooks.ts), /src and /node_modules modules under their own names, and the file names that intercepted requests
 *  (page.route) look for. A spec that uses one of them without the line stops the run before anything starts. */
const specs = readdirSync('e2e').filter(name => name.endsWith('.spec.mjs')).map(name => name.slice(0, -'.spec.mjs'.length))
const source = (name: string) => readFileSync(`e2e/${name}.spec.mjs`, 'utf8')
const onDevServer = new Set(specs.filter(name => source(name).startsWith('// qa: dev-server')))
const unmarked = specs.filter(name => !onDevServer.has(name) && /savedDrafts\(|window\.__|['"`]\/(src|node_modules)\/|\.route\(/.test(source(name)))
if (unmarked.length) throw new Error(`These specs use what only the dev server has; start them with // qa: dev-server: ${unmarked.join(', ')}`)

/** Measures main-thread stalls and worker lifetimes: npm run qa runs it alone, after the others (`--project=solo`). */
const SOLO = ['export-worker']
/** Run once more in Playwright's WebKit build, the engine of Safari: the clipboard (T36) and one PDF, one writing tab (Web
 *  Locks and BroadcastChannel between tabs). */
const WEBKIT = ['clipboard', 'draft-one-tab', 'group-webkit']
/** Once more in Playwright's Firefox, on demand only (npx playwright install firefox; --project=firefox): qa and the CI do
 *  not run it. Without the phone variants: Firefox has no `isMobile`. */
const FIREFOX = ['draft-one-tab']
/** Real public forms (npm run fixtures:real); qa:ci leaves them out. */
const REAL = ['mvp-real']
/** Checks dist built under /pdf-editor/ with its own server: playwright.pages.config.ts (npm run test:pages). */
const PAGES = ['pages-deployment']

const files = (names: string[]) => new RegExp(`[\\\\/](${names.join('|')})\\.spec\\.mjs$`)
const none = /^$/
const pick = (names: string[]) => names.length ? files(names) : none
const leftOut = [...SOLO, ...PAGES, ...(process.env.QA_SYNTHETIC_ONLY ? REAL : [])]
const devSpecs = specs.filter(name => onDevServer.has(name) && !leftOut.includes(name))
const buildSpecs = specs.filter(name => !onDevServer.has(name) && !leftOut.includes(name))

const external = process.env.SMOKE_URL
export const chromiumUse: Project['use'] = chromiumProjectUse()
function chromiumProjectUse(): Project['use'] {
  const args = ['--no-sandbox', '--lang=de-DE']
  try {
    return { browserName: 'chromium', launchOptions: { executablePath: chromiumPath(), args } }
  } catch {
    // A run of only the webkit or firefox project needs no Chromium; a Chromium project then fails with Playwright's message.
    return { browserName: 'chromium', launchOptions: { args } }
  }
}
function webkitUse(): Project['use'] {
  try {
    return { browserName: 'webkit', launchOptions: { executablePath: webkitPath() } }
  } catch {
    // Playwright then says which WebKit build is missing.
    return { browserName: 'webkit' }
  }
}

const config: PlaywrightTestConfig = defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.mjs',
  outputDir: `${root}/test-results`,
  retries: 0,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  workers: workerCount(),
  // The slowest smokes took about a minute on four cores and two and a half on the CI runner; the old runner stopped a step
  // after four minutes, the font suites after seven (textbox-export-position.spec.mjs sets its own).
  timeout: 240_000,
  globalTimeout: 30 * 60_000,
  // qa.mjs runs the solo project as a second run, with a report of its own.
  reporter: [['list'], ['json', { outputFile: `${root}/${process.env.QA_REPORT ?? 'playwright-results'}.json` }]],
  use: {
    locale: 'de-DE',
    // Recording costs about a fifth of the run: on in CI, where a failure cannot be watched again; locally with QA_TRACE=1.
    trace: process.env.CI || process.env.QA_TRACE ? 'retain-on-failure' : 'off',
    // Playwright's own default outside Playwright Test, which the smokes were written for: some wait for a control and go on
    // when it does not come (`.click().catch(() => {})`); Playwright Test would wait until the test times out.
    actionTimeout: 30_000,
    navigationTimeout: 30_000,
  },
  projects: [
    { name: 'dev', testMatch: pick(devSpecs), use: { ...chromiumUse, baseURL: external ?? DEV } },
    { name: 'build', testMatch: pick(buildSpecs), use: { ...chromiumUse, baseURL: external ?? BUILD } },
    { name: 'webkit', testMatch: pick(WEBKIT), use: { ...webkitUse(), baseURL: external ?? DEV } },
    { name: 'firefox', testMatch: pick(FIREFOX), grepInvert: /on the phone/, use: { browserName: 'firefox', baseURL: external ?? DEV } },
    { name: 'solo', testMatch: pick(SOLO), outputDir: `${root}/test-results-solo`, use: { ...chromiumUse, baseURL: external ?? DEV } },
  ],
  // SMOKE_URL points every project at a server of one's own. The build preview serves dist/: without it the build project
  // stops with a note to build first (e2e/smoke-fixtures.mjs).
  webServer: external ? undefined : [
    { command: `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port ${ports.dev} --strictPort`, url: DEV, reuseExistingServer: false, timeout: 60_000 },
    ...(existsSync('dist/index.html')
      ? [{ command: `node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port ${ports.build} --strictPort`, url: BUILD, reuseExistingServer: false, timeout: 60_000 }]
      : []),
  ],
})
export default config
