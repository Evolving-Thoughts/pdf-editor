/**
 * Text under the areas as pdf.js reads it (T26.4): the canaries before removal, and
 * the pdf.js part of the verification after it (Teil A step 6, first point: no text
 * element, visible or not, with a character box in an area). Framework-free.
 */
import { fragmentRange, type SearchFragment } from '../search'
import { deriveCanaries } from './canary'

/** An area in page display points, origin bottom left (as `Redaction`). */
export interface TextArea { x: number; y: number; width: number; height: number }
export interface AreaPage { fragments: readonly SearchFragment[]; height: number; areas: readonly TextArea[] }

/** Touching an edge, or a hair of estimation noise, is not a character in the area. In points. */
export const TEXT_TOLERANCE = 0.25

interface Char { char: string; under: boolean; space: boolean }

function charsOf(page: AreaPage, tolerance: number): Char[] {
  const boxes = page.areas.map(a => ({ left: a.x, right: a.x + a.width, top: page.height - a.y - a.height, bottom: page.height - a.y }))
  const out: Char[] = []
  for (const fragment of page.fragments) {
    for (let i = 0; i < fragment.text.length;) {
      const char = String.fromCodePoint(fragment.text.codePointAt(i)!)
      const quad = fragmentRange(fragment, i, i + char.length), xs = quad.map(p => p.x), ys = quad.map(p => p.y)
      const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys)
      const finite = [left, right, top, bottom].every(Number.isFinite)
      // A box that cannot be measured counts as under an area (fail closed).
      const under = !finite || boxes.some(b => Math.min(b.right, right) - Math.max(b.left, left) > tolerance && Math.min(b.bottom, bottom) - Math.max(b.top, top) > tolerance)
      out.push({ char, under, space: char === '\0' || /\s/u.test(char) })
      i += char.length
    }
    if (fragment.breakAfter) out.push({ char: ' ', under: false, space: true })
  }
  return out
}

/** Characters (not whitespace) pdf.js still finds in an area: empty means the check passed. */
export function textInAreas(page: AreaPage, tolerance = TEXT_TOLERANCE): string[] {
  return charsOf(page, tolerance).filter(c => c.under && !c.space).map(c => c.char)
}

const squeeze = (text: string) => text.replace(/\s+/g, '')

/**
 * Canaries: words and runs read under the areas before anything was removed.
 * Text that also stands outside the areas anywhere in the file is left out
 * (ADR-005, Grenzen): it stays visible there, so finding it would say nothing.
 * Compared without whitespace, because shown strings may be split anywhere.
 */
export function canaryTexts(pages: readonly AreaPage[]): string[] {
  const runs: string[] = [], outside: string[] = []
  for (const page of pages) {
    let run = '', rest = ''
    for (const c of charsOf(page, 0)) {
      if (c.under) { run += c.space ? ' ' : c.char; continue }
      if (run.trim()) runs.push(run)
      run = ''
      rest += c.space ? ' ' : c.char
    }
    if (run.trim()) runs.push(run)
    outside.push(rest)
  }
  const free = squeeze(outside.join(' ')).toLocaleLowerCase('de')
  const candidates = [...new Set(runs.flatMap(run => [run.trim(), ...run.split(/\s+/)]).map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean))]
  return candidates.filter(text => {
    const variants = deriveCanaries([text])
    return variants.length > 0 && variants.every(v => !free.includes(squeeze(v).toLocaleLowerCase('de')))
  })
}
