import { expect, test } from 'vitest'
import { fileDrop } from '../../src/core/fileDrop'

const pdf = { type: 'application/pdf', name: 'a.pdf' }
const named = { type: '', name: 'B.PDF' }
const png = { type: 'image/png', name: 'a.png' }
const jpeg = { type: 'image/jpeg', name: 'a.jpg' }
const free = { exportOpen: false, onPage: false, busy: false }

test('one PDF opens, by its type or its name', () => {
  expect(fileDrop([pdf], free)).toEqual({ kind: 'open', file: pdf })
  expect(fileDrop([named], free)).toEqual({ kind: 'open', file: named })
})

test('pictures on a page are the page\'s; elsewhere, or mixed with a PDF, they are not one PDF', () => {
  expect(fileDrop([png, jpeg], { ...free, onPage: true })).toEqual({ kind: 'pass' })
  expect(fileDrop([png], free)).toEqual({ kind: 'refused' })
  expect(fileDrop([png, pdf], { ...free, onPage: true })).toEqual({ kind: 'refused' })
  expect(fileDrop([{ type: 'image/gif', name: 'a.gif' }], { ...free, onPage: true })).toEqual({ kind: 'refused' })
  expect(fileDrop([pdf, named], free)).toEqual({ kind: 'refused' })
})

test('nothing dropped passes; an open export dialog or a busy document takes the drop and does nothing', () => {
  expect(fileDrop([], { ...free, exportOpen: true })).toEqual({ kind: 'pass' })
  expect(fileDrop([png], { ...free, onPage: true, exportOpen: true })).toEqual({ kind: 'held' })
  expect(fileDrop([pdf], { ...free, busy: true })).toEqual({ kind: 'held' })
  expect(fileDrop([png], { ...free, onPage: true, busy: true })).toEqual({ kind: 'pass' })
  expect(fileDrop([png, png, pdf], { ...free, busy: true })).toEqual({ kind: 'held' })
})
