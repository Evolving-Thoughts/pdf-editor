import { PDFCheckBox, PDFDict, PDFDocument, PDFString, PDFHexString, layoutMultilineText, layoutSinglelineText, layoutCombedText, TextAlignment, type PDFFont, PDFDropdown, PDFName, PDFTextField, StandardFonts, type PDFField } from 'pdf-lib'
import { buttonNeedsDrawing, buttonStates, isButtonField, selectedState, writeButton } from './formButtons'
import { drawField, fieldLabel, isDrawnField, notShown } from './fieldDrawing'
import { choiceOptions, chosenValues, isChoiceField, writeChoice } from './formChoices'
import { enteredFieldValue, formKey, validateFieldValue, type FormValues, type NativeFieldValue, type NativeWidget } from '../forms'
import { writableText } from '../plainText'
import { pageSize, type DocumentPage, type PageSource } from '../pages'
import { pageOrigin } from './preserveStructure'
import { MessageError, msg, say } from '../../i18n'
let metricFont: PDFFont | undefined
let metricPromise: Promise<PDFFont> | undefined
async function ensureMetrics() {
  metricPromise ??= PDFDocument.create().then(doc => doc.embedFont(StandardFonts.Helvetica))
  metricFont = await metricPromise
}
/** Same standard-font layout as the writer for PDF fields with automatic font size. */
export function nativeDisplayFontSize(field: NativeWidget, value: NativeFieldValue) {
  if (!field.autoFont || !metricFont || field.kind !== 'text') return field.fontSize
  const unit = field.unit ?? 1, inset = (field.borderWidth ?? 0) + (field.combed ? 0 : 1)
  const bounds = { x: inset, y: inset, width: field.inputWidth / unit - 2 * inset, height: field.inputHeight / unit - 2 * inset }
  const options = { font: metricFont, fontSize: 0, bounds, alignment: TextAlignment.Left }
  try {
    // A letter the font has not is measured as an „n“: the size stays while it is typed.
    const known = new Set(metricFont.getCharacterSet())
    const text = writableText(String(value)).replace(/[^\n\r]/gu, char => known.has(char.codePointAt(0)!) ? char : 'n')
    const size = field.multiline ? layoutMultilineText(text, options).fontSize : field.combed ? layoutCombedText(text, { ...options, cellCount: field.maxLength ?? 1 }).fontSize : layoutSinglelineText(text, options).fontSize
    return size * unit
  } catch { return field.fontSize } // Unsupported glyphs remain editable/savable; export explains the limitation.
}
const textOf = (value: unknown) => value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : undefined
function fieldInfo(field: PDFField) {
  const base = { readOnly: field.isReadOnly(), name: field.getName() }
  if (field instanceof PDFTextField) return { ...base, kind: 'text' as const, value: field.getText() ?? '', multiline: field.isMultiline(), password: field.isPassword(), maxLength: field.getMaxLength() }
  if (isButtonField(field)) {
    const buttons = buttonStates(field), selected = selectedState(field, buttons)
    // One value: a plain yes or no, however many places show it.
    if (field instanceof PDFCheckBox && buttons.states.length < 2) return { ...base, kind: 'checkbox' as const, value: !!selected }
    return { ...base, kind: field instanceof PDFCheckBox ? 'checkbox' as const : 'radio' as const, value: selected?.value ?? '',
      options: buttons.states.map(({ value, label }) => ({ value, label })), ofWidget: buttons.ofWidget.map(state => state.value) }
  }
  if (isChoiceField(field)) {
    const options = choiceOptions(field)
    return { ...base, kind: 'choice' as const, value: chosenValues(field, options), options: options.map(({ value, label }) => ({ value, label })), multiple: field.isMultiselect(), editable: field instanceof PDFDropdown && field.isEditable() }
  }
  return null
}
/** Text the person typed, as it is written; the values of a list and of boxes are the file's own and stay as they are. */
function asWritten(info: NonNullable<ReturnType<typeof fieldInfo>>, value: NativeFieldValue): NativeFieldValue {
  const free = (text: string) => info.kind === 'text' || (info.kind === 'choice' && info.editable && !info.options.some(option => option.value === text)) ? writableText(text) : text
  return typeof value === 'boolean' ? value : Array.isArray(value) ? value.map(free) : free(value)
}
export function applyFormValues(doc: PDFDocument, sourceId: string, values: FormValues): boolean {
  let changed = false
  for (const field of doc.getForm().getFields()) {
    const key = formKey(sourceId, field.getName())
    if (!Object.hasOwn(values, key)) continue
    const info = fieldInfo(field)
    if (!info) throw new MessageError(msg('export.fieldUnsupported', field.getName()))
    const entered = enteredFieldValue(info, values[key])
    if (entered === undefined) continue
    const value = asWritten(info, entered)
    validateFieldValue(info, value)
    if (field instanceof PDFTextField) field.setText(value as string)
    else if (isButtonField(field)) writeButton(field, typeof value === 'boolean' ? value ? buttonStates(field).states[0].value : '' : value as string)
    else if (isChoiceField(field)) writeChoice(field, value as string | string[])
    changed = true
  }
  return changed
}
/** Widget flags that keep a field off the page: Hidden (2) and NoView (32). Such a field leaves no trace when forms are reduced. */
export const INVISIBLE = 2 | 32
/** Draws the fields whose entry changed; `missing`: every field one can see and that lacks a drawing instead. Fields nobody touched keep their
 *  drawing or their lack of one: a value the export cannot draw there is not its business. */
export async function updateFormAppearances(doc: PDFDocument, which: 'changed' | 'missing' = 'changed') {
  const form = doc.getForm(), embedded = new Map<string, PDFFont>()
  for (const field of form.getFields()) {
    if (which === 'changed' ? !form.fieldIsDirty(field.ref) : field.acroField.getWidgets().every(widget => widget.getFlags() & INVISIBLE)) continue
    if (isButtonField(field) ? !buttonNeedsDrawing(field) : !field.needsAppearancesUpdate()) continue
    if (isDrawnField(field)) await drawField(doc, field, embedded)
    else try { field.defaultUpdateAppearances(form.getDefaultFont()) } catch { throw notShown(field) }
  }
  // Pages may be copied to another document before this one is saved: the fonts must be in it by then.
  for (const font of embedded.values()) await font.embed()
}
function point(page: DocumentPage, x: number, y: number) {
  x = (x - page.box.x) * page.unit; y = (y - page.box.y) * page.unit
  const w = page.box.width * page.unit, h = page.box.height * page.unit
  switch (page.rotation) { case 90: return { x: y, y: w - x }; case 180: return { x: w - x, y: h - y }; case 270: return { x: h - y, y: x }; default: return { x, y } }
}
/**
 * Whether the page has form widgets in its file (and in the file a corrected page stems from), of any kind: push buttons and
 * signature fields too, which the editor does not show, and widgets no field names. Read from the file itself, not from an
 * inspection that may still be running; a file that cannot be read counts as having them (Gemini review 7).
 */
export async function pageHasWidgets(original: Uint8Array, sources: readonly PageSource[], page: DocumentPage): Promise<boolean> {
  // Always the page's annotations: a widget outside the field tree leaves `hasForms` false (Codex review 4).
  for (const sourceId of new Set([page.sourceId, pageOrigin(page)])) {
    const bytes = sourceId === 'original' ? original : sources.find(source => source.id === sourceId)?.bytes
    if (!bytes) return true
    try {
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
      const annots = doc.getPage(page.sourceIndex).node.Annots()
      if (annots?.asArray().some(item => doc.context.lookupMaybe(item, PDFDict)?.lookupMaybe(PDFName.of('Subtype'), PDFName) === PDFName.of('Widget'))) return true
    } catch {
      return true
    }
  }
  return false
}

/** Missing metadata from older drafts is unknown, not proof that a source has no fields. */
export const carriesXfa = (doc: PDFDocument) => !!doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)?.has(PDFName.of('XFA'))

export const needsNativeFormInspection = (page: DocumentPage) => page.hasForms !== false || page.hasXfa === true
/** Source keys never depend on document order or collision-renamed export field names. A corrected page keys its
 * fields by its origin (`pageOrigin`): a text correction must not drop what was entered. */
export async function inspectNativeForms(original: Uint8Array, sources: PageSource[], pages: DocumentPage[]): Promise<{ widgets: NativeWidget[]; unsupported: string[] }> {
  const sourceIds = new Set(pages.filter(needsNativeFormInspection).map(page => page.sourceId))
  if (!sourceIds.size) return { widgets: [], unsupported: [] }
  await ensureMetrics()
  const widgets: NativeWidget[] = [], unsupported: string[] = []
  for (const sourceId of sourceIds) {
    const bytes = sourceId === 'original' ? original : sources.find(s => s.id === sourceId)?.bytes
    if (!bytes) throw new MessageError(msg('export.formSource'))
    const doc = await PDFDocument.load(bytes)
    if (carriesXfa(doc)) { unsupported.push(say(msg('export.xfaForm'))); continue }
    for (const field of doc.getForm().getFields()) {
      let info: ReturnType<typeof fieldInfo>
      try { info = fieldInfo(field) } catch { info = null }
      if (!info) { unsupported.push(field.getName()); continue }
      const appearances = field.acroField.getDefaultAppearance() ?? ''
      const match = [...appearances.matchAll(/([\d.]+)\s+Tf/g)].at(-1)
      const declaredSize = match ? Number(match[1]) : 0
      const label = fieldLabel(field)
      const { ofWidget, ...shown } = { ofWidget: undefined, ...info }
      for (const [wi, widget] of field.acroField.getWidgets().entries()) {
        if (widget.getFlags() & (1 | 2 | 32)) continue
        for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
          const plan = pages[pageIndex]
          if (plan.sourceId !== sourceId) continue
          const sourcePage = doc.getPage(plan.sourceIndex), annots = sourcePage.node.Annots()
          let present = false
          for (let i = 0; i < (annots?.size() ?? 0); i++) if (annots!.lookup(i) === widget.dict) present = true
          if (!present) continue
          const r = widget.getRectangle()
          if (r.x + r.width <= plan.box.x || r.y + r.height <= plan.box.y || r.x >= plan.box.x + plan.box.width || r.y >= plan.box.y + plan.box.height) continue
          const corners = [[r.x, r.y], [r.x + r.width, r.y], [r.x, r.y + r.height], [r.x + r.width, r.y + r.height]].map(([x, y]) => point(plan, x, y))
          const minX = Math.min(...corners.map(p => p.x)), maxX = Math.max(...corners.map(p => p.x)), minY = Math.min(...corners.map(p => p.y)), maxY = Math.max(...corners.map(p => p.y))
          const own = widget.getAppearanceCharacteristics()?.getRotation() ?? 0
          if (![0, 90, 180, 270].includes(own)) { unsupported.push(field.getName()); continue }
          const alignment = field instanceof PDFTextField ? ['left', 'center', 'right'][field.getAlignment()] as 'left' | 'center' | 'right' : 'left'
          widgets.push({ ...shown, value: structuredClone(info.value) as NativeFieldValue,
            id: `${formKey(pageOrigin(plan), info.name)}:${wi}:${plan.id}`, key: formKey(pageOrigin(plan), info.name), label: textOf(widget.dict.lookup(PDFName.of('TU'))) ?? label, pageIndex,
            x: minX, y: pageSize(plan).height - maxY, width: maxX - minX, height: maxY - minY,
            inputWidth: (own % 180 ? r.height : r.width) * plan.unit, inputHeight: (own % 180 ? r.width : r.height) * plan.unit,
            // /Rotate turns the page clockwise, /MK /R the widget counterclockwise on it (PDF 32000 12.5.6.19).
            rotation: (plan.rotation - own + 360) % 360,
            ...(ofWidget ? { option: ofWidget[wi] } : {}),
            autoFont: declaredSize === 0, unit: plan.unit, borderWidth: widget.getBorderStyle()?.getWidth() ?? 0, combed: field instanceof PDFTextField && field.isCombed(),
            fontSize: (declaredSize || Math.min(14, r.height * .65)) * plan.unit, alignment,
          })
        }
      }
    }
  }
  return { widgets, unsupported: [...new Set(unsupported)] }
}
