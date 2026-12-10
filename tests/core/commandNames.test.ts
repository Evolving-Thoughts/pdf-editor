// E4 (T33.1): every command carries its own undo name; `replaceOverlays` („wegradieren“) belongs to the eraser alone.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(__dirname, '../../src')
const files = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name)
  return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : []
})
const calls = (text: string) => text.split('\n').filter(line => /\breplaceOverlays\(/.test(line) && !/^\s*(\/\/|\*)/.test(line))

describe('undo names (E4)', () => {
  it('only the eraser (PageView) and the command itself use replaceOverlays', () => {
    const found = files(SRC).flatMap(path => calls(readFileSync(path, 'utf8')).map(line => `${relative(SRC, path).replace(/\\/g, '/')}: ${line.trim()}`))
    expect(found.filter(line => !line.startsWith('core/commands.ts:'))).toEqual([
      'ui/PageView.tsx: if (after !== before) store.dispatch(replaceOverlays(before, after))',
    ])
  })
  it('the step names exist in both languages', async () => {
    const { objectsCore: de } = await import('../../src/i18n/de/core/objects')
    const { objectsCore: en } = await import('../../src/i18n/en/core/objects')
    const undo = (table: object) => Object.keys(table).filter(key => key.startsWith('objects.undo.')).sort()
    expect(undo(en)).toEqual(undo(de))
    const names = undo(de).map(key => (de as Record<string, unknown>)[key]).filter(value => typeof value === 'string')
    expect(new Set(names).size).toBe(names.length)
  })
})
