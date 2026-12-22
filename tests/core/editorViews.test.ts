import { beforeEach, expect, test, vi } from 'vitest'
import { EditorViews, PAGE_START } from '../../src/core/editorViews'

let views: EditorViews
beforeEach(() => { views = new EditorViews() })

test.each([
  ['page manager', (v: EditorViews, page: number) => v.togglePages(page), (v: EditorViews) => v.togglePages(0), 'pages'],
  ['text correction', (v: EditorViews, page: number) => v.toggleSourceText(page), (v: EditorViews) => v.toggleSourceText(0), 'sourceText'],
  ['table', (v: EditorViews, page: number) => v.openTable(page), (v: EditorViews) => v.closeMain(), 'table'],
] as const)('the %s opens at the visible page, and the document returns to the page last shown there', (_, open, close, main) => {
  open(views, 4)
  expect(views.main).toBe(main)
  expect(views.viewedPage).toBe(4)
  expect(views.returnPage).toBeNull()
  views.rememberPage(7)
  close(views)
  expect(views.main).toBe('document')
  expect(views.returnPage).toBe(7)
})

test('there is only one main view, and switching keeps the page', () => {
  views.togglePages(2)
  views.rememberPage(5)
  views.toggleSourceText(0)
  expect(views.main).toBe('sourceText')
  expect(views.viewedPage).toBe(5)
  expect(views.returnPage).toBeNull()
})

test.each([
  ['the button', (v: EditorViews) => v.toggleSearch(0)],
  ['the shortcut', (v: EditorViews) => v.openSearch(0)],
] as const)('search through %s leaves every other view and returns to the page', (_, search) => {
  for (const open of [(page: number) => views.togglePages(page), (page: number) => views.openTable(page)]) {
    views = new EditorViews()
    open(3)
    search(views)
    expect(views).toMatchObject({ main: 'document', searchOpen: true, returnPage: 3 })
  }
})

test('the shortcut keeps search open, the button closes it', () => {
  views.openSearch(0)
  views.openSearch(0)
  expect(views.searchOpen).toBe(true)
  views.toggleSearch(0)
  expect(views.searchOpen).toBe(false)
})

test('opening a main view closes search and dialogs', () => {
  views.openSearch(0)
  views.togglePages(0)
  expect(views.searchOpen).toBe(false)
  views.openDialog('info', 0)
  views.toggleSourceText(0)
  expect(views.dialog).toBeNull()
})

test('document info stays over the open view', () => {
  views.toggleSourceText(2)
  views.openDialog('info', 0)
  expect(views).toMatchObject({ main: 'sourceText', dialog: 'info', returnPage: null })
})

test('dialogs on the document leave the text correction and keep its page', () => {
  views.toggleSourceText(2)
  views.rememberPage(6)
  views.openDialog('ocr', 0)
  expect(views).toMatchObject({ main: 'document', dialog: 'ocr', viewedPage: 6, returnPage: 6 })
})

test('OCR opened from the document starts at the visible page', () => {
  views.openDialog('ocr', 3)
  expect(views.viewedPage).toBe(3)
  expect(views.returnPage).toBeNull()
})

test('closing the table or text correction returns to the page', () => {
  views.openTable(1)
  views.closeMain()
  expect(views).toMatchObject({ main: 'document', returnPage: 1 })
  views.returned()
  expect(views.returnPage).toBeNull()
})

test('a jump into the document wins over the remembered page', () => {
  views.togglePages(1)
  views.showDocument()
  expect(views).toMatchObject({ main: 'document', returnPage: null })
})

test('a new document starts over', () => {
  views.togglePages(4)
  views.openDialog('info', 0)
  views.reset()
  expect(views).toMatchObject({ main: 'document', dialog: null, searchOpen: false, viewedPage: 0, returnPage: null })
})

test('following the visible page does not cause a render', () => {
  const listener = vi.fn()
  views.subscribe(listener)
  views.rememberPage(3)
  expect(listener).not.toHaveBeenCalled()
  views.togglePages(0)
  expect(listener).toHaveBeenCalledOnce()
})

test('text correction opens with the page where the document showed it, and the document gets it back where text correction left it', () => {
  views.toggleSourceText(2, 80)
  expect(views.handedTop).toEqual({ kind: 'at', top: 80 })
  views.closeMain(-40)
  expect(views).toMatchObject({ main: 'document', returnPage: 2, handedTop: { kind: 'at', top: -40 } })
  views.returned()
  expect(views.handedTop).toEqual(PAGE_START)
})

test('after the page rode up under the head, the document gets it back where it was before, riding from where it is seen (T28.2)', () => {
  views.toggleSourceText(2, 380)
  views.closeMain(380, 60)
  expect(views.handedTop).toEqual({ kind: 'at', top: 380, from: 60 })
  views.returned()
  expect(views.handedTop).toEqual(PAGE_START)
})

test('a view switch without a place starts the page at the top of the view, as before', () => {
  views.toggleSourceText(2, 80)
  views.closeMain()
  expect(views.handedTop).toEqual(PAGE_START)
  views.openTable(1)
  expect(views.handedTop).toEqual(PAGE_START)
})

test('a jump or a new document forgets the place', () => {
  views.toggleSourceText(2, 80)
  views.showDocument()
  expect(views.handedTop).toEqual(PAGE_START)
  views.toggleSourceText(2, 80)
  views.reset()
  expect(views.handedTop).toEqual(PAGE_START)
})

test('shown again after a display error: the document at the page last seen, nothing open over it', () => {
  const views = new EditorViews()
  views.toggleSourceText(3, 120)
  views.rememberPage(4)
  views.openDialog('info', 4)
  let told = 0
  views.subscribe(() => { told += 1 })
  views.restart()
  expect(views).toMatchObject({ main: 'document', dialog: null, searchOpen: false, returnPage: 4 })
  expect(told).toBe(1)
})
