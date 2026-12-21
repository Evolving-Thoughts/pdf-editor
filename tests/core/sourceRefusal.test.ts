import { expect, test } from 'vitest'
import { sourceTextBlocker, sourceTextRefusal } from '../../src/core/sourceText/revision'
import type { EditorState } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import { refusalText } from '../../src/core/sourceText/revision'
import { say, type Msg } from '../../src/i18n'

const text = (message: Msg | undefined) => (message ? say(message) : '')

test('a page named by its number, and in English its own sentence', () => {
  expect(say(refusalText('form', 3))).toBe('Auf Seite 3 kannst du den Originaltext nicht ändern, weil sie zu einem XFA-Formular gehört.')
  expect(say(refusalText('form'), 'en')).toBe('On this page you cannot change the original text because it belongs to an XFA form.')
  expect(say(refusalText('redacted', 2), 'en')).toBe('On page 2 you cannot change the original text because it was redacted as an image.')
})

const page: DocumentPage = { id: 'p', name: '1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 }
const state = (p: Partial<DocumentPage>, extra: Partial<EditorState> = {}): EditorState => ({ overlays: [], pages: [{ ...page, ...p }], ...extra })

test('a plain page can be changed', () => {
  expect(sourceTextRefusal(state({}), 'p')).toBeNull()
  expect(sourceTextBlocker(state({}), 'p')).toBeNull()
})

test('each reason is said as one sentence, with why in a second one', () => {
  // Ordinary form fields are obstacles, not a reason (T38); XFA is.
  expect(sourceTextRefusal(state({ hasForms: true }), 'p')).toBeNull()
  expect(sourceTextRefusal(state({ hasXfa: true }), 'p')?.reason).toBe('form')
  expect(text(sourceTextRefusal(state({ hasXfa: true }), 'p')?.text)).toBe('Auf dieser Seite kannst du den Originaltext nicht ändern, weil sie zu einem XFA-Formular gehört.')
  // Turned, scaled and cropped pages are read in source space with the shown part as a limit (T38).
  expect(sourceTextRefusal(state({ rotation: 90, unit: 2 }), 'p')).toBeNull()
  expect(sourceTextRefusal(state({ cropped: true }), 'p')).toBeNull() // the visible box is a limit for the worker (T38)
  const redacted = sourceTextRefusal(state({ redacted: true }), 'p')
  expect(text(redacted?.text)).toMatch(/weil sie als Bild geschwärzt wurde/)
  expect(text(redacted?.why).length).toBeGreaterThan(20)
  // Pending redactions and edits lock single paragraphs, not the page (paragraphLocks.test.ts).
  expect(sourceTextRefusal(state({}, { redactions: [{ id: 'r', pageId: 'p', x: 0, y: 0, width: 1, height: 1, fill: 'black' }] }), 'p')).toBeNull()
  expect(sourceTextRefusal(state({}, { overlays: [{ id: 'c', kind: 'comment', pageId: 'p', x: 1, y: 1, note: '', createdAt: 0 }] }), 'p')).toBeNull()
  expect(sourceTextBlocker(state({ hasXfa: true }), 'p')).toEqual(sourceTextRefusal(state({ hasXfa: true }), 'p')!.text)
})

test('a precisely redacted page can be changed, one redacted as an image says so (T26.12, T38)', () => {
  const frame = { box: page.box, unit: 1, rotation: 0 }
  expect(sourceTextRefusal(state({ redacted: true, redaction: { as: 'precise', areas: [], frame } }), 'p')).toBeNull()
  expect(text(sourceTextRefusal(state({ redacted: true, redaction: { as: 'raster', reason: 'image-filter', areas: [], frame } }), 'p')?.why)).toMatch(/Bild/)
  expect(text(sourceTextRefusal(state({ redacted: true }), 'p')?.why)).toMatch(/Bild/)
})
