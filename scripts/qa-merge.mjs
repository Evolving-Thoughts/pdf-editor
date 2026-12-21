// The CI runs the smokes in parts (npm run qa:ci -- --shard i/n). This reads each part's results.json and fails unless
// every part passed, unit tests and lint ran, and every spec reported a test that ran in one of the parts.
// Usage: node scripts/qa-merge.mjs <part folder> [<part folder> …]
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expectedSpecs, missingSpecs } from './qa-expect.mjs'

export function mergeParts(parts, specFiles) {
  const results = parts.flatMap(part => part.results)
  const problems = results.filter(result => result.status === 'FAIL').map(result => `${result.name}: ${result.error ?? 'failed'}`)
  for (const step of ['test', 'lint']) if (!results.some(result => result.name === step && result.status === 'PASS')) problems.push(`${step} did not run in any part`)
  const expected = expectedSpecs(specFiles, { leftOut: ['pages-deployment', 'mvp-real'] })
  for (const name of missingSpecs(expected, results)) problems.push(`${name}: no test of this spec ran in any part`)
  return problems
}

if (process.argv[1]?.endsWith('qa-merge.mjs')) {
  const folders = process.argv.slice(2)
  if (!folders.length) throw new Error('Name the folders of the parts.')
  const parts = folders.map(folder => {
    const path = join(folder, 'results.json')
    if (!existsSync(path)) return { results: [{ name: folder, status: 'FAIL', error: 'no results.json: the part did not finish' }] }
    return JSON.parse(readFileSync(path, 'utf8'))
  })
  const problems = mergeParts(parts, readdirSync('e2e'))
  const passed = parts.flatMap(part => part.results).filter(result => result.status === 'PASS').length
  for (const problem of problems) console.error(`FAIL ${problem}`)
  console.log(`QA parts ${folders.length}: ${passed} PASS, ${problems.length} problems`)
  process.exitCode = problems.length ? 1 : 0
}
