// Codex r5 6: a reload agreed to with „Neu laden“ is not asked about once more by the browser, but only for the stand agreed to.
import { expect, test, vi } from 'vitest'
import { AppUpdateSession } from '../../src/core/pwa/appUpdate'
import { agreeToUnload, askBeforeUnload, UnloadQuestion } from '../../src/ui/unloadQuestion'

const unloadEvent = () => {
  const event = { prevented: false, returnValue: undefined as unknown, preventDefault() { event.prevented = true } }
  return event
}
const asks = () => { const event = unloadEvent(); askBeforeUnload(event as unknown as BeforeUnloadEvent); return event.prevented }

test('after consenting to „Neu laden“ the reload goes without the browser asking; an edit since asks again', async () => {
  let stand = 'A:1'
  const update = new AppUpdateSession({ mayLeave: async () => true, stand: () => stand })
  update.documentShown(true)
  update.found(() => undefined)
  expect(asks()).toBe(true)
  expect(await update.apply()).toBe(true)
  // The page reloads once the new version controls it (serviceWorkerWatch → useAppUpdate's reload).
  agreeToUnload(() => update.reloadOnTakeover)
  expect(asks()).toBe(false)
  stand = 'A:2'
  expect(asks()).toBe(true)
  agreeToUnload(() => false)
})

test('the document and an open scan ask on their own: one that is done does not silence the other', () => {
  const target = { addEventListener: vi.fn(), removeEventListener: vi.fn() }, question = new UnloadQuestion(target)
  question.set('scan', false)
  expect(target.addEventListener).not.toHaveBeenCalled()
  question.set('document', true)
  question.set('scan', true)
  expect(target.addEventListener).toHaveBeenCalledTimes(1)
  question.set('document', false)
  expect(target.removeEventListener).not.toHaveBeenCalled()
  question.set('scan', false)
  expect(target.removeEventListener).toHaveBeenCalledTimes(1)
})
