// ADR-005: the cross-check reads the finished file with readers of its own; it shares no logic with the remover (only the
// content lexer, from sourceText). Code outside the redaction reaches it only through its entry points, so a change made
// for another feature cannot quietly change what the check sees.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'

const SRC = resolve(__dirname, '../../src')
/** The modules of the cross-check (`verify.ts` and what it reads with). */
const CHECK = new Set(['verify', 'canary', 'residues', 'fontCheck', 'fontCheckPrograms', 'fonts', 'cmap', 'streams', 'paint', 'images', 'geometry', 'types', 'areaText']
  .map(name => `core/redaction/${name}`))
/** A fixed table of CFF standard strings, read by the check and the font cleaner alike: data, no logic. */
const SHARED = new Set(['core/redaction/cffStandardStrings'])
/** What code outside the redaction may import of the check: run it, read the text under the areas first, its types. */
const ENTRY_POINTS = new Set(['core/redaction/verify', 'core/redaction/areaText', 'core/redaction/types'])

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? files(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [join(dir, entry.name)] : [])
const moduleOf = (file: string) => relative(SRC, file).replaceAll('\\', '/').replace(/\.tsx?$/, '')

/** Every module a file imports, re-exports or loads dynamically, as a path under src without extension. */
function importsOf(file: string): string[] {
  const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf8'), true, true)
  return importedFiles.map(({ fileName }) => fileName).filter(name => name.startsWith('.'))
    .map(name => moduleOf(resolve(dirname(file), name)).replace(/\/index$/, ''))
}

const graph = files(SRC).map(file => ({ module: moduleOf(file), imports: importsOf(file) }))

it('the remover side of the redaction imports nothing of the cross-check', () => {
  const remover = graph.filter(({ module }) => module.startsWith('core/redaction/') && !CHECK.has(module) && !SHARED.has(module))
  expect(remover.length).toBeGreaterThan(10)
  const crossings = remover.flatMap(({ module, imports }) => imports.filter(target => CHECK.has(target)).map(target => `${module} → ${target}`))
  expect(crossings).toEqual([])
})

it('code outside the redaction reaches the cross-check only through its entry points', () => {
  const outside = graph.filter(({ module }) => !module.startsWith('core/redaction/'))
  const crossings = outside.flatMap(({ module, imports }) =>
    imports.filter(target => CHECK.has(target) && !ENTRY_POINTS.has(target)).map(target => `${module} → ${target}`))
  expect(crossings).toEqual([])
})

it('reads static, re-exported and dynamic imports alike', () => {
  const source = `import { a } from "../redaction/streams"\nexport { b } from './x'\nconst c = await import('../redaction/fonts')`
  const found = ts.preProcessFile(source, true, true).importedFiles.map(item => item.fileName)
  expect(found).toEqual(['../redaction/streams', './x', '../redaction/fonts'])
})
