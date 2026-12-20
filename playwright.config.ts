// The browser smokes under Playwright Test (e2e/*.spec.mjs). `npm run qa:ci` runs them after the unit tests, lint and build.
import { availableParallelism } from 'node:os'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { defineConfig, type PlaywrightTestConfig, type Project } from '@playwright/test'
import { chromiumPath, webkitPath } from './scripts/browser-paths.mjs'

const DEV = 'http://127.0.0.1:5334'
const BUILD = 'http://127.0.0.1:5336'
const root = process.env.QA_ARTIFACT_DIR ?? 'qa-artifacts'

/** QA_WORKERS wins; otherwise three (fewer on fewer cores), and on a big machine one per four cores, at most six. A smoke keeps
 *  about four cores busy (browser, renderer, PDF and OCR workers, its share of the servers); past six on 24 cores the run got
 *  barely faster and load-dependent timing started to show. */
export function workerCount(env = process.env, cores = availableParallelism()) {
  const asked = Number.parseInt(env.QA_WORKERS ?? '', 10)
  return asked > 0 ? asked : Math.max(1, Math.min(cores, Math.max(3, Math.min(6, Math.floor(cores / 4)))))
}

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
/** The clipboard in WebKit, the engine of Safari (T36): the same spec once more in Playwright's WebKit build. */
const WEBKIT = ['clipboard']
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
export const chromiumUse: Project['use'] = {
  browserName: 'chromium',
  launchOptions: { executablePath: chromiumPath(), args: ['--no-sandbox', '--lang=de-DE'] },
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
  outputDir: `${root}/test-results`,
  retries: 0,
  fullyParallel: false,
  workers: workerCount(),
  // The slowest smokes took about a minute on four cores and two and a half on the CI runner; the old runner stopped a step
  // after four minutes, the font suites after seven (textbox-export-position.spec.mjs sets its own).
  timeout: 240_000,
  globalTimeout: 30 * 60_000,
  reporter: [['list'], ['json', { outputFile: `${root}/playwright-results.json` }]],
  use: {
    locale: 'de-DE',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'dev', testMatch: pick(devSpecs), use: { ...chromiumUse, baseURL: external ?? DEV } },
    { name: 'build', testMatch: pick(buildSpecs), use: { ...chromiumUse, baseURL: external ?? BUILD } },
    { name: 'webkit', testMatch: pick(WEBKIT), use: { ...webkitUse(), baseURL: external ?? DEV } },
    { name: 'solo', testMatch: pick(SOLO), outputDir: `${root}/test-results-solo`, use: { ...chromiumUse, baseURL: external ?? DEV } },
  ],
  // SMOKE_URL points every project at a server of one's own. The build preview serves dist/: without it the build project
  // stops with a note to build first (e2e/smoke-fixtures.mjs).
  webServer: external ? undefined : [
    { command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5334 --strictPort', url: DEV, reuseExistingServer: false, timeout: 60_000 },
    ...(existsSync('dist/index.html')
      ? [{ command: 'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5336 --strictPort', url: BUILD, reuseExistingServer: false, timeout: 60_000 }]
      : []),
  ],
})
export default config
