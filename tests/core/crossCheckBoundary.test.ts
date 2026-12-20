// ADR-005: the cross-check reads the finished file with its own readers. Code outside the redaction
// shares them only through this list, so a change made for another feature cannot quietly change the check.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { expect, it } from 'vitest'

const SRC = join(__dirname, '../../src')
const CROSS_CHECK_READERS = /from '[./]*\/?(?:core\/)?redaction\/(streams|fonts|fontCheck|fontCheckPrograms|cmap|paint|images|canary)'/

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? files(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : [])
}

it('no code outside the redaction imports the readers of the cross-check (calling verifyRedaction is fine)', () => {
  const outside = files(SRC).filter(file => !relative(SRC, file).replaceAll('\\', '/').startsWith('core/redaction/'))
  const users = outside.filter(file => CROSS_CHECK_READERS.test(readFileSync(file, 'utf8'))).map(file => relative(SRC, file).replaceAll('\\', '/'))
  expect(users).toEqual([])
})
