import { MAX_NAME_LENGTH, type CheckedName } from '../core/exportName'

/** The name field of the export: being typed (what will become of it is said at once, T26.11), or left and cleaned up. */
export type NameCheck = { kind: 'typing'; checked: CheckedName } | { kind: 'settled'; checked: CheckedName }

const listed = (characters: string[]) => {
  const quoted = characters.map(character => `„${character}“`)
  return quoted.length > 1 ? `${quoted.slice(0, -1).join(', ')} und ${quoted[quoted.length - 1]}` : quoted[0]
}

/** What becomes or became of the typed name, in whole sentences; empty when nothing worth saying changes. */
export function nameNotice({ kind, checked }: NameCheck): string {
  const { replaced, controls, tidied, shortened, suggested } = checked
  const typing = kind === 'typing'
  if (suggested) {
    // While typing, an empty field is a step on the way; the fallback is said once the field is left.
    if (typing) return ''
    return suggested === 'empty' ? 'Das Feld war leer, deshalb steht wieder der Vorschlag darin.'
      : 'Vom Namen blieb nichts Brauchbares übrig, deshalb steht wieder der Vorschlag darin.'
  }
  const one = replaced.length === 1
  const sentences = [
    replaced.length ? `${listed(replaced)} ${one ? 'ist' : 'sind'} in Dateinamen nicht erlaubt${typing ? '' : ` und ${one ? 'wurde' : 'wurden'} ersetzt`}.` : '',
    controls ? `Zeilenumbrüche und Tabulatoren ${typing ? 'sind in Dateinamen nicht erlaubt' : 'wurden ersetzt'}.` : '',
    tidied && !replaced.length && !controls ? `Doppelte Striche und Striche neben Leerzeichen ${typing ? 'fallen weg' : 'wurden entfernt'}.` : '',
    shortened ? `Der Name ${typing ? 'ist' : 'war'} zu lang und ${typing ? 'wird' : 'wurde'} auf ${MAX_NAME_LENGTH} Zeichen gekürzt.` : '',
  ].filter(Boolean)
  if (typing && sentences.length) sentences.push(`Die Datei heißt „${checked.name}“.`)
  return sentences.join(' ')
}
