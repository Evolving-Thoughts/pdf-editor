// Run from the repository root. Never converts a failed test into a green run.
// Unit tests, lint and build, then the browser smokes under Playwright Test (playwright.config.ts, e2e/*.spec.mjs).
import { spawn } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve, join } from 'node:path'
import { expectedSpecs, fileFilter, missingSpecs } from './qa-expect.mjs'
import { runQaStep } from './qa-step.mjs'
const root = resolve(process.env.QA_ARTIFACT_DIR ?? 'qa-artifacts')
mkdirSync(root, { recursive: true })
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const syntheticOnly = process.argv.includes('--synthetic-only')
/** `--smokes redaction,export`: only the specs whose file name holds one of the words, against a fresh build; unit tests and
 *  lint are left out (they run in npm test and npm run lint). For an area while working on it, never instead of the full run. */
const smokesArg = process.argv.find((arg, index) => process.argv[index - 1] === '--smokes')
const onlySmokes = smokesArg ? smokesArg.split(',').map(word => word.trim()).filter(Boolean) : null
/** `--shard 2/2`: this run's part of the smokes (the CI runs the parts side by side). Unit tests and lint run in part 1;
 *  whether every spec ran is checked over all parts afterwards (scripts/qa-merge.mjs). */
const shardArg = process.argv.find((arg, index) => process.argv[index - 1] === '--shard')
const shard = shardArg && /^\d+\/\d+$/.test(shardArg) ? shardArg : null
if (shardArg && !shard) throw new Error(`--shard wants a part like 1/2, not ${shardArg}`)
const firstShard = !shard || shard.startsWith('1/')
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
/** Playwright Test with its output on the console and in <root>/<report>.log; every test becomes a line of the results. */
async function playwright(report, args) {
  const log = createWriteStream(join(root, `${report}.log`))
  const code = await new Promise((done) => {
    const child = spawn(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', ...args], {
      env: { ...process.env, QA_REPORT: report, ...(syntheticOnly ? { QA_SYNTHETIC_ONLY: '1' } : {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { process.stdout.write(chunk); log.write(chunk) })
    child.on('error', error => { log.write(String(error) + '\n'); done(1) })
    child.on('close', done)
  })
  await new Promise(done => log.end(done))
  const path = join(root, `${report}.json`)
  const tests = existsSync(path) ? collectTests(JSON.parse(readFileSync(path, 'utf8'))) : []
  results.push(...tests)
  // A run that failed before or beside its tests (config, web server, global timeout) is a failure of its own.
  if (code !== 0 && !tests.some(test => test.status === 'FAIL')) results.push({ name: report, status: 'FAIL', code })
}
function collectTests(report) {
  const tests = []
  const walk = (suite, file) => {
    for (const spec of suite.specs ?? []) for (const test of spec.tests) {
      const last = test.results.at(-1)
      const status = test.status === 'skipped' ? 'NOT_RUN' : test.status === 'expected' ? 'PASS' : 'FAIL'
      tests.push({
        name: `${test.projectName} › ${file} › ${spec.title}`, file: basename(file ?? ''), status, seconds: Math.round((last?.duration ?? 0) / 1000),
        ...(status === 'FAIL' ? { error: last?.error?.message?.replace(/\x1b\[[0-9;]*m/g, '').split('\n')[0] } : {}),
        ...(status === 'NOT_RUN' ? { reason: last?.annotations?.find(a => a.type === 'skip')?.description ?? 'skipped' } : {}),
      })
    }
    for (const child of suite.suites ?? []) walk(child, file ?? child.file)
  }
  for (const suite of report.suites ?? []) walk(suite, suite.file)
  return tests
}
const startedAt = Date.now()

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
  if (onlySmokes || !firstShard) {
    const why = onlySmokes ? `Only the smokes for: ${onlySmokes.join(', ')}` : `Run in part 1 of ${shard}`
    notRun('test', why)
    notRun('lint', why)
    await run('build', npm, ['run', 'build'])
  } else {
    await run('test', npm, ['run', 'test'])
    await Promise.all(['lint', 'build'].map((name) => run(name, npm, ['run', name])))
  }
  if (results.some((x) => x.status === 'FAIL'))
    throw new Error('Preflight failed; inspect logs.')

  // The smokes run against the build qa just made (project build): it loads faster than the dev server, which has to
  // transform every module for every browser. Specs marked `// qa: dev-server` run there (dev, webkit, solo).
  // Every spec that should run must report a test that ran: nothing renamed, filtered or `test.only` away passes as less.
  const expected = expectedSpecs(readdirSync('e2e'), { only: onlySmokes, leftOut: ['pages-deployment', ...(syntheticOnly ? ['mvp-real'] : [])] })
  if (!expected.length) throw new Error(`No smoke matches ${onlySmokes?.join(', ')}`)
  const filter = [...(onlySmokes ? expected.map(fileFilter) : []), ...(shard ? [`--shard=${shard}`] : [])]
  const before = results.length
  // --pass-with-no-tests: a filter may pick specs of only one of the two runs; missingSpecs below decides.
  await playwright('playwright-results', ['--project=dev', '--project=build', '--project=webkit', '--forbid-only', '--pass-with-no-tests', ...filter])
  // export-worker measures main-thread stalls and worker lifetimes: alone, after the others.
  await playwright('playwright-solo', ['--project=solo', '--workers=1', '--forbid-only', '--pass-with-no-tests', ...filter])
  // A part runs only some specs: qa-merge.mjs checks them all together.
  if (!shard) for (const name of missingSpecs(expected, results.slice(before)))
    results.push({ name, status: 'FAIL', error: 'no test of this spec ran (renamed, left out of every project, skipped or test.only elsewhere)' })
  if (syntheticOnly) notRun('mvp-real', 'Real PDFs are checked manually/locally, not in CI.')
} catch (error) {
  results.push({ name: 'runner', status: 'FAIL', error: String(error) })
  console.error(error)
} finally {
  const failed = results.filter((x) => x.status === 'FAIL').map((x) => x.name)
  console.log(`QA total ${Math.round((Date.now() - startedAt) / 1000)}s: ` +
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
