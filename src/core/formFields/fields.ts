// Form fields on the foil (T39.4): made by hand with the tool „Formularfeld“ or accepted from a suggestion. Each change is one
// command (ADR-002); typing into one field merges into one step per visit. Framework-free (ADR-004).
import { addOverlays, type Command } from '../commands'
import { createId, isField, type EditorState, type FieldKind, type FieldOverlay } from '../model'
import { msg, say, type Msg } from '../../i18n'

/** Whether the open document is signed: asked after it opens; only `unsigned` lets fields be added (Review Codex 9). */
export type SignatureCheck = 'pending' | 'unsigned' | 'signed' | 'unknown'

/**
 * Why no form field may be added: a signed document (a new field invalidates the signature), one not yet or not reliably
 * checked, or an XFA form (its own form engine ignores AcroForm fields). The one answer for the tool „Formularfeld“ and for
 * the suggestions; null: fields may come.
 */
export function fieldsRefusal(document: { signature: SignatureCheck; xfa: boolean }): Msg | null {
  if (document.signature === 'signed') return msg('fields.refusal.signed')
  if (document.signature === 'pending') return msg('fields.refusal.checking')
  if (document.signature === 'unknown') return msg('fields.refusal.unknown')
  if (document.xfa) return msg('fields.refusal.xfa')
  return null
}

/** Smallest field, in points: a box one can still tick, a line one can still write on. */
export const MIN_FIELD = { checkbox: 6, text: { width: 20, height: 8 } }
/** Text size in a field: from its height, never larger than ordinary form text. */
export const fieldFontSize = (field: Pick<FieldOverlay, 'height'>) => Math.max(6, Math.min(12, field.height * 0.7))

/** The name a caption gives a field: „Name:“ → „Name“, „Geburtsdatum (TT.MM.JJJJ)“ stays whole, fill marks and colons go. */
export function fieldNameFrom(caption: string): string {
  const name = caption.replace(/[_…]+|\.{2,}/g, ' ').replace(/[:*]+\s*$/u, '').replace(/^[\s\-–•□☐]+|[\s\-–:]+$/gu, '').replace(/\s+/g, ' ').trim()
  return name.length > 40 ? name.slice(0, 40).trim() : name
}

export const defaultFieldName = (kind: FieldKind) => say(msg(kind === 'checkbox' ? 'fields.checkboxName' : 'fields.textName'))

export interface FieldShape { field: FieldKind; pageId: string; x: number; y: number; width: number; height: number; name?: string }

export function makeField(shape: FieldShape): FieldOverlay {
  const name = fieldNameFrom(shape.name ?? '') || defaultFieldName(shape.field)
  return { kind: 'field', id: createId(), field: shape.field, pageId: shape.pageId, x: shape.x, y: shape.y,
    width: shape.width, height: shape.height, name, value: shape.field === 'checkbox' ? false : '' }
}

/** New fields as one step: one drawn by hand, one suggestion, or all suggestions of a page. */
export function addFields(fields: readonly FieldOverlay[], label: Msg = msg(fields.length > 1 ? 'fields.undo.acceptAll' : 'fields.undo.add')): Command {
  return addOverlays(fields, label)
}

interface ValueCommand extends Command { typing: { id: string; session: string; before: string | boolean } }

/** What is typed or ticked. Typing in one visit of a field (`session`) is one undo step. */
export function setFieldValue(state: EditorState, id: string, value: string | boolean, session: string): Command {
  const field = state.overlays.find((overlay): overlay is FieldOverlay => overlay.id === id && isField(overlay))
  if (!field) throw new Error('form field not found')
  if ((field.field === 'checkbox') !== (typeof value === 'boolean')) throw new Error('wrong value for this field')
  const build = (before: string | boolean): ValueCommand => {
    const patch = (s: EditorState, next: string | boolean) => {
      s.overlays = s.overlays.map(overlay => overlay.id === id && isField(overlay) ? { ...overlay, value: next } : overlay)
    }
    return {
      label: msg(field.field === 'checkbox' ? 'fields.undo.tick' : 'fields.undo.type'),
      typing: { id, session, before },
      apply: s => patch(s, value), revert: s => patch(s, before),
      merge: previous => {
        const old = (previous as Partial<ValueCommand>).typing
        return field.field === 'text' && old?.id === id && old.session === session ? build(old.before) : null
      },
    }
  }
  return build(field.value)
}

/** A new name, from the field's own bar. */
export function renameField(state: EditorState, id: string, name: string): Command | null {
  const field = state.overlays.find((overlay): overlay is FieldOverlay => overlay.id === id && isField(overlay))
  const next = fieldNameFrom(name)
  if (!field || !next || next === field.name) return null
  const patch = (s: EditorState, value: string) => { s.overlays = s.overlays.map(o => o.id === id && isField(o) ? { ...o, name: value } : o) }
  const before = field.name
  return { label: msg('fields.undo.rename'), apply: s => patch(s, next), revert: s => patch(s, before) }
}

/** The fields of a page, for the suggestions to keep clear of. */
export const pageFields = (state: EditorState, pageId: string) =>
  state.overlays.filter((overlay): overlay is FieldOverlay => isField(overlay) && overlay.pageId === pageId)

/** The field a suggestion becomes (its rectangle in text points, y down, turned into page points, y up), with what was typed. */
export function fieldFromSuggestion(suggestion: { field: FieldKind; name: string; rect: { left: number; top: number; right: number; bottom: number } },
  pageId: string, pageHeight: number, value?: string | boolean): FieldOverlay {
  const { rect } = suggestion
  const field = makeField({ field: suggestion.field, pageId, x: rect.left, y: pageHeight - rect.bottom, width: rect.right - rect.left, height: rect.bottom - rect.top, name: suggestion.name })
  return value === undefined ? field : { ...field, value }
}

/** A field set by a click or by Enter, in points: a line for a name, a box to tick. */
export const FIELD_SIZE = { text: { width: 150, height: 18 }, checkbox: { width: 12, height: 12 } }

/**
 * A field drawn with the tool (page points, y up): the box between the first and the last point, a checkbox square. A click
 * (no way to speak of) sets the starting size with the press at its left middle; `centered` (Enter) around the point.
 */
export function drawnField(field: FieldKind, pageId: string, points: readonly { x: number; y: number }[], page: { width: number; height: number }, centered = false): FieldOverlay {
  const a = points[0], b = points[points.length - 1]
  let x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), width = Math.abs(b.x - a.x), height = Math.abs(b.y - a.y)
  if (width < 4 && height < 4) {
    ({ width, height } = FIELD_SIZE[field])
    x = centered ? a.x - width / 2 : a.x
    y = a.y - height / 2
  } else if (field === 'checkbox') width = height = Math.max(width, height)
  width = Math.min(page.width, Math.max(width, field === 'checkbox' ? MIN_FIELD.checkbox : MIN_FIELD.text.width))
  height = Math.min(page.height, Math.max(height, field === 'checkbox' ? MIN_FIELD.checkbox : MIN_FIELD.text.height))
  x = Math.max(0, Math.min(page.width - width, x))
  y = Math.max(0, Math.min(page.height - height, y))
  return makeField({ field, pageId, x, y, width, height })
}

/** The suggestions no field covers yet (more than half of the smaller one): a field drawn by hand over one replaces it. */
export function uncovered<S extends { rect: { left: number; top: number; right: number; bottom: number } }>(suggestions: readonly S[], overlays: EditorState['overlays'], pageId: string, pageHeight: number): S[] {
  const fields = overlays.filter((overlay): overlay is FieldOverlay => isField(overlay) && overlay.pageId === pageId)
    .map(field => ({ left: field.x, top: pageHeight - field.y - field.height, right: field.x + field.width, bottom: pageHeight - field.y }))
  const area = (r: { left: number; top: number; right: number; bottom: number }) => (r.right - r.left) * (r.bottom - r.top)
  return suggestions.filter(({ rect }) => !fields.some(field => {
    const x = Math.min(rect.right, field.right) - Math.max(rect.left, field.left), y = Math.min(rect.bottom, field.bottom) - Math.max(rect.top, field.top)
    return x > 0 && y > 0 && x * y > 0.5 * Math.min(area(rect), area(field))
  }))
}
