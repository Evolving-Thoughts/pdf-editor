// Texts the core names by key for exporting and redacting (ADR-004, T30.2): the check before the export, the dry run,
// what applying does, and the failures people read.
import type { StructureKind } from '../../../core/pdf/preflight'
import { sayRedaction, type RedactionText } from './redaction'

const listed = (parts: readonly string[]) => parts.length > 1 ? `${parts.slice(0, -1).join(', ')} und ${parts[parts.length - 1]}` : parts[0]
const numbers = (pages: readonly number[]) => listed(pages.map(String))
const pagesNamed = (pages: readonly number[]) => `${pages.length === 1 ? 'Seite' : 'Seiten'} ${numbers(pages)}`

/** What applying draws into the pages, singular and plural. */
export type BurnedKind = 'textbox' | 'signature' | 'ink' | 'symbol' | 'shape' | 'marker' | 'image' | 'stamp' | 'label' | 'watermark'
const BURNED: Record<BurnedKind, [string, string]> = {
  textbox: ['Textfeld', 'Textfelder'],
  signature: ['Unterschrift', 'Unterschriften'],
  ink: ['Zeichnung', 'Zeichnungen'],
  symbol: ['Symbol', 'Symbole'],
  shape: ['Form', 'Formen'],
  marker: ['Markierung', 'Markierungen'],
  image: ['Bild', 'Bilder'],
  stamp: ['Stempel', 'Stempel'],
  label: ['Seitenbeschriftung', 'Seitenbeschriftungen'],
  watermark: ['Wasserzeichen', 'Wasserzeichen'],
}

const LABELS: Record<StructureKind, string> = {
  hiddenLayers: 'Ausgeblendete Ebenen',
  signature: 'Digitale Signatur',
  activeContent: 'Eingebaute Abläufe',
  attachments: 'Angehängte Dateien',
  xfa: 'Besonderes Formular',
  forms: 'Formularfelder',
  outline: 'Lesezeichen',
  tags: 'Vorlesehilfe',
}

/** What each structure is, technically and in a few words: shown under „Mehr dazu“. */
const ABOUT: Record<StructureKind, string> = {
  hiddenLayers: 'Ebenen (Optional Content), die auf dem Bildschirm, beim Drucken oder beim Öffnen ausgeschaltet sein können. Viele Programme können sie wieder einschalten.',
  signature: 'Eine digitale Signatur ist ein Echtheitssiegel in der Datei. Es bestätigt, dass seit der Signatur nichts geändert wurde, und wird durch jede Änderung ungültig. Sichtbare Unterschriften auf der Seite bleiben.',
  activeContent: 'Eingebaute Abläufe sind kleine Programme in der PDF (JavaScript, Start- und Medienaktionen), etwa Knöpfe, die rechnen oder etwas abschicken. Der Editor führt sie nie aus.',
  attachments: 'In einer PDF können andere Dateien stecken, etwa eine Tabelle oder ein Bild (eingebettete Dateien).',
  xfa: 'Es ist ein XFA-Formular, eine ältere Formularart. Manche Programme zeigen statt der Seiten nur dieses Formular. Die App kann es nicht bearbeiten; ohne Änderungen an den Seiten (drehen, löschen, einfügen, zuschneiden, schwärzen) bleibt es erhalten.',
  forms: 'Formularfelder sind die Felder zum Ausfüllen und Ankreuzen (AcroForm).',
  outline: 'Lesezeichen sind das Inhaltsverzeichnis, das PDF-Programme am Rand zeigen.',
  tags: 'Die Vorlesehilfe (Tags) sagt Screenreadern, in welcher Reihenfolge Überschriften, Absätze und Tabellen zu lesen sind.',
}

export const exportingCore = {
  // The export and its worker
  'export.preparing': 'PDF wird vorbereitet …',
  'export.failed': 'Der Export ist fehlgeschlagen. Es wurde keine Datei gespeichert.',
  'export.timedOut': 'Der Export hat zu lange gedauert und wurde beendet. Es wurde keine Datei gespeichert.',
  'export.unavailable': 'Der Export ist gerade nicht verfügbar.',
  'export.redactionsPending': 'Vorgemerkte Schwärzungen zuerst anwenden oder verwerfen; sie sind noch nicht sicher entfernt.',
  'export.changedSinceCheck': 'Der Stand hat sich seit der Prüfung geändert. Bitte den Export neu öffnen.',
  'export.printFailed': 'Der Browser hat den Druckdialog nicht geöffnet. Lade die PDF herunter und drucke sie aus einem anderen Programm.',
  'export.changedDuring': 'Das Dokument hat sich während des Exports geändert. Bitte erneut exportieren.',
  'export.fieldUnsupported': (name: string) => `Das Formularfeld „${name}“ wird noch nicht unterstützt.`,
  'export.fieldNotDrawn': 'Ein Formularfeld lässt sich nicht als fester Seiteninhalt zeichnen, seine Lage in der Datei ist nicht lesbar. „Formulare reduzieren“ ausschalten, dann bleiben die Felder ausfüllbar; deine Änderungen bleiben erhalten.',
  'export.fieldCharacters': (field: string, characters: string) => `Das Formularfeld „${field}“ enthält Zeichen, für die keine Schrift der App eine Form hat: ${characters}. Bitte dort ändern; deine Änderungen bleiben erhalten.`,
  'export.fieldNotShown': (field: string) => `Der Wert im Formularfeld „${field}“ lässt sich nicht darstellen. Bitte dort ändern; deine Änderungen bleiben erhalten.`,
  'export.formSource': 'Formular-Quelldaten fehlen.',
  /** Named among the form fields the app cannot fill. */
  'export.xfaForm': 'XFA-Formular',
  'export.clipInvalid': 'Ein beschnittenes Annotationsfeld hat keine gültige Darstellung.',
  'export.clipEmpty': 'Ein beschnittenes Annotationsfeld hat eine leere Darstellung.',
  'export.fontNotBundled': 'Keine gebündelte Schriftart.',
  'export.fontLoad': 'Schriftart konnte nicht geladen werden. Bitte erneut versuchen.',
  'export.fontSeparate': 'Gebündelte Schrift separat einbetten.',

  // A failure in everyday words (plainProblem)
  'export.problem.font': 'Eine Schrift in dieser PDF ist so gebaut, dass die App sie nicht sicher verarbeiten kann.',
  'export.problem.form': 'Diese PDF enthält eine Formularart, die die App nicht verarbeiten kann.',
  'export.problem.data': 'Ein Teil der PDF-Daten ist beschädigt oder ungewöhnlich gespeichert.',
  'export.problem.unexpected': 'Etwas Unerwartetes ist passiert.',

  // The check before the export (preflight)
  'export.check.unknown': (kind: StructureKind) => `${LABELS[kind]}: Das ließ sich nicht sicher prüfen. Sieh dir die neue Datei an, bevor du sie weitergibst.`,
  'export.check.none': (kind: StructureKind) => `${LABELS[kind]}: keine gefunden.`,
  'export.check.signature': 'Digitale Signatur: Der Export verändert die Datei, die Signatur wird dadurch ungültig.',
  'export.check.xfaRejected': 'Diese PDF enthält ein besonderes Formular, das beim Ändern der Seiten verloren ginge. Der Export ist deshalb nicht möglich.',
  'export.check.xfa': 'Diese PDF enthält ein besonderes Formular. Manche Programme zeigen nur dieses Formular und nicht, was du hinzugefügt hast.',
  'export.check.formsKept': 'Formularfelder: bleiben erhalten.',
  'export.check.formsReduced': 'Formularfelder: werden zu festem Seiteninhalt (Formulare reduzieren). Was darin steht, bleibt sichtbar; ausfüllen lässt sich danach nichts mehr.',
  'export.check.metadataCleaned': (formsStay: boolean, password: boolean) => `Angaben zur Datei: Autor, Ersteller, Programm, Erstell- und Änderungsdatum, Titel, Betreff, Stichwörter, XMP-Metadaten und Dokument-ID werden entfernt, auch was unter „Dokumentinfo“ eingetragen ist. Es bleiben Seiteninhalt, Kommentare (aus dem Original auch mit den Namen ihrer Verfasser), Lesezeichen, Anhänge${formsStay ? ', Formularfelder' : ''} und der Dateiname.${password ? ' Mit Passwort bekommt die Datei eine neue Dokument-ID, weil die Verschlüsselung eine braucht.' : ''}`,
  'export.check.activeDropped': 'Eingebaute Abläufe, etwa Knöpfe, die rechnen oder etwas abschicken, fallen weg, weil sich Seiten geändert haben.',
  'export.check.activeKept': 'Eingebaute Abläufe (JavaScript): bleiben in der Datei. Der Editor führt sie nicht aus.',
  'export.check.outlineKeptWhere': 'Lesezeichen: bleiben erhalten, soweit ihre Zielseiten im Dokument bleiben.',
  'export.check.hiddenLayers': 'Diese PDF kann ausgeblendete Ebenen enthalten, die du hier nicht siehst. Geschwärzt ist auch dort nur, was unter deinen Bereichen liegt; der Rest steht weiter in der Datei und kann beim Drucken oder in anderen Programmen erscheinen.',
  'export.check.outlineLost': 'Lesezeichen gehen verloren, weil sich Seiten geändert haben.',
  'export.check.outlineKept': 'Lesezeichen: bleiben erhalten.',
  'export.check.tagsLost': 'Die Vorlesehilfe für Screenreader geht verloren, weil sich Seiten geändert haben.',
  'export.check.tagsKept': 'Vorlesehilfe (Tags): bleibt erhalten.',
  'export.check.lost': (kind: StructureKind) => `${LABELS[kind]} gehen verloren, weil sich Seiten geändert haben.`,
  'export.check.kept': (kind: StructureKind) => `${LABELS[kind]}: bleiben erhalten.`,
  'export.check.about': (kind: StructureKind) => ABOUT[kind],
  'export.check.incomplete': 'Die Prüfung konnte nicht abgeschlossen werden. Bitte das Ergebnis selbst kontrollieren.',
  'export.check.unrenderable': 'Nicht darstellbare Zeichen werden durch „?“ ersetzt.',

  // Pending redactions, the dry run and applying
  'export.repaired': (grown: number) => grown === 0 ? 'Schwärzen rückgängig gemacht. Prüfe die Bereiche und wende sie erneut an.'
    : `Schwärzen rückgängig gemacht, ${grown === 1 ? 'der Bereich deckt' : `${grown} Bereiche decken`} jetzt ganze Wörter ab. Wende die Schwärzung erneut an.`,
  'export.stale': 'Der Stand hat sich geändert. Schwärzung bitte erneut prüfen und anwenden.',
  'export.textNotReady': 'Der Text der Seite ist noch nicht da.',
  'export.textUnreadable': 'Der Text der Seite ließ sich nicht lesen.',
  'export.prepareFailed': 'Die Schwärzung konnte nicht vorbereitet werden. Es wurde nichts angewendet.',
  'export.redactionFailed': 'Die Schwärzung ist fehlgeschlagen. Es wurde nichts angewendet.',
  'export.redactionTimedOut': 'Die Schwärzung hat zu lange gedauert und wurde beendet. Es wurde nichts angewendet.',
  'export.noArea': 'Bitte zuerst einen Bereich markieren.',
  'export.pageMissing': 'Die markierte Seite fehlt oder enthält ein nicht unterstütztes XFA-Formular.',
  'export.invalidArea': 'Ungültiger Schwärzungsbereich.',
  'export.verificationFailed': 'Die Gegenprüfung hat in der fertigen Datei noch Reste unter den Bereichen gefunden, auch nachdem die Seiten als Bild aufgebaut wurden. Es wurde nichts angewendet.',
  /** Words found only in fields or comments the app can name (Claude review 3). */
  'export.residueOutside': (residues: readonly { kind: 'field' | 'comment'; name: string; pages: readonly number[] }[]) =>
    `Die Gegenprüfung hat geschwärzten Text noch außerhalb der Bereiche gefunden: ${listed(residues.map(r => `${r.kind === 'field' ? `im Formularfeld „${r.name}“` : 'in einem Kommentar'} auf ${pagesNamed(r.pages)}`))}. Es wurde nichts angewendet.`,
  /** `fonts`: each font with its pages (from 1, may be empty), `name` null for a font without one; `content`: the pages of each content stream that cannot be read safely. */
  'export.fontsFailed': (fonts: readonly { name: string | null; pages: readonly number[] }[], content: readonly (readonly number[])[]) => {
    const named = fonts.map(font => `„${font.name ?? 'Schrift'}“${font.pages.length ? ` (${pagesNamed(font.pages)})` : ''}`)
    const sentences = ['Es wurde nichts angewendet.']
    if (named.length) sentences.push(`${named.length === 1 ? 'Die Schrift' : 'Die Schriften'} ${listed(named)} kann die App nicht sicher bereinigen. Ohne Bereinigung ${named.length === 1 ? 'könnte sie' : 'könnten sie'} verraten, welche Zeichen geschwärzt wurden.`)
    for (const pages of content) sentences.push(`${pages.length ? `Auf ${pagesNamed(pages)}` : 'Im Dokument'} lässt sich nicht sicher lesen, welche Zeichen die Schriften zeigen.`)
    return sentences.join(' ')
  },
  'export.initialsMixedFill': 'Ein Wort, bei dem nur der Anfangsbuchstabe stehen bleiben soll, liegt halb in einem schwarzen und halb in einem weißen Bereich. Ganz schwärzen geht so nicht: Bitte beiden Bereichen dieselbe Füllung geben.',
  'export.mixedOverlap': 'Ein schwarzer und ein weißer Bereich überdecken sich. Bitte so verschieben, dass sie sich nicht überdecken, oder beiden dieselbe Füllung geben.',
  'export.keptOriginal': 'Ein Bild oder Formular unter einem Schwärzungsbereich wird auch an einer anderen Stelle des Dokuments gezeigt, und seine Seite lässt sich nur als Bild schwärzen. Es wurde nichts angewendet.',
  'export.unsafe': 'Dieses PDF enthält Bestandteile, die für einen sicheren Schwärzungs-Export nicht unterstützt werden. Es wurde nichts angewendet.',
  'export.sharedObjects': 'Gemeinsam genutzte Originalbilder oder Formobjekte sind bei der sicheren Schwärzung noch nicht unterstützt. Es wurde nichts angewendet.',
  'export.noRasterPages': 'Keine Rasterseiten vorhanden.',

  // Undo names of the pending redactions
  'export.undo.mark': 'Schwärzung vorgemerkt',
  'export.undo.remove': 'Schwärzung entfernt',
  'export.undo.recolor': 'Schwärzung umgefärbt',
  'export.undo.clear': 'Vormerkungen verworfen',
  'export.undo.cover': 'Schwärzung abgedeckt',
  'export.undo.move': 'Schwärzung verschoben',
  'export.undo.resize': 'Schwärzung in der Größe geändert',
  'export.undo.residues': 'Felder und Kommentare mit geschwärztem Text mitgeschwärzt',
  'export.undo.edit': 'Vorgemerkte Schwärzungen geändert',
  'export.undo.apply': 'Schwärzung angewendet',
  'export.undo.documentInfo': 'Dokumentinfo geändert',

  // What applying does (redactionImpact)
  'export.impact.burned': (parts: readonly { kind: BurnedKind; count: number }[]) => {
    const texts = parts.map(({ kind, count }) => `${count} ${BURNED[kind][count === 1 ? 0 : 1]}`)
    return parts.length === 1 && parts[0].count === 1
      ? `${texts[0]} reicht in einen Bereich und wird fest in die Seite übernommen.`
      : `${listed(texts)} reichen in die Bereiche und werden fest in die Seite übernommen.`
  },
  'export.impact.editable': (count: number) => count === 1 ? '1 Ergänzung außerhalb der Bereiche bleibt bearbeitbar.' : `${count} Ergänzungen außerhalb der Bereiche bleiben bearbeitbar.`,
  /** `names`: the comments as their labels say them; `areas`: how many areas they touch. */
  'export.impact.dropped': (names: readonly string[], areas: number) => {
    const where = areas === 1 ? 'im geschwärzten Bereich' : 'in geschwärzten Bereichen'
    return names.length === 1 ? `${names[0]} liegt ${where} und entfällt.` : `${listed(names)} liegen ${where} und entfallen.`
  },
  'export.impact.droppedMany': (pins: readonly number[], areas: number) =>
    `${pins.length} Kommentare ${areas === 1 ? 'im geschwärzten Bereich' : 'in geschwärzten Bereichen'} entfallen: ${listed(pins.map(pin => `#${pin}`))}.`,
  /** `names`: the form fields an area touches; they go with what they hold (T39.4). Up to three by name, more counted. */
  'export.impact.fields': (names: readonly string[]) => names.length > 3
    ? `${names.length} Formularfelder liegen in geschwärzten Bereichen und entfallen.`
    : names.length === 1 ? `Das Formularfeld „${names[0]}“ liegt im geschwärzten Bereich und entfällt.`
      : `Die Formularfelder ${listed(names.map(name => `„${name}“`))} liegen in geschwärzten Bereichen und entfallen.`,
  'export.impact.kept': (count: number) => count === 1 ? '1 Kommentar bleibt als Kommentar erhalten.' : `${count} Kommentare bleiben als Kommentar erhalten.`,
  'export.plan.precise': (count: number) => `${count === 1 ? '1 Seite wird' : `${count} Seiten werden`} genau geschwärzt. Text und Bilder daneben bleiben erhalten.`,
  /** `reason`: the engine's sentence for why these pages become images. */
  'export.plan.raster': (pages: readonly number[], reason: RedactionText) => pages.length === 1
    ? `Seite ${numbers(pages)} wird zum Bild: ${sayRedaction(reason)} Text auf dieser Seite ist danach nicht mehr markier- oder durchsuchbar.`
    : `Seiten ${numbers(pages)} werden zum Bild: ${sayRedaction(reason)} Text auf diesen Seiten ist danach nicht mehr markier- oder durchsuchbar.`,
  'export.plan.rasterFields': (pages: readonly number[]) => pages.length === 1
    ? `Formularfelder auf Seite ${numbers(pages)} lassen sich danach nicht mehr ausfüllen.`
    : `Formularfelder auf den Seiten ${numbers(pages)} lassen sich danach nicht mehr ausfüllen.`,
  'export.summary.pages': (count: number) => count === 1 ? '1 Seite geschwärzt' : `${count} Seiten geschwärzt`,
  'export.summary.burned': (count: number) => count === 1 ? '1 Ergänzung fest in die Seite übernommen' : `${count} Ergänzungen fest in die Seite übernommen`,
  'export.page': (number: number) => `Seite ${number}`,
  'export.redactedPrecise': 'Genau geschwärzt',
  'export.redactedRaster': 'Als Bild geschwärzt',

  // Areas that cut text, and the export's look at the redaction
  'export.cutWarning': 'Schneidet ein Wort an',
  'export.cutAreas': (areas: number) => areas === 1 ? '1 Bereich schneidet ein Wort an.' : `${areas} Bereiche schneiden ein Wort an.`,
  'export.cutOnPages': (areas: number, pages: readonly number[]) =>
    `${areas === 1 ? '1 Bereich' : `${areas} Bereiche`} auf Seite ${numbers(pages)} ${areas === 1 ? 'schneidet' : 'schneiden'} ein Wort an.`,
  'export.cutUnknown': (pages: readonly number[]) => `Für Seite ${numbers(pages)} ist nicht bekannt, ob ein Bereich ein Wort anschneidet.`,
  'export.cutNone': 'Geprüft: Kein Schwärzungsbereich schneidet ein erkanntes Wort an.',
  'export.notChecked': 'Nicht prüfen lässt sich Text in Bildern und eingescannten Seiten. Sieh dir die geschwärzten Seiten im Export an.',
  'export.applied.raster': (pages: readonly number[]) => `${pagesNamed(pages)} ${pages.length === 1 ? 'wurde' : 'wurden'} zum Bild.`,
  'export.applied.residue': (pages: readonly number[]) =>
    `Die Gegenprüfung findet auf ${pagesNamed(pages)} wieder Inhalte unter ${pages.length === 1 ? 'einem geschwärzten Bereich' : 'geschwärzten Bereichen'}.`,
  'export.applied.clean': (pages: readonly number[]) => `Gegenprüfung: Unter den geschwärzten Bereichen auf ${pagesNamed(pages)} steht nichts mehr.`,
}
