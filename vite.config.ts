import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { configDefaults, defineConfig } from 'vitest/config'
import { serviceWorker } from './pwa/plugin.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), serviceWorker()],
  test: {
    // PDF and font tests are CPU heavy: one worker per core starves them, and 5 s failed without a defect.
    testTimeout: 60_000,
    maxWorkers: '75%',
    // Every file still gets a fresh module graph; threads start faster than processes.
    pool: 'threads',
    // e2e/*.spec.mjs are the browser smokes: Playwright Test runs them (playwright.config.ts).
    exclude: [...configDefaults.exclude, 'e2e/**'],
    // The same pdf-lib version as one file instead of hundreds: loading it was half a second per test file.
    alias: [{ find: /^pdf-lib$/, replacement: fileURLToPath(new URL('./node_modules/pdf-lib/dist/pdf-lib.js', import.meta.url)) }],
  },
  // Loaded on demand: prebundling it up front avoids a reload in the running dev server.
  optimizeDeps: { include: ['tesseract.js'] },
})
