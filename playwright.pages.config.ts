// npm run test:pages: dist built for GitHub Pages (npm run build:pages), served by the spec itself under /pdf-editor/.
import { defineConfig } from '@playwright/test'
import { chromiumPath } from './e2e/browser-paths.mjs'

const root = process.env.QA_ARTIFACT_DIR ?? 'qa-artifacts'

export default defineConfig({
  testDir: 'e2e',
  testMatch: /[\\/]pages-deployment\.spec\.mjs$/,
  outputDir: `${root}/test-results-pages`,
  retries: 0,
  timeout: 240_000,
  reporter: 'list',
  use: {
    browserName: 'chromium',
    locale: 'de-DE',
    trace: 'retain-on-failure',
    // Playwright's own default outside Playwright Test, which the smokes were written for: some wait for a control and go on
    // when it does not come (`.click().catch(() => {})`); Playwright Test would wait until the test times out.
    actionTimeout: 30_000,
    navigationTimeout: 30_000,
    launchOptions: { executablePath: chromiumPath(), args: ['--no-sandbox', '--lang=de-DE'] },
  },
})
