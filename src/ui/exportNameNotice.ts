import { MAX_NAME_LENGTH, type CheckedName } from '../core/exportName'
import { t } from '../i18n'

/** The name field of the export: being typed (what will become of it is said at once, T26.11), or left and cleaned up. */
export type NameCheck = { kind: 'typing'; checked: CheckedName } | { kind: 'settled'; checked: CheckedName }

/** What becomes or became of the typed name, in whole sentences; empty when nothing worth saying changes. */
export function nameNotice({ kind, checked }: NameCheck): string {
  const { replaced, controls, tidied, shortened, suggested } = checked
  const typing = kind === 'typing', words = t.exporting.name
  if (suggested) {
    // While typing, an empty field is a step on the way; the fallback is said once the field is left.
    if (typing) return ''
    return suggested === 'empty' ? words.empty : words.unusable
  }
  const sentences = [
    replaced.length ? words.replaced(replaced, typing) : '',
    controls ? words.controls(typing) : '',
    tidied && !replaced.length && !controls ? words.tidied(typing) : '',
    shortened ? words.shortened(typing, MAX_NAME_LENGTH) : '',
  ].filter(Boolean)
  if (typing && sentences.length) sentences.push(words.becomes(checked.name))
  return sentences.join(' ')
}
