/** Names up to this length are never split. */
const SHORT = 16
/** How far from the end the kept part may start, at a word break. */
const WINDOW = 13
const FALLBACK = 7
const BREAK = /[\s_\-–.(]/

/**
 * A file name in two parts for shortening in the middle (T23.6): the head may end in „…“, the tail – the last word and
 * the extension – always stays readable. `head + tail` is the whole name.
 */
export function fileNameParts(name: string): { head: string; tail: string } {
  if (name.length <= SHORT) return { head: '', tail: name }
  const extension = /\.[A-Za-z0-9]{1,5}$/.exec(name)?.[0] ?? ''
  const stem = name.slice(0, name.length - extension.length)
  let start = stem.length - FALLBACK
  for (let index = Math.max(1, stem.length - WINDOW); index < stem.length - 1; index++)
    if (BREAK.test(stem[index])) { start = index + 1; break }
  start = Math.max(0, start)
  return { head: stem.slice(0, start), tail: stem.slice(start) + extension }
}
