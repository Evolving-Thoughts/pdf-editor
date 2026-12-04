import type { FitStatus } from '../core/sourceText/inlineLayout'

/** „Der Text ist eine Zeile zu lang für den Platz darunter.“ */
export function overflowTitle(status: FitStatus) {
  if (status.kind !== 'overflow') return status.kind === 'limit' ? status.reason : 'Der Text passt so nicht.'
  const over = Math.max(1, status.after - status.before - status.room)
  return `Der Text ist ${over === 1 ? 'eine Zeile' : `${over} Zeilen`} zu lang für den Platz darunter.`
}

/** Fit message for the inline editor (live layout; the PDF check decides). */
/** `searched`: the missing characters were also looked for in the same typeface elsewhere in the document.
 * `waysShown`: the ways out beside the paragraph say why it does not fit; here only the lines are named. */
export function fitMessage(status: FitStatus | undefined, searched = false, waysShown = false) {
  if (!status) return { tone: 'bad', text: 'Ein Wort ist breiter als der Absatz. Es wird nicht verkleinert, gestaucht oder neu getrennt.' }
  const lines = status.before === status.after ? `${status.after} ${status.after === 1 ? 'Zeile' : 'Zeilen'}` : `${status.before} → ${status.after} Zeilen`
  if (waysShown && (status.kind === 'overflow' || status.kind === 'limit')) return { tone: 'bad', text: `Passt nicht · ${lines}` }
  switch (status.kind) {
    case 'same': return { tone: 'neutral', text: `Unverändert · ${lines}. Direkt im Absatz tippen.` }
    case 'ok': return { tone: 'good', text: `Passt · ${lines}${status.after < status.before ? ' · darunter bleibt freier Platz' : ''}` }
    case 'overflow': return { tone: 'bad', text: `Passt nicht · ${lines}: ${overflowTitle(status)}` }
    case 'limit': return { tone: 'bad', text: `Passt nicht · ${status.reason}` }
    case 'pinned': return { tone: 'bad', text: 'Passt nicht · Text unter einem Link, einer Hinterlegung oder Unterstreichung würde sich verschieben.' }
    case 'missing': return { tone: 'bad', text: `${searched ? 'Zeichen fehlt in dieser Schrift, auch anderswo im Dokument' : 'Zeichen fehlt in der Originalschrift'}: ${status.chars!.map(c => `„${c}“`).join(', ')} (rot markiert).` }
    case 'invalid': return { tone: 'bad', text: status.chars?.length ? `Nicht unterstütztes Zeichen: ${status.chars.map(c => `„${c}“`).join(', ')} (rot markiert).` : 'Ein Absatz darf nicht leer sein.' }
    default: return { tone: 'bad', text: 'Passt nicht.' }
  }
}
