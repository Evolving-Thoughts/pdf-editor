// Run from the repository root. Never converts a failed test into a green run.
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { chromiumPath } from './browser-helper.mjs'
import { runQaStep } from './qa-step.mjs'
import { longestFirst, runInPool, workerCount } from './qa-pool.mjs'
const root = resolve(process.env.QA_ARTIFACT_DIR ?? 'qa-artifacts')
mkdirSync(root, { recursive: true })
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const syntheticOnly = process.argv.includes('--synthetic-only')
/** `--smokes redaction,export`: only the smokes whose name holds one of the words, against a fresh build; unit tests and lint
 *  are left out (they run in npm test and npm run lint). For an area while working on it, never instead of the full run. */
const smokesArg = process.argv.find((arg, index) => process.argv[index - 1] === '--smokes')
const onlySmokes = smokesArg ? smokesArg.split(',').map(word => word.trim()).filter(Boolean) : null
const results = []
function notRun(name, reason) {
  results.push({ name, status: 'NOT_RUN', reason })
  console.log(`NOT_RUN ${name}: ${reason}`)
}
async function run(name, command, args, env = {}, timeoutMs) {
  const result = await runQaStep({ name, command, args, root, env, timeoutMs })
  results.push(result)
  return result
}
const startedAt = Date.now()
const workers = workerCount()
/** Rough seconds per step on the CI runner, for the order only. */
const CI_SECONDS = {
  'textbox-export-additional-smoke': 142, 'textbox-export-standard-smoke': 91, 'redaction-smoke': 67,
  'textbox-export-noto-smoke': 64, 'signature-smoke': 56, 'bars-layout-smoke': 55, 'compression-smoke': 50,
  'margin-notes-smoke': 45, 'tooltip-smoke': 40, 'redaction-geometry-smoke': 35, 'shapes-smoke': 31,
  'images-smoke': 29, 'precise-redaction-smoke': 28, 'source-text-smoke': 24, 'search-import-smoke': 20,
  'image-rotation-smoke': 19, 'ocr-smoke': 18, 'pages-selection-smoke': 18, 'note-strip-smoke': 18, 'a4-smoke': 18,
  'acroform-smoke': 17, 'thumbnails-smoke': 16, 'shapes-repeat-smoke': 15,
}
/** Steps that measure main-thread stalls or worker lifetimes run alone, after the others. */
const SOLO = new Set(['export-worker-smoke'])

let server, preview
try {
  await run('qa-runner-tests', process.execPath, [
    '--test',
    'scripts/qa-step.node-check.mjs',
  ])
  await run('fixtures', process.execPath, ['scripts/make-fixtures.mjs'])
  if (syntheticOnly) {
    notRun(
      'real-fixture-hashes',
      'Real PDFs are excluded from this CI run; check locally with npm run qa.',
    )
  } else {
    await run('real-fixture-hashes', process.execPath, [
      'scripts/fetch-real-fixtures.mjs',
      '--verify-only',
    ])
  }
  // Unit tests take half the cores and some PDF tests run close to their 60 s limit on four cores: they run alone.
  if (onlySmokes) {
    notRun('test', `Only the smokes for: ${onlySmokes.join(', ')}`)
    notRun('lint', `Only the smokes for: ${onlySmokes.join(', ')}`)
    await run('build', npm, ['run', 'build'])
  } else {
    await run('test', npm, ['run', 'test'])
    await runInPool(['lint', 'build'].map((name) => () => run(name, npm, ['run', name])), 2)
  }
  if (results.some((x) => x.status === 'FAIL'))
    throw new Error('Preflight failed; inspect logs.')
  // Smokes run against the build qa just made: it loads faster than the dev server, which has to transform every module for
  // every browser. Only smokes that need the dev server's test hooks or its /src modules run there.
  if (!process.env.SMOKE_URL) {
    server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5234', '--strictPort'], { stdio: 'ignore' })
    server.on('error', (error) => console.error(error))
    preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '5236', '--strictPort'], { stdio: 'ignore' })
    preview.on('error', (error) => console.error(error))
  }
  const url = process.env.SMOKE_URL ?? 'http://127.0.0.1:5234'
  const buildUrl = process.env.SMOKE_URL ?? 'http://127.0.0.1:5236'
  for (const [target, child] of [[url, server], [buildUrl, preview]]) {
    let ready = false
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child && child.exitCode !== null)
        throw new Error(`QA server for ${target} exited (port in use?).`)
      try {
        if ((await fetch(target)).ok) {
          ready = true
          break
        }
      } catch {
        /* wait */
      }
      await new Promise((r) => setTimeout(r, 100))
    }
    if (!ready) throw new Error(`QA server ${target} did not become ready`)
  }
  /** A smoke runs against the build unless its first line says `// qa: dev-server`: only the dev server has the test hooks
   *  (src/ui/devHooks.ts), /src and /node_modules modules under their own names, and the file names that intercepted requests
   *  (page.route) look for. A smoke that uses one of them without the line is stopped before anything runs. */
  const needsDevServer = (script) => readFileSync(`scripts/${script}.mjs`, 'utf8').startsWith('// qa: dev-server')
  const usesDevOnly = (script) => /savedDrafts\(|window\.__|['"`]\/(src|node_modules)\/|\.route\(/.test(readFileSync(`scripts/${script}.mjs`, 'utf8'))
  const browser = chromiumPath()
  const textboxSuites = {
    'textbox-export-standard-smoke': 'standard',
    'textbox-export-noto-smoke': 'noto',
    'textbox-export-additional-smoke': 'additional',
  }
  const scripts = [
    'smoke',
    'textbox-focus-smoke',
    'textbox-tools-comments-smoke',
    'clipboard-smoke',
    'clipboard-webkit-smoke',
    'foil-smoke',
    'source-text-smoke',
    'source-text-mixed-smoke',
    'source-text-selection-smoke',
    'source-text-blocks-smoke',
    'source-text-locks-smoke',
    'source-text-bounds-smoke',
    'pages-redaction-undo-smoke',
    'page-marks-smoke',
    'source-text-phone-smoke',
    'source-text-steady-smoke',
    'drawing-smoke',
    'toolbar-smoke',
    'editor-layout-smoke',
    'focus-smoke',
    'keyboard-place-smoke',
    'object-focus-smoke',
    'focus-request-smoke',
    'open-early-smoke',
    'comments-touch-smoke',
    'margin-notes-smoke',
    'note-strip-smoke',
    'comment-pin-focus-smoke',
    'comment-pins-smoke',
    'touch-targets-smoke',
    'phone-textbar-smoke',
    'phone-chrome-smoke',
    'tooltip-smoke',
    'help-smoke',
    'en-smoke',
    'field-edge-smoke',
    'bars-layout-smoke',
    'signature-smoke',
    'vault-smoke',
    'pwa-smoke',
    'details-smoke',
    'images-smoke',
    'image-rotation-smoke',
    'shapes-smoke',
    'shapes-repeat-smoke',
    'multi-select-smoke',
    'page-carry-smoke',
    ...Object.keys(textboxSuites),
    'manual-save-smoke',
    'document-switch-smoke',
    'status-language-smoke',
    'a4-smoke',
    'page-import-forms-smoke',
    'pages-edges-smoke',
    'bugs-smoke',
    'pages-selection-smoke',
    'pages-smoke',
    'page-rebuild-smoke',
    'thumbnails-smoke',
    'acroform-smoke',
    'form-fields-smoke',
    'field-suggestions-signed-smoke',
    'redaction-smoke',
    'redaction-geometry-smoke',
    'precise-redaction-smoke',
    'sensitive-redaction-smoke',
    'redaction-residues-smoke',
    'app-part-smoke',
    'redaction-navigation-smoke',
    'search-import-smoke',
    'large-document-smoke',
    'text-selection-smoke',
    'preflight-smoke',
    'compression-smoke',
    'share-smoke',
    'page-images-smoke',
    'scan-smoke',
    'scan-keep-smoke',
    'scan-camera-smoke',
    'scan-photo-smoke',
    'pdf-worker-smoke',
    'pdf-worker-hang-smoke',
    'boot-smoke',
    'lost-capture-smoke',
    'signature-rotate-smoke',
    'structure-optimization-smoke',
    'export-worker-smoke',
    'metadata-smoke',
    'page-labels-smoke',
    'watermark-smoke',
    'stamps-smoke',
    'ocr-smoke',
    'table-smoke',
    'table-redaction-undo-smoke',
    'table-pages-undo-smoke',
    'draft-conflict-typing-smoke',
    'draft-open-only-smoke',
    'leave-save-smoke',
    'storage-full-smoke',
    ...(syntheticOnly ? [] : ['mvp-real-smoke']),
  ]
  /** The file a step runs: the three font groups share one smoke, and the WebKit clipboard step is the clipboard smoke. */
  const scriptOf = (name) => textboxSuites[name] ? 'textbox-export-position-smoke' : name === 'clipboard-webkit-smoke' ? 'clipboard-smoke' : name
  const unmarked = [...new Set(scripts.map(scriptOf))].filter(script => usesDevOnly(script) && !needsDevServer(script))
  if (unmarked.length) throw new Error(`These smokes use what only the dev server has; start them with // qa: dev-server: ${unmarked.join(', ')}`)

  const smoke = (name) => () => {
    const out = join(root, name)
    mkdirSync(out, { recursive: true })
    const fontGroup = textboxSuites[name]
    // The clipboard in WebKit, the engine of Safari (T36): the same smoke in Playwright's WebKit build.
    const webkit = name === 'clipboard-webkit-smoke'
    const script = scriptOf(name)
    return run(name, process.execPath, [`scripts/${script}.mjs`], {
      TEXTBOX_FONT_GROUP: fontGroup ?? 'all',
      SMOKE_URL: needsDevServer(script) ? url : buildUrl,
      CHROMIUM_PATH: browser,
      SMOKE_ARTIFACT_DIR: out,
      ...(webkit ? { SMOKE_BROWSER: 'webkit' } : {}),
    }, fontGroup ? 420000 : undefined)
  }
  const chosen = onlySmokes ? scripts.filter((name) => onlySmokes.some((word) => name.includes(word))) : scripts
  if (onlySmokes && !chosen.length) throw new Error(`No smoke matches ${onlySmokes.join(', ')}`)
  const steps = Object.fromEntries(chosen.map((name) => [name, smoke(name)]))
  const shared = longestFirst(chosen.filter((name) => !SOLO.has(name)), CI_SECONDS)
  console.log(`QA: ${shared.length} steps on ${workers} workers, then ${chosen.filter((name) => SOLO.has(name)).length} alone`)
  await runInPool(shared.map((name) => steps[name]), workers)
  for (const name of chosen.filter((name) => SOLO.has(name))) await steps[name]()
  if (syntheticOnly) {
    notRun(
      'mvp-real-smoke',
      'Real PDFs are checked manually/locally, not in CI.',
    )
    notRun(
      'mvp-production',
      'The real-PDF production suite is excluded from CI; build remains checked.',
    )
  }
  // The real-fixture suite uses a Node PDF.js parser, so it also runs against dist.
  if (!syntheticOnly && !onlySmokes && !process.env.SMOKE_URL) {
    server.kill()
    server = spawn(
      process.execPath,
      [
        'node_modules/vite/bin/vite.js',
        'preview',
        '--host',
        '127.0.0.1',
        '--port',
        '5235',
        '--strictPort',
      ],
      { stdio: 'ignore' },
    )
    let previewReady = false
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) throw new Error('Production preview exited')
      try {
        if ((await fetch('http://127.0.0.1:5235')).ok) {
          previewReady = true
          break
        }
      } catch {
        /* wait */
      }
      await new Promise((r) => setTimeout(r, 100))
    }
    if (!previewReady) throw new Error('Production preview not ready')
    const out = join(root, 'mvp-production')
    mkdirSync(out, { recursive: true })
    await run(
      'mvp-production',
      process.execPath,
      ['scripts/mvp-real-smoke.mjs'],
      {
        SMOKE_URL: 'http://127.0.0.1:5235',
        CHROMIUM_PATH: browser,
        SMOKE_ARTIFACT_DIR: out,
      },
    )
  } else if (!syntheticOnly) {
    results.push({
      name: 'mvp-production',
      status: 'NOT_RUN',
      reason:
        'SMOKE_URL points to an external server; run without SMOKE_URL to verify the built bundle.',
    })
  }
} catch (error) {
  results.push({ name: 'runner', status: 'FAIL', error: String(error) })
  console.error(error)
} finally {
  server?.kill()
  preview?.kill()
  const failed = results.filter((x) => x.status === 'FAIL').map((x) => x.name)
  console.log(`QA total ${Math.round((Date.now() - startedAt) / 1000)}s on ${workers} workers: ` +
    `${results.filter((x) => x.status === 'PASS').length} PASS, ${failed.length} FAIL, ` +
    `${results.filter((x) => x.status === 'NOT_RUN').length} NOT_RUN${failed.length ? ` (${failed.join(', ')})` : ''}`)
  writeFileSync(
    join(root, 'results.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        scope: syntheticOnly
          ? 'Synthetic CI only; real PDFs and Acrobat/macOS Preview require manual/local validation.'
          : 'Automated only; Acrobat/macOS Preview require manual validation.',
        results,
      },
      null,
      2,
    ),
  )
  writeFileSync(
    join(root, 'results.md'),
    '# Automated MVP QA\n\nAcrobat and macOS Preview are NOT covered.\n\n' +
      (syntheticOnly
        ? 'Real PDFs are excluded: manual/local validation required.\n\n'
        : '') +
      results
        .map(
          (x) =>
            `- ${x.status}: ${x.name}${x.error ? ` — ${x.error}` : x.reason ? ` — ${x.reason}` : ''}`,
        )
        .join('\n') +
      '\n',
  )
  process.exitCode = results.some((x) => x.status === 'FAIL') ? 1 : 0
}
