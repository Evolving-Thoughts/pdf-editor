/** Result types of the redaction verifier (T26.1). */
import type { Box } from './geometry'

/** A redaction area in page display coordinates, as `Redaction` (points × UserUnit, origin bottom left, after /Rotate). */
export interface VerifyArea { pageIndex: number; x: number; y: number; width: number; height: number; fill: 'black' | 'white' }
/** Text read under the areas before anything was removed (Unicode) and the raw codes of the shown strings. */
export interface VerifyCanaries { texts: readonly string[]; codes?: readonly Uint8Array[] }
/** Font formats whose outline check follows in T26.2b; until then they are a finding, never a silent pass. */
export type UncheckedFontFormat = 'TrueType' | 'Type1' | 'CFF' | 'CIDFontType0C' | 'OpenType' | 'CharSet'
export type FontProblem = 'outline' | 'to-unicode' | 'charset' | 'cidset' | 'differences' | 'unreadable' | 'unsupported'

export type VerifyFinding =
  | { kind: 'glyph'; pageIndex: number; where: string; font: string; code: number }
  | { kind: 'image'; pageIndex: number; where: string; reason: 'pixels' | 'mask' | 'undecodable'; pixels?: number; detail?: string }
  | { kind: 'path'; pageIndex: number; where: string }
  | { kind: 'shading'; pageIndex: number; where: string }
  | { kind: 'pattern'; pageIndex: number; where: string }
  | { kind: 'inline-image'; pageIndex: number; where: string }
  | { kind: 'annotation'; pageIndex: number; subtype: string }
  | { kind: 'thumbnail'; pageIndex: number }
  /** `canary` is the index into `deriveCanaries(texts)` followed by the codes; the text itself is not repeated. */
  | { kind: 'canary'; object: string; canary: number }
  | { kind: 'font'; font: string; problem: FontProblem; glyph?: string | number; count?: number; detail?: string }
  | { kind: 'font-unchecked'; font: string; format: UncheckedFontFormat; ticket: 'T26.2b' }
  | { kind: 'unreadable'; where: string; message: string }

export interface VerifyReport {
  /** True only without any finding: fail closed. */
  ok: boolean
  findings: VerifyFinding[]
  /** How many drawing instructions the paint counter looked at (all pages), so a test can tell it saw something. */
  inspected: { glyphs: number; images: number; paths: number }
}
export interface ScopedArea { box: Box; fill: VerifyArea['fill'] }
