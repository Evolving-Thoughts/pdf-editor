// Texts the core names by key for this area (ADR-004, T30.2): „Text ändern“, its PDF check and its locks.
import type { EditAreaKind, EditName } from '../../../core/sourceText/paragraphLocks'
import type { RefusalReason } from '../../../core/sourceText/revision'

/** A text inside a text: a key of this area with its values (a `Msg`), or a sentence as it came (a font library's). */
export type Said = string | { readonly key: string; readonly args: readonly unknown[] }
const word = (inner: Said): string => {
  if (typeof inner === 'string') return inner
  const entry = (sourceTextCore as Record<string, unknown>)[inner.key]
  return typeof entry === 'function' ? entry(...inner.args) : typeof entry === 'string' ? entry : inner.key
}

/** Name, with article, plural: as they read in „weil … darauf liegt/liegen“. */
const NAMES: Record<EditAreaKind, [string, string, string]> = {
  comment: ['Kommentar', 'ein Kommentar', 'Kommentare'],
  field: ['Formularfeld', 'ein Formularfeld', 'Formularfelder'],
  textbox: ['Textfeld', 'ein Textfeld', 'Textfelder'],
  symbol: ['Symbol', 'ein Symbol', 'Symbole'],
  label: ['Seitenbeschriftung', 'eine Seitenbeschriftung', 'Seitenbeschriftungen'],
  ink: ['Zeichnung', 'eine Zeichnung', 'Zeichnungen'],
  signature: ['Unterschrift', 'eine Unterschrift', 'Unterschriften'],
  shape: ['Form', 'eine Form', 'Formen'],
  marker: ['Markierung', 'eine Markierung', 'Markierungen'],
  image: ['Bild', 'ein Bild', 'Bilder'],
  stamp: ['Stempel', 'ein Stempel', 'Stempel'],
  redaction: ['Schwärzung', 'eine Schwärzung', 'Schwärzungen'],
}
/** Kinds whose own text names them in a sentence, with the definite article. */
const NAMED_BY_TEXT: Partial<Record<EditAreaKind, string>> = { field: 'das Formularfeld', textbox: 'das Textfeld', label: 'die Seitenbeschriftung', image: 'das Bild', stamp: 'der Stempel' }
/** As the object of „an …“: only the masculine article changes. */
const accusative = (edit: EditName) => inSentence(edit).replace(/^der /, 'den ').replace(/^ein /, 'einen ')
const listed = (parts: string[]) => parts.length > 1 ? `${parts.slice(0, -1).join(', ')} und ${parts[parts.length - 1]}` : parts[0]
/** Alone: „Kommentar #2“, „Unterschrift“. */
const short = (edit: EditName) => edit.kind === 'comment' ? `Kommentar #${edit.number}` : NAMES[edit.kind][0]
/** Inside a sentence: „Kommentar #2 „Bitte prüfen…““, „das Textfeld „Name““, „eine Zeichnung“. */
function inSentence(edit: EditName): string {
  if (edit.kind === 'comment') return edit.excerpt ? `Kommentar #${edit.number} „${edit.excerpt}“` : `Kommentar #${edit.number}`
  if (edit.kind === 'redaction') return 'eine vorgemerkte Schwärzung'
  const article = NAMED_BY_TEXT[edit.kind]
  return article && edit.excerpt ? `${article} „${edit.excerpt}“` : NAMES[edit.kind][1]
}
/** The edits for a sentence: up to two by name, more counted. */
function named(edits: readonly EditName[]): string {
  if (edits.length <= 2) return listed(edits.map(inSentence))
  const kinds = new Set(edits.map(edit => edit.kind))
  if (kinds.size > 1) return `${edits.length} Ergänzungen`
  const [kind] = kinds
  const numbers = kind === 'comment' ? ` (${listed(edits.map(edit => `#${edit.number}`))})` : ''
  return `${edits.length} ${NAMES[kind][2]}${numbers}`
}
const onlyRedactions = (edits: readonly EditName[]) => edits.every(edit => edit.kind === 'redaction')
const kindsOf = (edits: readonly EditName[]) => new Set(edits.map(edit => edit.kind))

const BECAUSE: Record<RefusalReason, string> = {
  missing: 'sie nicht mehr da ist',
  form: 'sie zu einem XFA-Formular gehört',
  redacted: 'sie als Bild geschwärzt wurde',
}

export const sourceTextCore = {
  'sourceText.unchanged': (reason: Said) => `${word(reason)} Es wurde nichts verändert.`,

  // The isolated worker and its requests.
  'sourceText.worker.timeout': 'Die Textanalyse hat zu lange gedauert und wurde beendet.',
  'sourceText.worker.crashed': 'Die isolierte Textanalyse ist fehlgeschlagen.',
  'sourceText.worker.unreadable': 'Die Antwort der Textanalyse konnte nicht gelesen werden.',
  'sourceText.worker.notStarted': 'Textanalyse konnte nicht gestartet werden.',
  'sourceText.worker.failed': 'Die Textkorrektur ist fehlgeschlagen.',
  'sourceText.worker.badSearch': 'Ungültige Suchanfrage.',
  'sourceText.worker.badRequest': 'Ungültiger Korrekturauftrag.',

  // Reading the page: structure and limits.
  'sourceText.pdf.textStructure': 'Nicht unterstützte oder beschädigte PDF-Textstruktur.',
  'sourceText.pdf.streamLimit': 'PDF-Stream überschreitet die sicheren Grenzen der Größenbegrenzung.',
  'sourceText.pdf.streamEncoding': 'Nicht unterstützte PDF-Streamkodierung.',
  'sourceText.pdf.resourceName': 'Ein PDF-Ressourcenname ist ungültig.',
  'sourceText.pdf.numberRange': 'Ein PDF-Zahlenwert liegt außerhalb der unterstützten Grenzen.',
  'sourceText.pdf.widthUnproved': 'Die Breite eines Originalzeichens ist nicht nachgewiesen.',
  'sourceText.pdf.tooLarge': 'Die PDF überschreitet die Größenbegrenzung von 16 MiB.',
  'sourceText.pdf.encrypted': 'Verschlüsselte oder signierte PDFs können nicht als Originaltext umgeschrieben werden.',
  'sourceText.pdf.signedOrXfa': 'Signierte PDFs oder XFA-Formulare können nicht als Originaltext umgeschrieben werden.',
  'sourceText.pdf.formTooLarge': 'Das Formular ist zu umfangreich, um Signaturen sicher auszuschließen.',
  'sourceText.pdf.signed': 'Signierte PDFs können nicht als Originaltext umgeschrieben werden.',
  'sourceText.pdf.noPage': 'Die gewählte Seite ist nicht vorhanden oder das Dokument überschreitet 2000 Seiten.',
  'sourceText.pdf.annotationBounds': 'Eine Anmerkung hat keine sicheren Bereichsgrenzen.',
  'sourceText.pdf.annotationArea': 'Ein Anmerkungsbereich ist ungültig.',
  'sourceText.pdf.tooManyStreams': 'Die Seite enthält zu viele Inhaltsstreams.',
  'sourceText.pdf.tooManyRedactions': 'Auf dieser Seite liegen mehr als 10.000 geschwärzte Bereiche. So viele Grenzen kann „Text ändern“ nicht beachten.',
  'sourceText.pdf.streamReference': 'Ein Seiten-Inhaltsstream ist nicht eindeutig referenziert.',
  'sourceText.pdf.contentLimit': 'Die entpackten Seiteninhalte überschreiten 2 MiB.',
  'sourceText.pdf.tooManyOperands': 'Ein PDF-Operator hat zu viele Argumente.',
  'sourceText.pdf.operandCount': (operator: string) => `PDF-Operator ${operator} hat eine unerwartete Argumentzahl.`,
  'sourceText.pdf.clipWithoutPath': 'Eine Clipfläche ohne Pfad ist ungültig.',
  'sourceText.pdf.stateDepth': 'Der PDF-Grafikzustand ist zu tief verschachtelt.',
  'sourceText.pdf.stateBalance': 'Ein PDF-Grafikzustand ist nicht ausgeglichen.',
  'sourceText.pdf.transformInText': 'Eine Transformation innerhalb eines Textobjekts wird nicht unterstützt.',
  'sourceText.pdf.nestedText': 'Verschachtelte Textobjekte werden nicht unterstützt.',
  'sourceText.pdf.textBalance': 'Ein Textobjekt ist nicht ausgeglichen.',
  'sourceText.pdf.fontSwitch': 'Ein Schriftwechsel ist ungültig.',
  'sourceText.pdf.tooManyFonts': 'Die Seite verwendet mehr als 32 Schriftressourcen.',
  'sourceText.pdf.fontSize': 'Die Schriftgröße wird nicht unterstützt.',
  'sourceText.pdf.glyphBudget': 'Die Schrift-Zeichentabellen überschreiten die sichere Gesamtgröße.',
  'sourceText.pdf.font': (page: number, font: string, reason: Said) => `Seite ${page}, Schrift ${font}: ${word(reason)}`,
  'sourceText.pdf.fontUnsupported': 'Schrift nicht unterstützt.',
  'sourceText.pdf.positionOutside': 'Textposition außerhalb eines Textobjekts.',
  'sourceText.pdf.moveOutside': 'Textverschiebung außerhalb eines Textobjekts.',
  'sourceText.pdf.lineOutside': 'Zeilenwechsel außerhalb eines Textobjekts.',
  'sourceText.pdf.horizontalScale': 'Die horizontale Textskalierung wird nicht unterstützt.',
  'sourceText.pdf.renderMode': 'Ungültiger Textdarstellungsmodus.',
  'sourceText.pdf.showState': 'Ein Textoperator hat keinen eindeutigen Schriftzustand.',
  'sourceText.pdf.arrayItems': 'Das TJ-Array enthält nicht unterstützte Elemente.',
  'sourceText.pdf.arrayCodes': 'Ein TJ-Array enthält ungültige Zeichencodes.',
  'sourceText.pdf.runLength': 'Eine Textstelle überschreitet 4096 Zeichen.',
  'sourceText.pdf.tooManyRuns': 'Die Seite enthält zu viele einzelne Textstellen.',
  'sourceText.pdf.tooManyChars': 'Die Seite enthält zu viele Zeichen für eine sichere Analyse.',
  'sourceText.pdf.xobjectCall': 'Ein XObject-Aufruf ist ungültig.',
  'sourceText.pdf.xobjectResolve': 'Ein Bild oder Form-XObject kann nicht aufgelöst werden.',
  'sourceText.pdf.formBounds': 'Eine Formgrafik hat keine sicheren Grenzen.',
  'sourceText.pdf.formBoundsInvalid': 'Die Grenzen einer Formgrafik sind ungültig.',
  'sourceText.pdf.xobjectType': 'Dieser XObject-Typ wird noch nicht unterstützt.',
  'sourceText.pdf.graphicsState': 'Ein Grafikzustand ist ungültig.',
  'sourceText.pdf.graphicsStateResolve': 'Ein Grafikzustand kann nicht aufgelöst werden.',
  'sourceText.pdf.graphicsStateFont': 'Ein Grafikzustand setzt eine eigene Schrift.',
  'sourceText.pdf.lineWidth': 'Negative Linienbreite.',
  'sourceText.pdf.miter': 'Der Gehrungsgrenzwert ist zu groß.',
  'sourceText.pdf.dash': 'Nicht unterstütztes Strichmuster.',
  'sourceText.pdf.intent': 'Ungültige Rendering-Absicht.',
  'sourceText.pdf.tag': 'Ungültiges Struktur-Tag.',
  'sourceText.pdf.tagDepth': 'Zu tief verschachtelte Struktur-Tags.',
  'sourceText.pdf.tagBalance': 'Unausgeglichene Struktur-Tags.',
  'sourceText.pdf.colorSpace': 'Ungültiger Farbraum.',
  'sourceText.pdf.fillColor': 'Ungültige Füllfarbe.',
  'sourceText.pdf.shading': 'Ungültige Farbverlaufsfläche.',
  'sourceText.pdf.operator': (page: number, operator: string) => `Seite ${page}: PDF-Operator „${operator}“ wird für sichere Textkorrekturen noch nicht unterstützt.`,
  'sourceText.pdf.splitOperands': 'Über mehrere Streams verteilte PDF-Operanden werden noch nicht unterstützt.',
  'sourceText.pdf.openState': 'Die Seite enthält einen nicht abgeschlossenen Text-, Grafik- oder Clipzustand.',
  'sourceText.pdf.noText': (page: number) => `Seite ${page}: Hier gibt es keinen Text, der sich sicher ändern lässt. Gescannte Seiten sind nur ein Bild; besondere Schriften, gedrehter Text oder geschützte Bereiche können einzelne Stellen ausschließen.`,

  // Why text stays a protected obstacle.
  'sourceText.locked.clip': 'Text unter einer nicht rechteckigen Clipfläche bleibt unverändert.',
  'sourceText.locked.pattern': 'Text mit Muster-Füllung bleibt unverändert.',
  'sourceText.locked.invisible': 'Unsichtbarer, konturierter oder als Clip verwendeter Text bleibt unverändert.',
  'sourceText.locked.structureAlt': 'Der Strukturbaum enthält für diesen Text eigenen Ersatztext.',
  'sourceText.locked.structureSize': 'Der Strukturbaum ist zu groß für eine sichere Prüfung von Ersatztexten.',
  'sourceText.locked.softMask': 'Text unter einer Soft-Maske bleibt unverändert.',
  'sourceText.locked.actualUnreadable': 'Ein Ersatztext ist nicht lesbar.',
  'sourceText.locked.altText': 'Diese Textstelle besitzt eigenen Ersatztext (Alt/E) und bleibt unverändert.',
  'sourceText.locked.properties': 'Unbekannte Inhaltseigenschaften.',
  'sourceText.locked.optional': 'Text in einer optionalen Inhaltsebene bleibt unverändert.',
  'sourceText.locked.actualSpan': 'Ein Ersatztext (ActualText) über mehrere Zeichen bleibt unverändert.',

  // Fonts.
  'sourceText.font.units': 'Ungültige Schrifteinheiten.',
  'sourceText.font.vertical': 'Vertikal gesetzte Schriften werden nicht unterstützt.',
  'sourceText.font.cmap': 'Die CMap dieser Schrift hat keine eindeutig bestimmbaren Zeichencodes.',
  'sourceText.font.descendant': 'Die Unterschrift einer CID-Schrift fehlt.',
  'sourceText.font.cidWidths': 'Ungültige CID-Breiten.',
  'sourceText.font.notEmbedded': 'Die Schrift ist nicht eingebettet oder ihr Format wird nicht unterstützt.',
  'sourceText.font.programUnreadable': 'Das eingebettete Schriftprogramm ist nicht lesbar.',
  'sourceText.font.type3Matrix': 'Die Matrix einer Type3-Schrift wird nicht unterstützt.',
  'sourceText.font.widthsMissing': 'Die Zeichenbreiten der Schrift fehlen.',
  'sourceText.font.type3': 'Type3-Schriften bestehen aus Zeichenprozeduren und werden nicht bearbeitet.',
  'sourceText.font.type1Unreadable': 'Das eingebettete Type1-Programm ist nicht lesbar.',
  'sourceText.font.matrix': 'Ungültige Schriftmatrix.',
  'sourceText.font.resourceMissing': 'Die Schriftressource fehlt.',
  'sourceText.font.unknownType': 'Unbekannter Schrifttyp.',

  // Changing a fragment or a paragraph.
  'sourceText.edit.badSelection': 'Ungültige Textauswahl.',
  'sourceText.edit.stale': 'Die Textauswahl ist veraltet. Bitte die Textstelle erneut auswählen.',
  'sourceText.edit.otherRun': 'Die Auswahl gehört nicht zu dieser Textstelle.',
  'sourceText.edit.noParagraph': 'Diese Textstelle ist keinem nachgewiesenen Absatz zugeordnet. Sie kann nur als einzelnes Textfragment korrigiert werden.',
  'sourceText.edit.wholeParagraphs': 'Nur ganze Absätze können enger gesetzt oder nachgerückt werden.',
  'sourceText.edit.notEditable': 'Der Schrift- oder Transformationszustand dieser Textstelle ist nicht sicher bearbeitbar.',
  'sourceText.edit.replacement': 'Dieser Ersatztext wird nicht unterstützt.',
  'sourceText.edit.charMissing': 'Ein benötigtes Zeichen fehlt in der Originalschrift oder ist nicht eindeutig kodierbar.',
  'sourceText.edit.pageEdge': 'Die Korrektur würde über den Seitenrand hinausragen.',
  'sourceText.edit.clip': 'Die Korrektur würde außerhalb der ursprünglichen Clipfläche liegen.',
  'sourceText.edit.overlapsAlready': 'Die Textstelle überlappt bereits andere Inhalte; nur innerhalb der bisherigen sicheren Fläche korrigieren.',
  'sourceText.edit.gap': 'Die Korrektur würde den geschützten Abstand zu benachbartem Text, Bild, Link, Formularfeld oder einer Grafik unterschreiten.',
  'sourceText.edit.verifyCount': 'Die Ergebnisprüfung fand eine unerwartete Anzahl von Textstellen.',
  'sourceText.edit.verifyText': 'Die Ergebnisprüfung fand eine unerwartete Text- oder Positionsänderung.',
  'sourceText.edit.verifyGraphics': 'Die Ergebnisprüfung fand eine Veränderung an Bildern, Grafiken oder Anmerkungen.',
  'sourceText.edit.verifyMoved': 'Die Ergebnisprüfung fand eine Abweichung an einem nachgerückten Absatz.',
  'sourceText.edit.paragraphUnproved': 'Der Absatz ist nicht nachweisbar.',
  'sourceText.edit.paragraphUnchanged': 'Der Absatz wurde nicht verändert.',
  'sourceText.edit.charAbsent': (char: string) => `Das Zeichen „${char}“ fehlt in der Originalschrift dieses Absatzes und auch in derselben Schrift anderswo im Dokument (oder ist nicht eindeutig kodierbar).`,
  'sourceText.edit.wordWide': 'Ein Wort ist breiter als der Absatz. Es wird nicht verkleinert, gestaucht oder neu getrennt.',
  'sourceText.edit.pinnedMoves': 'Text unter einer Hinterlegung, Unterstreichung oder einem Link würde sich verschieben. Diese Stellen bleiben fest; bitte nur Text ändern, der sie nicht verschiebt.',
  'sourceText.edit.intoDecoration': 'Text würde in eine Hinterlegung, Unterstreichung oder einen Link hineinlaufen.',
  'sourceText.edit.intoRedaction': 'Text würde in einen geschwärzten Bereich laufen. Dort darf nichts Neues stehen.',
  'sourceText.edit.redactionMoves': 'Text an einem geschwärzten Bereich würde sich verschieben. Ändere nur Text, der ihn nicht berührt.',
  'sourceText.edit.donorGone': 'Die Schrift für ein fehlendes Zeichen ist nicht mehr auffindbar.',

  // Several paragraphs of one page checked together.
  'sourceText.batch.samePage': 'Mehrere Absätze können nur gemeinsam geprüft werden, wenn sie nachgewiesene Absätze derselben Seite sind.',
  'sourceText.batch.twice': 'Ein Absatz wurde mehrfach angegeben.',
  'sourceText.batch.lost': (start: string) => `Absatz „${start}“: Nach der Änderung eines anderen Absatzes nicht mehr eindeutig nachweisbar. Bitte die Absätze einzeln prüfen.`,
  'sourceText.batch.failed': (start: string, reason: Said) => `Absatz „${start}“: ${word(reason)}`,
  'sourceText.batch.correctionFailed': 'Die Korrektur ist fehlgeschlagen.',

  // Free space of a re-laid paragraph.
  'sourceText.space.pageEdge': 'Der Absatz würde über den Seitenrand hinausragen.',
  'sourceText.space.clip': 'Der Absatz würde außerhalb der ursprünglichen Clipfläche liegen.',
  'sourceText.space.background': 'Der Absatz würde über seine hinterlegte Fläche hinausragen.',
  'sourceText.space.overlap': 'Der Absatz würde stärker als bisher mit anderen Inhalten überlappen.',
  'sourceText.space.newLine': 'Für die zusätzliche Absatzzeile ist unter dem Absatz nicht genug freier Platz. Nachfolgende Inhalte werden nicht verschoben.',
  // The same, when an edit on the page is what is in the way: it is named.
  /** „Die geänderte Zeile käme zu nah an das Textfeld „Name“.“ */
  'sourceText.space.nearEdit': (edit: EditName) => `Die geänderte Zeile käme zu nah an ${accusative(edit)}.`,
  'sourceText.space.overlapEdit': (edit: EditName) => `Die geänderte Zeile würde weiter als bisher in ${accusative(edit)} hineinragen.`,
  'sourceText.space.newLineEdit': (edit: EditName) => `Für die zusätzliche Absatzzeile ist kein Platz, weil ${inSentence(edit)} im Weg liegt.`,

  // „Absätze darunter nachrücken“.
  'sourceText.push.nothingBelow': 'Unter dem Absatz folgt kein Absatz, der nachrücken kann.',
  'sourceText.push.blocked': 'Zwischen den folgenden Absätzen liegt etwas, das nicht mitrücken kann (Bild, Linie, Feld oder Text, der kein Absatz ist).',
  'sourceText.push.noRoom': 'Unten auf der Seite ist nicht genug Platz, um die folgenden Absätze nachrücken zu lassen.',

  /** „Noch etwa 2 Zeilen Platz · ca. 40 Zeichen“; `chars` is already rounded. */
  'sourceText.room': (lines: number, chars: number) => {
    if (!lines && !chars) return 'Kein Platz mehr frei'
    if (!lines) return `Keine Zeile mehr frei · ca. ${chars} Zeichen`
    return `Noch etwa ${lines} ${lines === 1 ? 'Zeile' : 'Zeilen'} Platz · ca. ${chars} Zeichen`
  },

  // A page that cannot be changed at all; `page` names it instead of „dieser Seite“.
  'sourceText.refusal': (reason: RefusalReason, page?: number) => `${page ? `Auf Seite ${page}` : 'Auf dieser Seite'} kannst du den Originaltext nicht ändern, weil ${BECAUSE[reason]}.`,
  'sourceText.refusalWhy.missing': 'Die Seite wurde entfernt oder ersetzt.',
  'sourceText.refusalWhy.form': 'Ein XFA-Formular beschreibt Felder und Inhalt außerhalb der Seiten. Das kann diese App nicht sicher mitschreiben. Normale Formularfelder sind kein Hindernis: Text daneben lässt sich ändern.',
  'sourceText.refusalWhy.redactedImage': 'Die Schwärzung hat die Seite als Bild neu geschrieben. Text darin lässt sich danach nicht mehr ändern.',
  'sourceText.undo': 'Originaltext korrigieren',
  'sourceText.revisionInvalid': 'Ungültige Originaltext-Korrektur.',
  'sourceText.touchUnknown': 'Auf dieser Seite liegen Ergänzungen, und es ist nicht bekannt, welche Stelle die Änderung berührt.',

  // Edits that lock a paragraph (paragraphLocks.ts).
  /** An edit alone, as in „Kommentar #2 zeigen“. */
  'sourceText.editName': (edit: EditName) => short(edit),
  /** Edits inside a sentence: „Kommentar #2 „…“ und das Textfeld „…““, or counted beyond two. */
  'sourceText.editsNamed': (edits: readonly EditName[]) => named(edits),
  /** „Diesen Absatz kannst du nicht ändern, weil eine Unterschrift darauf liegt.“ */
  'sourceText.lock': (fragment: boolean, edits: readonly EditName[]) => {
    const because = !onlyRedactions(edits) ? `${named(edits)} darauf ${edits.length > 1 ? 'liegen' : 'liegt'}`
      : edits.length === 1 ? 'darauf eine Schwärzung vorgemerkt ist' : `darauf ${edits.length} Schwärzungen vorgemerkt sind`
    return `${fragment ? 'Diese Textstelle' : 'Diesen Absatz'} kannst du nicht ändern, weil ${because}.`
  },
  /** A few words at the paragraph: „Kommentar #2 darauf“. */
  'sourceText.lockTag': (edits: readonly EditName[]) => {
    const count = edits.length, kinds = kindsOf(edits), [first] = edits
    if (onlyRedactions(edits)) return count === 1 ? 'Schwärzung vorgemerkt' : `${count} Schwärzungen vorgemerkt`
    if (kinds.size > 1) return `${count} Ergänzungen darauf`
    return count > 1 ? `${count} ${NAMES[first.kind][2]} darauf` : `${short(first)} darauf`
  },
  'sourceText.lockWhy.edits': 'Ergänzungen liegen an festen Stellen über dem Text. Würde sich der Text darunter verschieben, passten sie nicht mehr dazu. Andere Absätze dieser Seite lassen sich ändern; verschiebst oder entfernst du die Ergänzung, auch dieser.',
  'sourceText.lockWhy.redaction': 'Ein vorgemerkter Bereich würde sich mit der Änderung überschneiden. Andere Absätze dieser Seite lassen sich ändern; verwirfst du die Vormerkung, auch dieser.',

  // The session: checks and finishing.
  'sourceText.pageGone': 'Die Seite ist nicht mehr verfügbar.',
  'sourceText.paragraphGone': 'Der Absatz ist nach einer anderen Änderung nicht mehr eindeutig zu finden. Bitte den Absatz erneut öffnen.',
  // Why a paragraph left open does not fit (T33.4): the session says it, the panel shows it.
  'sourceText.fit.wide': 'Ein Wort ist breiter als der Absatz. Es wird nicht verkleinert, gestaucht oder neu getrennt.',
  'sourceText.fit.noFit': 'Der Text passt so nicht.',
  'sourceText.fit.tooLongShort': (over: number) => `${over === 1 ? 'eine Zeile' : `${over} Zeilen`} zu lang`,
  'sourceText.fit.pinned': 'Text unter einem Link, einer Hinterlegung oder Unterstreichung würde sich verschieben.',
  'sourceText.fit.missing': (chars: readonly string[], searched: boolean) => `${searched ? 'Zeichen fehlt in dieser Schrift, auch anderswo im Dokument' : 'Zeichen fehlt in der Originalschrift'}: ${chars.map(c => `„${c}“`).join(', ')} (rot markiert).`,
  'sourceText.fit.invalid': (chars: readonly string[]) => `Nicht unterstütztes Zeichen: ${chars.map(c => `„${c}“`).join(', ')} (rot markiert).`,
  'sourceText.fit.empty': 'Ein Absatz darf nicht leer sein.',
  'sourceText.fit.otherwise': 'Passt nicht.',
  'sourceText.checkFailed': 'Die Prüfung ist fehlgeschlagen.',
  'sourceText.finish.title': (open: number) => open === 1 ? 'Offene Änderung verwerfen?' : `${open} offene Änderungen verwerfen?`,
  'sourceText.finish.message': (open: number) => open === 1
    ? 'Eine geänderte Textstelle passt so nicht in die PDF und ist noch nicht übernommen. Beim Beenden geht diese Änderung verloren.'
    : `${open} geänderte Textstellen passen so nicht in die PDF und sind noch nicht übernommen. Beim Beenden gehen diese Änderungen verloren.`,
  'sourceText.finish.confirm': 'Verwerfen und beenden',
}
