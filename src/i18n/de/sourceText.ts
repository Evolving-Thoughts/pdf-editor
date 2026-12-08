// Texts of the interface for this area (T30.2); German is the reference. „Text ändern“: panel, ways out, selection, page locks.

const quoted = (chars: readonly string[]) => chars.map(c => `„${c}“`).join(', ')
const lineCount = (count: number) => `${count} ${count === 1 ? 'Zeile' : 'Zeilen'}`
const linesOver = (over: number) => (over === 1 ? 'eine Zeile' : `${over} Zeilen`)
const SPACES: Readonly<Record<string, string>> = { ' ': 'Leerzeichen', ' ': 'geschütztes Leerzeichen', ' ': 'schmales geschütztes Leerzeichen', ' ': 'schmales Leerzeichen', ' ': 'Ziffernleerzeichen' }
const DASHES: Readonly<Record<string, string>> = { '-': 'Bindestrich', '–': 'Gedankenstrich', '—': 'langer Gedankenstrich' }
const charName = (c: string) => SPACES[c] ?? (DASHES[c] ? `„${c}“ (${DASHES[c]})` : `„${c}“`)
const NOUNS = { paragraph: 'Absatz', line: 'Zeile', fragment: 'Textstelle' }
type Noun = keyof typeof NOUNS

export const sourceText = {
  title: 'Text ändern',
  /** With the placeholders of the help (`wordHelp` in core/help). */
  wording: {
    lead: 'Einen umrahmten Absatz {anklicken|antippen} und auf der Seite tippen.',
    kindsLine: 'Umrahmte Absätze lassen sich direkt ändern. Gestrichelt umrandete Stellen nur einzeln: Dafür erscheint hier oben ein Eingabefeld. Blasse Stellen kann die App nicht sicher ändern, ein {Klick|Tipp} nennt den Grund.',
    keysLine: '{keys:Tastatur: Tab und Enter öffnen einen Absatz, Pfeile und Pos1/Ende bewegen den Cursor. Esc verlässt den Absatz und prüft ihn, ein zweites Esc beendet „Text ändern“. Strg+Z nimmt Eingaben zurück.|Der Knopf „Rückgängig“ oben nimmt Eingaben zurück, „Beenden“ verlässt „Text ändern“.}',
    fieldHint: 'Beim Verlassen des Felds{keys: (Esc, Tab oder Strg+Enter)|} wird der Text in einer Kopie der PDF geprüft und übernommen.',
    /** Ends a note about a change that can be taken back. */
    undo: '{keys:Rückgängig mit Strg+Z.|„Rückgängig“ oben nimmt das zurück.}',
  },
  pageSwitch: 'Seite wechseln',
  previousPage: 'Vorherige Seite',
  nextPage: 'Nächste Seite',
  pageOf: (page: number, total: number) => `Seite ${page} von ${total}`,
  more: 'Mehr dazu',
  moreChecks: 'Beim Verlassen eines Absatzes prüft die App, ob er in die PDF passt. Passt ein Text nicht, bieten sich Auswege an: etwas enger setzen, die Absätze darunter nachrücken oder ein Textfeld darüberlegen. Was nicht passt, bleibt offen und kommt nicht in den Export.',
  moreRoom: 'Kürzerer Text lässt unter dem Absatz Platz frei. Die Platzanzeige schätzt mit den Schriften der PDF; verbindlich ist die Prüfung in einer Kopie der PDF.',
  discardAll: 'Alle Änderungen verwerfen',
  finish: 'Text ändern beenden',
  finishShort: 'Beenden',
  replacement: 'Ersatztext',
  fragmentInfo: (font: string, size: number) => `${font} · ${size} pt · nur diese Textstelle, ohne Zeilenumbruch`,
  pageLabel: 'PDF-Seite mit bearbeitbaren Absätzen',
  /** `size` as it is shown, e.g. „11.5“. */
  fontLine: (lines: number, size: string, justified: boolean) => `${lineCount(lines)} · ${size} pt${justified ? ' · Blocksatz' : ''}`,
  checkingAll: 'Änderungen werden geprüft …',
  checkingCopy: 'Text wird in einer Kopie der PDF geprüft …',
  recognizing: 'Absätze werden erkannt …',
  searching: (chars: readonly string[]) => `Suche ${quoted(chars)} in derselben Schrift anderswo im Dokument …`,
  noEditableText: 'Auf dieser Seite gibt es keinen Text, der sich sicher ändern lässt. Gescannte Seiten sind nur ein Bild; bei anderen PDFs kann eine besondere Schrift oder ein besonderer Aufbau der Grund sein.',
  dropped: (count: number) => count === 1
    ? 'Eine offene Änderung passte nach der letzten Änderung nicht mehr zum Text und wurde verworfen.'
    : `${count} offene Änderungen passten nach der letzten Änderung nicht mehr zum Text und wurden verworfen.`,
  analysisFailed: 'Textanalyse fehlgeschlagen.',
  previewUnavailable: 'Vorschau nicht verfügbar.',
  passed: 'Geprüft · passt. Die Änderung steht jetzt in der PDF und auf der Folie; Rückgängig nimmt sie zurück.',
  correctionFailed: 'Korrektur fehlgeschlagen.',
  /** `named`: the edits as the core names them in a sentence. */
  movedAside: (named: string, many: boolean, fragment: boolean) => `${named} ${many ? 'liegen' : 'liegt'} jetzt neben ${fragment ? 'der Textstelle' : 'dem Absatz'}.`,
  moveOne: (name: string, fragment: boolean) => `${name} neben ${fragment ? 'die Textstelle' : 'den Absatz'} schieben`,
  moveComments: (numbers: readonly number[], fragment: boolean) => `Kommentare ${numbers.slice(0, -1).map(n => `#${n}`).join(', ')} und #${numbers.at(-1)} neben ${fragment ? 'die Textstelle' : 'den Absatz'} schieben`,
  showEdit: (name: string) => `${name} zeigen`,
  notChecked: 'Noch nicht geprüft.',
  checked: 'Geprüft · passt',
  locked: (tag: string) => `Gesperrt · ${tag}`,
  draftChecking: 'Geändert · wird geprüft …',
  draftOpen: (reason: string) => `Offen · ${reason}`,
  draftUnchecked: 'Geändert · noch nicht geprüft',
  /** `start`: the first words of the first moved paragraph, cut already. */
  movedNote: (start: string, more: number, lines: number) =>
    `${more ? `„${start}“ und ${more} weitere Absätze rücken` : `„${start}“ rückt`} ${lines === 1 ? 'eine Zeile' : `${lines} Zeilen`} nach unten. Andere Seiten bleiben, wie sie sind.`,
  previewTighten: (percent: number) => `Vorschau · Zeichenabstand ${percent} % enger`,
  onlyParagraph: 'nur dieser Absatz',
  discard: 'Verwerfen',
  confirmTighten: 'Enger setzen übernehmen',
  previewPush: 'Vorschau · Nachrücken',
  onlyPage: (page: number) => `nur Seite ${page}`,
  back: 'Zurück',
  confirmPush: 'Nachrücken übernehmen',

  /** The ways out of „passt nicht“. */
  ways: {
    tightenOffer: (percent: number) => `Zeichenabstand ${percent} % enger. Vorschau erst nach Klick.`,
    tightenNone: (max: number) => `Auch ${max} % enger reicht nicht.`,
    pushOffer: (free: number) => `Unten auf der Seite ${free === 1 ? 'ist 1 Zeile' : `sind ${free} Zeilen`} frei. Die folgenden Absätze rutschen gemeinsam nach unten, nur auf dieser Seite.`,
    pushBlockedBy: (named: string, many: boolean) => `Auf oder unter den folgenden Absätzen ${many ? 'liegen' : 'liegt'} ${named}. Darunter rückt nichts.`,
    pushBlockedByEdits: 'Auf oder unter den folgenden Absätzen liegen Ergänzungen. Darunter rückt nichts.',
    pushNotEnough: 'Auch mit nachgerückten Absätzen passt der Text nicht.',
    tighten: 'Etwas enger setzen',
    push: 'Absätze darunter nachrücken',
    textbox: 'Als Textfeld darüberlegen',
    textboxText: 'Dein Text liegt als eigenes Feld über dem Absatz, in ähnlicher Schrift und Größe.',
    textboxNote: 'Der alte Text bleibt im PDF darunter erhalten und wird nur abgedeckt – zum Entfernen Schwärzen nutzen.',
    shorter: 'Kürzer formulieren',
  },
  /** A character the typeface has nowhere in the document. */
  substitute: {
    title: (chars: readonly string[]) => `${chars.map(charName).join(', ')} gibt es in dieser Schrift nicht.`,
    why: (one: boolean) => `${one ? 'Auch anderswo im Dokument hat dieselbe Schrift dieses Zeichen nicht.' : 'Auch anderswo im Dokument hat dieselbe Schrift diese Zeichen nicht.'} Eine fremde Schrift wird nicht eingesetzt.`,
    swaps: (swaps: readonly { from: string; to: string }[]) => swaps.map(s => `${charName(s.to)} statt ${charName(s.from)}`).join(', '),
    places: (count: number) => (count === 1 ? 'Ändert 1 Stelle in diesem Absatz.' : `Ändert ${count} Stellen in diesem Absatz.`),
  },
  refuse: {
    textboxInstead: 'Stattdessen Textfeld darüberlegen',
    why: 'Warum?',
    close: 'Hinweis schließen',
  },
  /** The fit of the open paragraph (live layout; the check in a copy of the PDF decides). */
  fit: {
    wide: 'Ein Wort ist breiter als der Absatz. Es wird nicht verkleinert, gestaucht oder neu getrennt.',
    noFit: 'Der Text passt so nicht.',
    tooLong: (over: number) => `Der Text ist ${linesOver(over)} zu lang für den Platz darunter.`,
    tooLongShort: (over: number) => `${linesOver(over)} zu lang`,
    linesRoom: (lines: number, room: number) => `${lines} Zeilen, Platz für ${room}`,
    lines: (count: number) => lineCount(count),
    linesChanged: (before: number, after: number) => `${before} → ${after} Zeilen`,
    notFitBecause: (detail: string) => `Passt nicht · ${detail}`,
    same: (lines: string) => `Unverändert · ${lines}. Direkt im Absatz tippen.`,
    ok: (lines: string, freed: boolean) => `Passt · ${lines}${freed ? ' · darunter bleibt freier Platz' : ''}`,
    pinned: 'Text unter einem Link, einer Hinterlegung oder Unterstreichung würde sich verschieben.',
    missing: (chars: readonly string[], searched: boolean) => `${searched ? 'Zeichen fehlt in dieser Schrift, auch anderswo im Dokument' : 'Zeichen fehlt in der Originalschrift'}: ${quoted(chars)} (rot markiert).`,
    invalid: (chars: readonly string[]) => `Nicht unterstütztes Zeichen: ${quoted(chars)} (rot markiert).`,
    empty: 'Ein Absatz darf nicht leer sein.',
    otherwise: 'Passt nicht.',
  },
  /** Paragraphs and fragments on the page. */
  selection: {
    rejectRange: 'Bitte nur innerhalb eines unterstützten Bereichs markieren. Nicht unterstützte und unabhängige Textfragmente dürfen nicht gemeinsam geändert werden.',
    rejectMixed: 'Diese Auswahl überschreitet unabhängig positionierte oder nicht unterstützte Textbereiche. Bitte eine einzelne unterstützte Stelle markieren.',
    unknown: (text: string) => `Unterstützung nicht nachgewiesen: ${text}`,
    unknownWhy: 'Dieser Bereich ist nicht als sicher markierbarer Originaltext nachgewiesen. Schriftkodierung, Ligaturen, Textstruktur oder das Markierungslimit können die Ursache sein. Er bleibt unverändert.',
    fragmentOnly: 'Nur diese Textstelle änderbar',
    paragraphHint: 'Absatz · anklicken und tippen',
    lineHint: 'Zeile · anklicken und tippen',
    lockedLabel: (noun: Noun, lock: string, text: string) => `${NOUNS[noun]} gesperrt, ${lock}: ${text}`,
    select: (noun: Noun, text: string) => `${NOUNS[noun]} auswählen: ${text}`,
    lockedTitle: (lock: string) => `Gesperrt · ${lock} · klicken nennt den Grund`,
    paragraphTitle: 'Zusammenhängender Absatz · klicken öffnet ihn zum Bearbeiten',
    fragmentTitle: 'Nur dieses Textfragment unterstützt · markieren oder mit Enter auswählen',
  },
  inline: {
    editDraft: (text: string) => `Geänderten Absatz bearbeiten: ${text}`,
    draftTitle: 'Geänderter Absatz · noch nicht in der PDF geprüft',
    edit: (text: string) => `Absatz bearbeiten: ${text}`,
  },
  /** What the bar button and the page rail say about a page's locks. */
  pageLock: {
    onlyParagraph: (page: number) => `Auf Seite ${page} liegt auf dem einzigen Absatz eine Ergänzung. Text ändern kann ihn nicht ändern; andere Seiten schon.`,
    allParagraphs: (page: number) => `Auf Seite ${page} liegen auf allen Absätzen Ergänzungen. Text ändern kann dort nichts ändern; andere Seiten schon.`,
    page: 'Text ändern: auf dieser Seite nicht möglich',
    paragraphs: (locked: number, total: number) => `Text ändern: ${locked >= total ? 'alle Absätze' : locked === 1 ? '1 Absatz' : `${locked} Absätze`} gesperrt, weil darauf etwas ergänzt ist`,
  },
}
