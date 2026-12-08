/** Page plan of the precise redaction (docs/t26-precise-redaction-and-fixes.md, Teil A). */

export const FALLBACK_REASONS = [
  'unknown-operator', 'content-too-large', 'type3-geometry',
  'inline-image', 'image-filter', 'pattern-or-shading', 'filled-path-crossing',
  'shared-object', 'annotation-appearance', 'verification-failed',
] as const
/** Why a page becomes an image instead of being redacted precisely. */
export type FallbackReason = typeof FALLBACK_REASONS[number]

export interface RemovedCounts { glyphs: number; images: number; paths: number; annotations: number }
export type PagePlan =
  | { kind: 'precise'; pageId: string; removed: RemovedCounts }
  | { kind: 'raster'; pageId: string; reason: FallbackReason }

/** Thrown while reading a page: the page falls back to the image with this reason. */
export class Fallback extends Error {
  readonly reason: FallbackReason
  constructor(reason: FallbackReason, detail: string) {
    super(detail)
    this.reason = reason
  }
}
export function fallback(reason: FallbackReason, detail: string): never { throw new Fallback(reason, detail) }

/**
 * One everyday sentence per reason, as the confirmation says it after „Seite 4 wird
 * zum Bild:“ (`one`) or „Seiten 2 und 4 werden zum Bild:“ (`many`).
 */
export const FALLBACK_SENTENCES: Record<FallbackReason, { one: string; many: string }> = {
  'unknown-operator': { one: 'Sie enthält Inhalte oder eine Schrift, die die App nicht sicher lesen kann.', many: 'Sie enthalten Inhalte oder Schriften, die die App nicht sicher lesen kann.' },
  'content-too-large': { one: 'Ihr Inhalt ist zu umfangreich, um ihn Zeichen für Zeichen zu prüfen.', many: 'Ihr Inhalt ist zu umfangreich, um ihn Zeichen für Zeichen zu prüfen.' },
  'type3-geometry': { one: 'Sie enthält eine Schrift, deren Zeichen die App nicht sicher vermessen kann.', many: 'Sie enthalten Schriften, deren Zeichen die App nicht sicher vermessen kann.' },
  'inline-image': { one: 'Sie enthält ein eingebettetes Bild, das die App nicht einzeln bearbeiten kann.', many: 'Sie enthalten eingebettete Bilder, die die App nicht einzeln bearbeiten kann.' },
  'image-filter': { one: 'Unter einem Bereich liegt ein Bild in einem Format, das die App nicht sicher bearbeiten kann.', many: 'Unter den Bereichen liegen Bilder in einem Format, das die App nicht sicher bearbeiten kann.' },
  'pattern-or-shading': { one: 'Unter einem Bereich liegt ein Muster oder Farbverlauf, den die App nicht zuschneiden kann.', many: 'Unter den Bereichen liegen Muster oder Farbverläufe, die die App nicht zuschneiden kann.' },
  'filled-path-crossing': { one: 'Unter einem Bereich liegt eine gefüllte Form, die die App nicht genau an der Kante abschneiden kann.', many: 'Unter den Bereichen liegen gefüllte Formen, die die App nicht genau an der Kante abschneiden kann.' },
  'shared-object': { one: 'Sie teilt Inhalte mit anderen Seiten, die die App nicht getrennt ändern kann.', many: 'Sie teilen Inhalte mit anderen Seiten, die die App nicht getrennt ändern kann.' },
  'annotation-appearance': { one: 'Ein Formularfeld oder eine Anmerkung reicht in einen Bereich und lässt sich nicht sicher abtrennen.', many: 'Formularfelder oder Anmerkungen reichen in die Bereiche und lassen sich nicht sicher abtrennen.' },
  'verification-failed': { one: 'Die Gegenprüfung hat nach dem Entfernen noch Reste gefunden.', many: 'Die Gegenprüfung hat nach dem Entfernen noch Reste gefunden.' },
}
