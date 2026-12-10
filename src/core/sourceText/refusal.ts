/** A change of the original text that was refused before anything was written, as a core text (ADR-004). */
import { MessageError, msg, say, type Msg, type Text } from '../../i18n'

const UNCHANGED = 'sourceText.unchanged'

/** Refuses the change: the reason, said with „Es wurde nichts verändert.“ after it. */
export function fail(reason: Msg): never {
  throw new MessageError(reason.key === UNCHANGED ? reason : msg(UNCHANGED, reason))
}

/** The reason alone, without „Es wurde nichts verändert.“. */
export const bareReason = (reason: Msg): Text => (reason.key === UNCHANGED ? reason.args[0] as Text : reason)

/** Why a change was refused, without „Es wurde nichts verändert.“: a core text, else the message of a plain error. */
export function refusalReason(problem: unknown): Text | undefined {
  if (problem instanceof MessageError) return bareReason(problem.msg)
  if (problem instanceof Error) return problem.message.replace(/ Es wurde nichts verändert\.$/, '')
  return undefined
}

/** What a failure inside a nested text says: a core text, the message of a plain error, else `fallback`. */
export const innerReason = (problem: unknown, fallback: Msg): Msg | string =>
  problem instanceof MessageError ? bareReason(problem.msg) : problem instanceof Error ? problem.message : fallback

/** A failure as the worker posts it (structured clone): the German sentence for logs and, for a core text, its key and values. */
export interface PostedFailure { error: string; msg?: Msg }
export function postedFailure(problem: unknown): PostedFailure {
  if (problem instanceof MessageError) return { error: problem.message, msg: problem.msg }
  if (problem instanceof Error) return { error: problem.message }
  const failed = msg('sourceText.worker.failed')
  return { error: say(failed, 'de'), msg: failed }
}
/** The failure again on the page side. */
export const receivedFailure = (posted: PostedFailure): Error => (posted.msg ? new MessageError(posted.msg) : new Error(posted.error))
