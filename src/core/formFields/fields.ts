// Form fields on the foil (T39.4): made by hand with the tool „Formularfeld“ or accepted from a suggestion. Each change is one
// command (ADR-002); typing into one field merges into one step per visit. Framework-free (ADR-004).
import { addOverlays, type Command } from '../commands'
import { createId, isField, type EditorState, type FieldKind, type FieldOverlay } from '../model'
import { msg, say, type Msg } from '../../i18n'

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
