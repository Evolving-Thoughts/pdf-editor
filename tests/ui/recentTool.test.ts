import { expect, test } from 'vitest'
import { takesRecentSlot } from '../../src/core/editorMode'
import { loadRecentTool, RECENT_TOOL_KEY, saveRecentTool } from '../../src/ui/recentTool'

const memory = () => {
  const values = new Map<string, string>()
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
}

test('the last tool from „Mehr“ survives a reload', () => {
  const storage = memory()
  expect(loadRecentTool(storage)).toBeNull()
  expect(saveRecentTool(storage, 'table')).toBe(true)
  expect(loadRecentTool(storage)).toBe('table')
})

test('a tool with its own bar never takes the slot (T22.2): Schwärzen brings the redaction bar', () => {
  expect(takesRecentSlot('redact')).toBe(false)
  expect(takesRecentSlot('rect')).toBe(true)
  const storage = memory()
  storage.setItem(RECENT_TOOL_KEY, 'redact')
  expect(loadRecentTool(storage)).toBeNull()
})

test('unknown or foreign values are ignored', () => {
  const storage = memory()
  storage.setItem(RECENT_TOOL_KEY, 'sign')
  expect(loadRecentTool(storage)).toBeNull()
  storage.setItem(RECENT_TOOL_KEY, '<script>')
  expect(loadRecentTool(storage)).toBeNull()
})

test('the pen sits in „Mehr“ (T22.5) and can take the slot', () => {
  const storage = memory()
  expect(saveRecentTool(storage, 'pen')).toBe(true)
  expect(loadRecentTool(storage)).toBe('pen')
})

test('a refusing browser does not break the bar', () => {
  const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('full') } }
  expect(loadRecentTool(broken)).toBeNull()
  expect(saveRecentTool(broken, 'rect')).toBe(false)
  expect(loadRecentTool(undefined)).toBeNull()
  expect(saveRecentTool(undefined, 'rect')).toBe(false)
})
