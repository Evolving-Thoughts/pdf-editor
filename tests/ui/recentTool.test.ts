import { expect, test } from 'vitest'
import { loadRecentTool, RECENT_TOOL_KEY, saveRecentTool } from '../../src/ui/recentTool'

const memory = () => {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
}

test('the last tool from „Mehr“ survives a reload', () => {
  const storage = memory()
  expect(loadRecentTool(storage)).toBeNull()
  expect(saveRecentTool(storage, 'redact')).toBe(true)
  expect(loadRecentTool(storage)).toBe('redact')
})

test('unknown or foreign values are ignored', () => {
  const storage = memory()
  storage.setItem(RECENT_TOOL_KEY, 'pen')
  expect(loadRecentTool(storage)).toBeNull()
  storage.setItem(RECENT_TOOL_KEY, '<script>')
  expect(loadRecentTool(storage)).toBeNull()
})

test('a refusing browser does not break the bar', () => {
  const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('full') } }
  expect(loadRecentTool(broken)).toBeNull()
  expect(saveRecentTool(broken, 'rect')).toBe(false)
  expect(loadRecentTool(undefined)).toBeNull()
  expect(saveRecentTool(undefined, 'rect')).toBe(false)
})
