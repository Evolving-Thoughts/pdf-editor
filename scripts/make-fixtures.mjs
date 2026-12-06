// Generates the test fixtures in tests/fixtures/ (not checked into the repo).
// Usage: node scripts/make-fixtures.mjs
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { twoSubsetsPdf } from './fixtures/two-subsets.mjs'

const doc = await PDFDocument.create()
const font = await doc.embedFont(StandardFonts.Helvetica)
for (let i = 1; i <= 2; i++) {
  const page = doc.addPage([595, 842]) // A4
  page.drawText(`Fixture page ${i}`, { x: 50, y: 780, size: 24, font })
}
mkdirSync('tests/fixtures', { recursive: true })
writeFileSync('tests/fixtures/zweiseitig.pdf', await doc.save())
console.log('tests/fixtures/zweiseitig.pdf created')
// T21.8: one typeface as two subsets on two pages; „ß“ only in the second one.
writeFileSync('tests/fixtures/zwei-teilmengen.pdf', await twoSubsetsPdf())
console.log('tests/fixtures/zwei-teilmengen.pdf created')
