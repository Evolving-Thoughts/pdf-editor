// Core module: draws the values of form fields. The value in the file is never changed for the drawing; a character no font
// here has stops the export and is named with its field.
import {
  defaultDropdownAppearanceProvider, defaultOptionListAppearanceProvider, defaultTextFieldAppearanceProvider, PDFDict, PDFDropdown, PDFHexString, PDFName, PDFOptionList,
  PDFStream, PDFString, PDFTextField, StandardFonts, type PDFDocument, type PDFField, type PDFFont, type PDFOperator, type PDFWidgetAnnotation,
} from 'pdf-lib'
import { furtherFontUrls } from '../fonts'
import { drawableText } from '../plainText'
import { MessageError, msg } from '../../i18n'
import { shownChoice } from './formChoices'
import { embedTextFont, layoutFont } from './textFont'

const FURTHER = () => furtherFontUrls({ font: 'helvetica', bold: false, italic: false })

/** What the field draws: its text, or the texts of its entries. */
function drawnText(field: PDFTextField | PDFDropdown | PDFOptionList) {
  if (field instanceof PDFTextField) return drawableText(field.getText() ?? '')
  const view = shownChoice(field)
  return (field instanceof PDFOptionList ? view.getOptions() : view.getSelected()).join('\n')
}
type Provider = (widget: PDFWidgetAnnotation, font: PDFFont) => PDFOperator[]
function providerFor(field: PDFTextField | PDFDropdown | PDFOptionList): Provider {
  const operators = (drawn: unknown) => drawn as PDFOperator[]
  if (field instanceof PDFTextField) {
    const view = Object.create(field, { getText: { value: () => drawnText(field) } }) as PDFTextField
    return (widget, font) => operators(defaultTextFieldAppearanceProvider(view, widget, font))
  }
  if (field instanceof PDFDropdown) return (widget, font) => operators(defaultDropdownAppearanceProvider(shownChoice(field), widget, font))
  // A fresh view per widget: the list drawing walks through it line by line.
  return (widget, font) => operators(defaultOptionListAppearanceProvider(shownChoice(field), widget, font))
}

/** Tabs and other control characters are layout: pdf-lib turns them into spaces. */
// eslint-disable-next-line no-control-regex
const glyphsOf = (text: string) => text.replace(/[\u0000-\u001f\u0085\u2028\u2029]/g, '')
/** Named so that it can be found: characters without a shape by their number. */
const named = (character: string) => /[\p{C}\p{M}\p{Z}]/u.test(character) ? `U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}` : character

const textOf = (value: unknown) => value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : undefined
/** The name the form gives the field for people, else its technical one. */
export function fieldLabel(field: PDFField): string {
  const alternate = field.acroField.getInheritableAttribute(PDFName.of('TU'))
  return (alternate && textOf(field.doc.context.lookup(alternate))) ?? field.getName()
}
export const notShown = (field: PDFField) => new MessageError(msg('export.fieldNotShown', fieldLabel(field)))

/** Draws a text field, drop-down or list anew in Helvetica, with other fonts for letters it has not. `embedded`: the document's
 *  fonts so far; who copies pages out of an unsaved document embeds them first. */
export async function drawField(doc: PDFDocument, field: PDFTextField | PDFDropdown | PDFOptionList, embedded: Map<string, PDFFont>) {
  const text = glyphsOf(drawnText(field))
  const font = await embedTextFont(doc, { standard: StandardFonts.Helvetica }, FURTHER(), text, embedded)
  const missing = font.missing(text)
  if (missing.length) throw new MessageError(msg('export.fieldCharacters', fieldLabel(field), missing.map(named).join(' ')))
  const [main, ...others] = font.fonts, provider = providerFor(field)
  const keys = new Map(font.fonts.map((one, index) => [one, index ? `${one.name}-${index}` : one.name]))
  try {
    if (!others.length) field.updateAppearances(main, (_: unknown, widget: PDFWidgetAnnotation, own: PDFFont) => provider(widget, own))
    else field.updateAppearances(main, (_: unknown, widget: PDFWidgetAnnotation) => {
      const layout = layoutFont(font)
      return layout.write(provider(widget, layout.font), keys)
    })
  } catch { throw notShown(field) }
  for (const widget of others.length ? field.acroField.getWidgets() : []) {
    const drawing = widget.getAppearances()?.normal
    const fonts = drawing instanceof PDFStream ? drawing.dict.lookup(PDFName.of('Resources'), PDFDict).lookup(PDFName.of('Font'), PDFDict) : undefined
    for (const other of others) fonts?.set(PDFName.of(keys.get(other)!), other.ref)
  }
}

export const isDrawnField = (field: PDFField): field is PDFTextField | PDFDropdown | PDFOptionList =>
  field instanceof PDFTextField || field instanceof PDFDropdown || field instanceof PDFOptionList
