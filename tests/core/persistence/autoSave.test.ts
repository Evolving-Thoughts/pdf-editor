import { expect, test } from 'vitest'
import { autoSaveFor, autoSaveStep, NO_AUTO_SAVE } from '../../../src/core/persistence/autoSave'

test('a failed automatic save is a state of its own, not the last success', () => {
  const saved = autoSaveStep(NO_AUTO_SAVE, { type: 'saved', draftId: 'a', changed: true })
  expect(autoSaveStep(saved, { type: 'failed', draftId: 'a' })).toEqual({ kind: 'failed', draftId: 'a' })
})

test('failing again changes nothing, so the problem is announced once', () => {
  const failed = autoSaveStep(NO_AUTO_SAVE, { type: 'failed', draftId: 'a' })
  expect(autoSaveStep(failed, { type: 'failed', draftId: 'a' })).toBe(failed)
})

test('the next successful save recovers, once', () => {
  const failed = autoSaveStep(NO_AUTO_SAVE, { type: 'failed', draftId: 'a' })
  const recovered = autoSaveStep(failed, { type: 'saved', draftId: 'a', changed: true })
  expect(recovered).toEqual({ kind: 'saved', draftId: 'a', recovered: true })
  expect(autoSaveStep(recovered, { type: 'saved', draftId: 'a', changed: true })).toEqual({ kind: 'saved', draftId: 'a', recovered: false })
})

test('the outcome of another draft does not show for the open one', () => {
  const failed = autoSaveStep(NO_AUTO_SAVE, { type: 'failed', draftId: 'old' })
  expect(autoSaveFor(failed, 'new')).toBe(NO_AUTO_SAVE)
  expect(autoSaveFor(failed, 'old')).toBe(failed)
  expect(autoSaveStep(failed, { type: 'saved', draftId: 'new', changed: true })).toEqual({ kind: 'saved', draftId: 'new', recovered: false })
})

test('the save right after opening, before any change, is not reported as saving', () => {
  expect(autoSaveStep(NO_AUTO_SAVE, { type: 'saved', draftId: 'a', changed: false })).toBe(NO_AUTO_SAVE)
  const saved = autoSaveStep(NO_AUTO_SAVE, { type: 'saved', draftId: 'a', changed: true })
  expect(saved).toEqual({ kind: 'saved', draftId: 'a', recovered: false })
  expect(autoSaveStep(saved, { type: 'saved', draftId: 'a', changed: false })).toBe(saved)
  const failed = autoSaveStep(NO_AUTO_SAVE, { type: 'failed', draftId: 'a' })
  expect(autoSaveStep(failed, { type: 'saved', draftId: 'a', changed: false })).toEqual({ kind: 'saved', draftId: 'a', recovered: true })
})
