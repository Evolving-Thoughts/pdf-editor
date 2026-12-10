// Pictures and pasted PDFs on their way to a page (T36): picked, dropped or pasted, each is read (decoded) before it can be
// set. Framework-free.
import type { ObjectArrival } from '../editorMode'
import type { Msg } from '../../i18n'

/** Where a picture stands between the press and the page. It waits for the one before it, is read, and then, decided anew
 *  with the state of that moment (not of the press): held while an export or a redaction runs (and the pages that follow it are
 *  drawn), then decided again; set (a lifted foil laid back first), refused with a reason, or dropped in silence when its
 *  document or its page went away meanwhile, or no page is shown (Text ändern, the table view). */
export type ImageWay =
  | { kind: 'waiting' }
  | { kind: 'reading' }
  | { kind: 'held' }
  | { kind: 'set'; landed: boolean }
  | { kind: 'refused'; reason: Msg }
  | { kind: 'dropped'; why: 'otherDocument' | 'noPage' | 'pageGone' }
  | { kind: 'failed'; problem: unknown }

/** How things stand when something arrives. `working`: an export or a redaction runs; what arrives then waits for its end. */
export interface ArrivalNow {
  sameDocument: boolean
  working: boolean
}

/** What happens once a picture is read: `now` how things stand at that moment, `arrival` the mode's answer at that moment. */
export function imageLanding(now: ArrivalNow & { pageThere: boolean }, arrival: ObjectArrival): ImageWay {
  if (!now.sameDocument) return { kind: 'dropped', why: 'otherDocument' }
  if (now.working) return { kind: 'held' }
  if (arrival.kind === 'absent') return { kind: 'dropped', why: 'noPage' }
  if (!now.pageThere) return { kind: 'dropped', why: 'pageGone' }
  if (arrival.kind === 'locked') return { kind: 'refused', reason: arrival.reason }
  return { kind: 'set', landed: arrival.kind === 'land' }
}

/** Where a pasted PDF stands when its turn comes: held like a picture, dropped when its document went away, refused for a lock
 *  of „Seiten einfügen“ (`locked`, already decided by the caller), else its pages go in. */
export type PdfWay =
  | { kind: 'held' }
  | { kind: 'dropped'; why: 'otherDocument' }
  | { kind: 'refused'; reason: Msg }
  | { kind: 'insert' }

export function pdfLanding(now: ArrivalNow, locked: Msg | null): PdfWay {
  if (!now.sameDocument) return { kind: 'dropped', why: 'otherDocument' }
  if (now.working) return { kind: 'held' }
  return locked ? { kind: 'refused', reason: locked } : { kind: 'insert' }
}

/** Decides, and while the answer is `held` waits until `free` (no export, redaction or page rebuild running) and decides again
 *  with the state of that moment. Waiting inside an `InOrder` job keeps everything behind it waiting too, in order. */
export async function whenLanded<W extends { kind: string }>(decide: () => W, free: () => Promise<void>): Promise<W> {
  for (let way = decide(); ; way = decide()) {
    if (way.kind !== 'held') return way
    await free()
  }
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
