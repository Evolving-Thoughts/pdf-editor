// T26.1: writes the redaction test cases R1–R34 (docs/t26-precise-redaction-and-fixes.md,
// Teil A) to tests/fixtures/redaction/ (not checked in), with a manifest of
// areas, canaries and expectations. Usage: node scripts/make-redaction-fixtures.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { redactionFixtures, STATE_CASES } from './fixtures/redaction-fixtures.mjs'

const dir = 'tests/fixtures/redaction'
mkdirSync(dir, { recursive: true })
const manifest = []
for (const fixture of await redactionFixtures()) {
  const file = `${fixture.id}.pdf`
  writeFileSync(`${dir}/${file}`, fixture.bytes)
  const { bytes, canaries, ...rest } = fixture
  manifest.push({ ...rest, file, size: bytes.length, canaries: { texts: canaries.texts, codes: canaries.codes.map(c => Buffer.from(c).toString('hex')) } })
  console.log(`${dir}/${file} (${bytes.length} bytes)`)
}
for (const state of STATE_CASES) manifest.push(state)
writeFileSync(`${dir}/manifest.json`, JSON.stringify(manifest, null, 2))
console.log(`${dir}/manifest.json: ${manifest.length} Fälle`)
