import { expect, test } from 'vitest'
import { NO_NOTICE, noticeOnOpen, noticeText, said } from '../../src/ui/headNotice'

test('a message about a text spot stays when exactly that spot is opened', () => {
  const moved = said('Kommentar #2 liegt jetzt neben der Textstelle. Rückgängig mit Strg+Z.', 'run-7')
  expect(noticeOnOpen(moved, 'run-7')).toBe(moved)
  expect(noticeText(noticeOnOpen(moved, 'run-7'))).toBe('Kommentar #2 liegt jetzt neben der Textstelle. Rückgängig mit Strg+Z.')
})

test('another paragraph or text spot clears it: the message belonged to the one before', () => {
  expect(noticeOnOpen(said('… liegt jetzt neben der Textstelle.', 'run-7'), 'run-8')).toEqual(NO_NOTICE)
  expect(noticeOnOpen(said('Geprüft · passt.'), 'run-7')).toEqual(NO_NOTICE)
  expect(noticeText(NO_NOTICE)).toBe('')
})
