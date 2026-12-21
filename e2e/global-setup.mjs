// Before any spec: the generated PDFs some smokes open (tests/fixtures/, not checked in), made once if one is missing, so a
// single spec runs without preparing anything.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'

export default function globalSetup() {
  if (['tests/fixtures/zweiseitig.pdf', 'tests/fixtures/zwei-teilmengen.pdf'].every(existsSync)) return
  execFileSync(process.execPath, ['scripts/make-fixtures.mjs'], { stdio: 'inherit' })
}
