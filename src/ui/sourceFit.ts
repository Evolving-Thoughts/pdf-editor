import type { FitStatus } from '../core/sourceText/inlineLayout'
import { fitReason } from '../core/sourceText/paragraphCheck'
import { msg, say, t } from '../i18n'

const overCount = (status: { before: number; after: number; room: number }) => Math.max(1, status.after - status.before - status.room)
/** „Der Text ist eine Zeile zu lang für den Platz darunter.“ */
export function overflowTitle(status: FitStatus) {
  if (status.kind !== 'overflow') return status.kind === 'limit' ? say(status.reason) : say(msg('sourceText.fit.noFit'))
  return t.sourceText.fit.tooLong(overCount(status))
}

/** Fit message for the inline editor (live layout; the session decides on leaving, the PDF check at last).
 * `searched`: the missing characters were also looked for in the same typeface elsewhere in the document.
 * `waysShown`: the ways out beside the paragraph say why it does not fit; here only the lines are named.
 * `detail`: what follows „Passt nicht · “, for the flag at a paragraph left open. */
export function fitMessage(status: FitStatus | undefined, searched = false, waysShown = false): { tone: string; text: string; detail?: string } {
  const fit = t.sourceText.fit
  const bad = (detail: string) => ({ tone: 'bad', text: fit.notFitBecause(detail), detail })
  if (!status || status.kind === 'wide') return { tone: 'bad', text: say(fitReason(status)) }
  // Too long: lines needed against the room, so their difference is what the ways out call too long.
  const lines = status.kind === 'overflow' ? fit.linesRoom(status.after, status.after - overCount(status))
    : status.before === status.after ? fit.lines(status.after) : fit.linesChanged(status.before, status.after)
  if (waysShown && (status.kind === 'overflow' || status.kind === 'limit')) return bad(lines)
  switch (status.kind) {
    case 'same': return { tone: 'neutral', text: fit.same(lines) }
    case 'ok': return { tone: 'good', text: fit.ok(lines, status.after < status.before) }
    case 'overflow': return bad(`${lines}: ${overflowTitle(status)}`)
    case 'limit': return bad(say(status.reason))
    case 'pinned': return bad(say(fitReason(status)))
    case 'missing': case 'invalid': return { tone: 'bad', text: say(fitReason(status, searched)) }
    default: return { tone: 'bad', text: say(fitReason(status)) }
  }
}
