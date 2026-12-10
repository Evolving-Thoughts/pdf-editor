/** The check of each changed paragraph in „Text ändern“, as one explicit state
 * with one transition function. Leaving a paragraph queues its check; checks
 * run one at a time; a result is only taken over while it is current (same run,
 * same text). A refused paragraph stays as an open draft with its reason. */
import type { Text } from '../../i18n'

/** How a paragraph is fitted: as typed, a little tighter, or with the following paragraphs moved down. */
export type Way = { kind: 'plain' } | { kind: 'tighten'; percent: number } | { kind: 'push'; shift: number }
export type ParagraphCheck =
  | { kind: 'draft' }
  | { kind: 'queued'; text: string; way: Way }
  | { kind: 'checking'; run: number; text: string; way: Way }
  | { kind: 'open'; text: string; reason: Text }
export interface Checks {
  items: Readonly<Record<string, ParagraphCheck>>
  /** Last run token handed out. */
  run: number
  /** Keys in the order they were queued. */
  queue: readonly string[]
}
export type CheckEvent =
  | { type: 'edit'; key: string }
  | { type: 'leave'; key: string; text: string; problem?: Text }
  | { type: 'choose'; key: string; text: string; way: Way }
  | { type: 'start'; key: string }
  | { type: 'passed'; key: string; run: number }
  | { type: 'refused'; key: string; run: number; reason: Text }
  | { type: 'stale'; key: string; run: number }
  | { type: 'discard'; key: string }
  | { type: 'rename'; from: string; to: string }

export const NO_CHECKS: Checks = { items: {}, run: 0, queue: [] }
const DRAFT: ParagraphCheck = { kind: 'draft' }
const PLAIN: Way = { kind: 'plain' }

export const checkOf = (s: Checks, key: string): ParagraphCheck => s.items[key] ?? DRAFT
/** May the result of `run` for `text` be taken over? */
export function isCurrent(s: Checks, key: string, run: number, text: string) {
  const c = s.items[key]
  return c?.kind === 'checking' && c.run === run && c.text === text
}
export const nextQueued = (s: Checks): string | undefined =>
  Object.values(s.items).some(c => c.kind === 'checking') ? undefined : s.queue.find(k => s.items[k]?.kind === 'queued')

function put(s: Checks, key: string, check: ParagraphCheck | undefined): Checks {
  const items = { ...s.items }
  if (check && check.kind !== 'draft') items[key] = check
  else delete items[key]
  const queue = s.queue.filter(k => k !== key)
  if (check?.kind === 'queued') queue.push(key)
  return { ...s, items, queue }
}

export function paragraphStep(s: Checks, e: CheckEvent): Checks {
  const c = s.items['key' in e ? e.key : e.from]
  switch (e.type) {
    case 'edit': return c ? put(s, e.key, undefined) : s
    case 'leave': return put(s, e.key, e.problem ? { kind: 'open', text: e.text, reason: e.problem } : { kind: 'queued', text: e.text, way: PLAIN })
    case 'choose': return put(s, e.key, { kind: 'queued', text: e.text, way: e.way })
    case 'start': {
      if (c?.kind !== 'queued') return s
      const run = s.run + 1
      return { ...put(s, e.key, { kind: 'checking', run, text: c.text, way: c.way }), run }
    }
    case 'passed': return c?.kind === 'checking' && c.run === e.run ? put(s, e.key, undefined) : s
    case 'refused': return c?.kind === 'checking' && c.run === e.run ? put(s, e.key, { kind: 'open', text: c.text, reason: e.reason }) : s
    case 'stale': return c?.kind === 'checking' && c.run === e.run ? put(s, e.key, { kind: 'queued', text: c.text, way: c.way }) : s
    case 'discard': return put(s, e.key, undefined)
    case 'rename': {
      if (!c || e.from === e.to) return s
      const items = { ...s.items, [e.to]: c }
      delete items[e.from]
      return { ...s, items, queue: s.queue.map(k => (k === e.from ? e.to : k)) }
    }
  }
}

/** A paragraph's identity across re-analyses of its page: original text and the
 * origin of its first line (an edit of another paragraph changes neither). */
export const paragraphIdentity = (text: string, left: number, baseline: number) => `${left.toFixed(2)}\u0002${baseline.toFixed(2)}\u0002${text}`
export function identityParts(identity: string) {
  const [left, baseline, ...text] = identity.split('\u0002')
  return { text: text.join('\u0002'), left: Number(left), baseline: Number(baseline) }
}
