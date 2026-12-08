import { expect, test } from 'vitest'
import { sourceTextBlocker, sourceTextRefusal } from '../../src/core/sourceText/revision'
import type { EditorState } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'

const page: DocumentPage = { id: 'p', name: '1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 }
const state = (p: Partial<DocumentPage>, extra: Partial<EditorState> = {}): EditorState => ({ overlays: [], pages: [{ ...page, ...p }], ...extra })

test('a plain page can be changed', () => {
  expect(sourceTextRefusal(state({}), 'p')).toBeNull()
  expect(sourceTextBlocker(state({}), 'p')).toBeNull()
})

test('each reason is said as one sentence, with why in a second one', () => {
  expect(sourceTextRefusal(state({ hasForms: true }), 'p')).toMatchObject({ reason: 'form', text: 'Auf dieser Seite kannst du den Originaltext nicht ändern, weil sie ein ausfüllbares Formular ist.' })
  expect(sourceTextRefusal(state({ rotation: 90 }), 'p')?.text).toMatch(/weil sie gedreht ist/)
  expect(sourceTextRefusal(state({ cropped: true }), 'p')?.text).toMatch(/weil sie zugeschnitten ist/)
  const redacted = sourceTextRefusal(state({ redacted: true }), 'p')
  expect(redacted?.text).toMatch(/weil sie geschwärzt wurde/)
  expect(redacted?.why.length).toBeGreaterThan(20)
  // Pending redactions and edits lock single paragraphs, not the page (paragraphLocks.test.ts).
  expect(sourceTextRefusal(state({}, { redactions: [{ id: 'r', pageId: 'p', x: 0, y: 0, width: 1, height: 1, fill: 'black' }] }), 'p')).toBeNull()
  expect(sourceTextRefusal(state({}, { overlays: [{ id: 'c', kind: 'comment', pageId: 'p', x: 1, y: 1, note: '', createdAt: 0 }] }), 'p')).toBeNull()
  expect(sourceTextBlocker(state({ hasForms: true }), 'p')).toBe(sourceTextRefusal(state({ hasForms: true }), 'p')!.text)
})

test('a redacted page says how it was redacted, not always „als Bild“ (T26.12)', () => {
  const frame = { box: page.box, unit: 1, rotation: 0 }
  expect(sourceTextRefusal(state({ redacted: true, redaction: { as: 'precise', areas: [], frame } }), 'p')?.why).not.toMatch(/Bild/)
  expect(sourceTextRefusal(state({ redacted: true, redaction: { as: 'raster', reason: 'image-filter', areas: [], frame } }), 'p')?.why).toMatch(/Bild/)
  expect(sourceTextRefusal(state({ redacted: true }), 'p')?.why).toMatch(/Bild/)
})
