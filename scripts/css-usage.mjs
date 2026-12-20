// Which CSS selectors no smoke ever matched: run `SMOKE_COVERAGE=1 npm run qa:ci`, then
// `node scripts/css-usage.mjs [qa-artifacts]`. A selector listed here is a candidate, not proof: states no smoke reaches
// (hover, a narrow screen with help open, errors, offline, printing) do not count, so check each by hand before removing it.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = process.argv[2] ?? 'qa-artifacts'
const walk = (dir) => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : [path] })
const used = new Map()
let files = 0
for (const file of walk(root).filter((path) => path.endsWith('.css.json'))) {
  files++
  for (const [selector, hit] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) used.set(selector, (used.get(selector) ?? false) || hit)
}
const never = [...used].filter(([, hit]) => !hit).map(([selector]) => selector)
console.log(`${files} pages, ${used.size} rules, ${never.length} never matched`)
for (const selector of never.sort()) console.log(selector)
