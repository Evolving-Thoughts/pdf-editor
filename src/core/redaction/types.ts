/** Result types of the redaction verifier (T26.1). */
import type { Box } from './geometry'

/** A redaction area in page display coordinates, as `Redaction` (points × UserUnit, origin bottom left, after /Rotate). */
export interface VerifyArea { pageIndex: number; x: number; y: number; width: number; height: number; fill: 'black' | 'white' }
/** Text read under the areas before anything was removed (Unicode) and the raw codes of the shown strings. */
export interface VerifyCanaries {
  texts: readonly string[]
  codes?: readonly Uint8Array[]
  /** A word that is also a key of the file (/Name) or a real form field's name (/T) is no finding there, only there (a name in
   *  a value position, /V /Positiv, is searched):
   *  that occurrence is structure, every other one is searched (Codex review 15). */
  structural?: boolean
}
/** What a font keeps of a character the file does not show (T26.2b), or why it could not be checked. */
export type FontProblem = 'outline' | 'subr' | 'glyph-name' | 'cmap' | 'encoding' | 'table' | 'to-unicode' | 'charset' | 'cidset' | 'differences' | 'width' | 'cid' | 'string' | 'unreadable' | 'unsupported'

export type VerifyFinding =
  | { kind: 'glyph'; pageIndex: number; where: string; font: string; code: number }
  | { kind: 'image'; pageIndex: number; where: string; reason: 'pixels' | 'mask' | 'undecodable'; pixels?: number; detail?: string }
  | { kind: 'path'; pageIndex: number; where: string }
  /** A TJ number over an area that places nothing after it: it would keep the width of removed text. */
  | { kind: 'width-residue'; pageIndex: number; where: string }
  | { kind: 'shading'; pageIndex: number; where: string }
  | { kind: 'pattern'; pageIndex: number; where: string }
  | { kind: 'inline-image'; pageIndex: number; where: string }
  | { kind: 'annotation'; pageIndex: number; subtype: string }
  | { kind: 'thumbnail'; pageIndex: number }
  /** `canary` is the index into `deriveCanaries(texts)` followed by the codes; the text itself is not repeated. */
  | { kind: 'canary'; object: string; canary: number }
  | { kind: 'font'; font: string; problem: FontProblem; glyph?: string | number; count?: number; detail?: string }
  | { kind: 'unreadable'; where: string; message: string }

/** A place on a page in page display coordinates, as `VerifyArea`. */
export interface ResiduePlace { pageIndex: number; x: number; y: number; width: number; height: number }
/** A form field or comment the finished file keeps that still holds a redacted word (Claude review 3): `places` are its widgets
 *  or its annotation; `name` a field's full name, `subtype` a comment's kind (Text, FreeText …). */
export type Residue =
  | { kind: 'field'; name: string; places: ResiduePlace[] }
  | { kind: 'comment'; subtype: string; places: ResiduePlace[] }

export interface VerifyReport {
  /** True only without any finding: fail closed. */
  ok: boolean
  findings: VerifyFinding[]
  /** Set only when every finding is a redacted word in a field or comment it names: where they are, so the user can act. */
  residues?: Residue[]
  /** How many drawing instructions the paint counter looked at (all pages), so a test can tell it saw something. */
  inspected: { glyphs: number; images: number; paths: number }
}
export interface ScopedArea { box: Box; fill: VerifyArea['fill'] }
