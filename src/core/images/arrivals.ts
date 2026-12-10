// Pictures on their way to a page (T36): picked, dropped or pasted, each is read (decoded) before it can be set. Framework-free.
import type { ObjectArrival } from '../editorMode'
import type { Msg } from '../../i18n'

/** Where a picture stands between the press and the page. It waits for the one before it, is read, and then, decided anew
 *  with the state of that moment (not of the press): set (a lifted foil laid back first), refused with a reason, or dropped in
 *  silence when its document or its page went away meanwhile, or no page is shown (Text ändern, the table view). */
export type ImageWay =
  | { kind: 'waiting' }
  | { kind: 'reading' }
  | { kind: 'set'; landed: boolean }
  | { kind: 'refused'; reason: Msg }
  | { kind: 'dropped'; why: 'otherDocument' | 'noPage' | 'pageGone' }
  | { kind: 'failed'; problem: unknown }

/** What happens once a picture is read: `now` how things stand at that moment, `arrival` the mode's answer at that moment. */
export function imageLanding(now: { sameDocument: boolean; pageThere: boolean }, arrival: ObjectArrival): ImageWay {
  if (!now.sameDocument) return { kind: 'dropped', why: 'otherDocument' }
  if (arrival.kind === 'absent') return { kind: 'dropped', why: 'noPage' }
  if (!now.pageThere) return { kind: 'dropped', why: 'pageGone' }
  if (arrival.kind === 'locked') return { kind: 'refused', reason: arrival.reason }
  return { kind: 'set', landed: arrival.kind === 'land' }
}

/** One picture after another: each job starts when the one before has ended, so two quick pastes are both set, in order, and
 *  only the last stays chosen. A failed one does not hold up the next. */
export class InOrder {
  private last: Promise<unknown> = Promise.resolve()

  run<T>(job: () => Promise<T>): Promise<T> {
    const next = this.last.then(job)
    this.last = next.catch(() => undefined)
    return next
  }
}
