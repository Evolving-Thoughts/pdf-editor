// Core module: form fields the person set or accepted (T39.4) become real AcroForm fields in the export, with an appearance,
// so every program shows and fills them. Framework-free (ADR-004).
import { degrees, StandardFonts, type PDFDocument, type PDFFont, type PDFPage } from 'pdf-lib'
import type { FieldOverlay } from '../model'
import { fieldFontSize } from '../formFields/fields'
import { MessageError, msg } from '../../i18n'

/** PDF field names separate their parts with dots; a caption may hold one („Geb.-Datum“). */
const plainName = (name: string) => name.replace(/\./g, '_').trim() || 'Feld'

/** A name no other field of the document carries yet: „Name“, „Name 2“, „Name 3“ … */
export function uniqueFieldName(name: string, taken: ReadonlySet<string>): string {
  const base = plainName(name)
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`
}

/** The value as typed, if the field font can write it. A field value is data other programs read: it is never changed, the
 *  export stops instead, as for the document's own fields (`export.fieldFont`). */
function writable(font: PDFFont, text: string) {
  const supported = new Set(font.getCharacterSet())
  if ([...text].some(character => character !== '\n' && !supported.has(character.codePointAt(0)!))) throw new MessageError(msg('export.fieldFont'))
  return text
}

export interface PageSpace { unit: number; rotation: number; toPdf(x: number, y: number): { x: number; y: number } }

/** Writes one field onto its page with its own appearance; returns the name it got. Upright as the page is seen: the widget turns
 *  with the page. The document's own fields are not touched (the export saves without redrawing them, Gemini review 4). */
export function writeAddedField(doc: PDFDocument, page: PDFPage, space: PageSpace, field: FieldOverlay, font: PDFFont, taken: Set<string>): string {
  const form = doc.getForm(), name = uniqueFieldName(field.name, taken)
  taken.add(name)
  const origin = space.toPdf(field.x, field.y)
  const place = { ...origin, width: field.width / space.unit, height: field.height / space.unit, rotate: degrees(space.rotation), borderWidth: 0, font }
  if (field.field === 'checkbox') {
    const box = form.createCheckBox(name)
    box.addToPage(page, place)
    if (field.value === true) box.check()
    box.updateAppearances()
  } else {
    const text = form.createTextField(name)
    const value = typeof field.value === 'string' ? writable(font, field.value) : ''
    if (value.includes('\n')) text.enableMultiline()
    text.addToPage(page, place)
    text.setFontSize(fieldFontSize(field) / space.unit)
    text.setText(value)
    text.updateAppearances(font)
  }
  return name
}

/** The names already used in the document, so new fields never join or replace an existing one. */
export const takenFieldNames = (doc: PDFDocument) => new Set(doc.getForm().getFields().map(field => field.getName()))

export const fieldFont = (doc: PDFDocument) => doc.embedFont(StandardFonts.Helvetica)
