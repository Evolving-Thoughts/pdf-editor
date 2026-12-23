// Texts the core names by key for this area (ADR-004, T30.2): pages, document, files and drafts.

type ShapeKind = 'rect' | 'ellipse' | 'line' | 'arrow' | 'marker' | 'signature'
type SummaryKind = 'field' | 'textbox' | 'signature' | 'ink' | 'comment' | 'retext' | 'symbol' | 'shape' | 'marker' | 'image' | 'stamp' | 'label' | 'watermark' | 'redaction'
type FoilCategory = 'text' | 'signature' | 'drawing' | 'shape' | 'redaction' | 'comment'

const number = (value: number) => new Intl.NumberFormat('de-DE').format(value)
const mebibytes = (bytes: number) => `${number(Math.round(bytes / 1024 / 1024))} MiB`
const KEPT = ' Der bisherige Stand bleibt unverändert.'
const kept = (keepsCurrent?: boolean) => (keepsCurrent ? KEPT : '')

const SHAPES: Record<ShapeKind, string> = { rect: 'Rechteck', ellipse: 'Ellipse', line: 'Linie', arrow: 'Pfeil', marker: 'Markierung', signature: 'Unterschrift' }
/** Singular and plural, as the summary names them. */
const SUMMARY: Record<SummaryKind, [string, string]> = {
  field: ['Feld ausgefüllt', 'Felder ausgefüllt'],
  textbox: ['Textfeld', 'Textfelder'],
  signature: ['Unterschrift', 'Unterschriften'],
  ink: ['Zeichnung', 'Zeichnungen'],
  comment: ['Kommentar', 'Kommentare'],
  retext: ['Originaltext geändert', 'Originaltexte geändert'],
  symbol: ['Symbol', 'Symbole'],
  shape: ['Form', 'Formen'],
  marker: ['Markierung', 'Markierungen'],
  image: ['Bild', 'Bilder'],
  stamp: ['Stempel', 'Stempel'],
  label: ['Seitenbeschriftung', 'Seitenbeschriftungen'],
  watermark: ['Wasserzeichen', 'Wasserzeichen'],
  redaction: ['Schwärzung vorgemerkt', 'Schwärzungen vorgemerkt'],
}
const CATEGORIES: Record<FoilCategory, string> = { text: 'Text', signature: 'Unterschrift', drawing: 'Zeichnung', shape: 'Form', redaction: 'Schwärzung', comment: 'Kommentar' }
const XFA = 'XFA-Formulare werden bei Seitenoperationen noch nicht unterstützt.'

export const pagesCore = {
  // Page operations (core/pages.ts, pdf/pageOperations.ts, pdf/normalizeA4.ts)
  'pages.xfaUnsupported': XFA,
  'pages.xfaUnsupportedKept': `${XFA} Die Originaldatei bleibt unverändert.`,
  'pages.redactionsPending': 'Vorgemerkte Schwärzungen zuerst anwenden oder verwerfen.',
  'pages.badPosition': 'Ungültige Seitenposition.',
  'pages.choosePages': 'Bitte gültige Seiten auswählen.',
  'pages.badInsertPosition': 'Ungültige Einfügeposition.',
  'pages.duplicateId': 'Doppelte Seitenkennung.',
  'pages.badOverlayPage': 'Ungültige Overlay-Seite.',
  'pages.notFound': 'Seite nicht gefunden.',
  'pages.cropTooSmall': 'Der Zuschnitt muss mindestens 20 × 20 mm groß bleiben.',
  'pages.rotationUnsupported': 'Diese Seitendrehung wird nicht unterstützt.',
  'pages.atLeastOnePage': 'Ein PDF muss mindestens eine Seite enthalten.',
  'pages.omittedReached': 'Eine gewählte Seite verweist so auf eine Seite, die nicht mitkommt, dass die App den Verweis nicht sicher lösen kann. Es wurde nichts erstellt.',
  'pages.omittedResources': 'Eine gewählte Seite teilt Bilder oder Schriften so mit einer Seite, die nicht mitkommt, dass die App nicht sicher erkennt, was davon zur gewählten Seite gehört. Es wurde nichts erstellt.',
  'pages.sourceMissing': 'Quelldaten einer Seite fehlen.',
  'pages.textMissing': 'Bitte zuerst Text eingeben.',
  'pages.badPageSize': 'Ungültige Seitengröße.',
  'pages.fileNoPages': 'Die Datei enthält keine Seiten.',
  'pages.chooseExtract': 'Bitte gültige Seiten zum Extrahieren auswählen.',

  // Page labels (core/pageLabels.ts)
  'pages.rangeUnreadable': (part: string) => `Der Seitenbereich „${part}“ ist nicht lesbar. Beispiel: 2-5, 9`,
  'pages.rangeOutside': (part: string, total: number) => `Der Seitenbereich „${part}“ liegt außerhalb von 1 bis ${total}.`,
  'pages.labelTextMissing': 'Bitte einen Text eingeben.',
  'pages.labelStart': 'Die erste Nummer muss eine ganze Zahl ab 0 sein.',
  'pages.labelFontSize': 'Die Schriftgröße muss zwischen 4 und 72 pt liegen.',
  'pages.labelMargin': 'Der Abstand zum Rand darf nicht negativ sein.',
  'pages.labelTooWide': (page: number) => `Der Text passt auf Seite ${page} nicht zwischen die Ränder.`,

  // Watermark (core/watermark.ts)
  'pages.watermarkFontSize': (min: number, max: number) => `Die Größe muss zwischen ${min} und ${max} pt liegen.`,
  'pages.watermarkOpacity': 'Die Deckkraft muss zwischen 5 und 100 % liegen.',
  'pages.watermarkAngle': 'Die Schrägstellung muss zwischen -90° und 90° liegen.',
  'pages.watermarkColor': 'Bitte eine Farbe wählen.',
  'pages.watermarkTooBig': (page: number) => `Das Wasserzeichen passt auf Seite ${page} nicht. Bitte eine kleinere Größe oder einen kürzeren Text wählen.`,
  'pages.foilWatermark': 'Wasserzeichen',

  // On the foil (core/foil.ts); texts arrive shortened, the quotes are the language's.
  'pages.foilPage': (page: number) => `Seite ${page}`,
  'pages.foilCommentDetail': (pin: number, page: number) => `#${pin} · Seite ${page}`,
  'pages.foilComment': (text: string) => `Kommentar „${text}“`,
  'pages.foilCommentEmpty': 'Kommentar ohne Text',
  'pages.foilSymbol': (text: string) => `Symbol ${text}`,
  'pages.foilSymbolEmpty': 'Symbol',
  'pages.foilTextbox': (text: string) => `Textfeld „${text}“`,
  'pages.foilTextboxEmpty': 'Textfeld ohne Text',
  'pages.foilStamp': (name: string) => `Stempel „${name}“`,
  'pages.foilStampEmpty': 'Stempel',
  'pages.foilImage': (name: string) => `Bild „${name}“`,
  'pages.foilImageEmpty': 'Bild',
  'pages.foilRedaction': 'Schwärzung vorgemerkt',
  'pages.foilRetext': 'Originaltext geändert',
  'pages.foilField': (label: string) => `„${label}“ ausgefüllt`,
  'pages.foilNewField': (name: string) => `Formularfeld „${name}“`,
  'pages.foilFieldEmpty': 'Feld ausgefüllt',
  /** `value`: a ticked box (true or false) or the text, shortened. */
  'pages.foilFieldDetail': (page: number, value: string | boolean) =>
    `Seite ${page} · ${value === true ? 'angekreuzt' : value === false ? 'nicht angekreuzt' : value}`,
  'pages.foilInk': 'Zeichnung',
  'pages.foilLabel': 'Seitenzahlen, Kopf- und Fußzeile',
  'pages.foilLabelPages': (count: number) => `Auf ${count} Seiten`,
  'pages.foilDraftEditing': 'Originaltext · wird geändert',
  'pages.foilDraftChecking': 'Originaltext · wird geprüft',
  'pages.foilDraftOpen': 'Originaltext · offen',
  'pages.foilDraftDetail': (page: number, text: string) => `Seite ${page} · „${text}“`,
  'pages.shape': (kind: ShapeKind) => SHAPES[kind],
  'pages.foilSummary': (kind: SummaryKind, count: number) => `${count} ${SUMMARY[kind][count === 1 ? 0 : 1]}`,
  'pages.foilCategory': (category: FoilCategory) => CATEGORIES[category],
  'pages.openDrafts': (count: number) => count === 1
    ? '1 offene Änderung aus „Text ändern“ ist noch nicht in der PDF und kommt nicht in den Export.'
    : `${count} offene Änderungen aus „Text ändern“ sind noch nicht in der PDF und kommen nicht in den Export.`,
  'pages.liftFailed': 'Der alte Stand der geänderten Seiten konnte nicht geladen werden. Sie zeigen den aktuellen Text.',

  // Form fields (core/forms.ts)
  'pages.fieldReadOnly': 'Dieses PDF-Feld ist schreibgeschützt.',
  'pages.badCheckbox': 'Ungültiger Checkbox-Wert.',
  'pages.fieldTooLong': 'Der Text überschreitet die zulässige Feldlänge.',
  'pages.badChoice': 'Ungültige Formularauswahl.',

  // The open document (core/documentSession.ts, core/textCache.ts)
  'pages.noDocument': 'Es ist kein Dokument geöffnet.',
  'pages.noDocumentShort': 'Kein Dokument geöffnet.',
  'pages.stateChanged': 'Der Stand hat sich geändert. Bitte erneut versuchen.',

  // Opening files (pdf/documentBudget.ts, pdf/openFailure.ts, pdf/unlockPdf.ts); `keepsCurrent` adds that nothing changed.
  'pages.fileTooLarge': (bytes: number, max: number, keepsCurrent?: boolean) =>
    `Die Datei ist mit ${mebibytes(bytes)} zu groß. Möglich sind bis zu ${mebibytes(max)}.${kept(keepsCurrent)}`,
  'pages.tooManyPages': (count: number, max: number, keepsCurrent?: boolean) =>
    `Das Dokument hätte ${number(count)} Seiten. Möglich sind bis zu ${number(max)} Seiten.${kept(keepsCurrent)}`,
  'pages.sourcesTooLarge': (bytes: number, max: number, keepsCurrent?: boolean) =>
    `Die Gesamtgröße aller Quelldateien wäre ${mebibytes(bytes)}. Möglich sind bis zu ${mebibytes(max)}.${kept(keepsCurrent)}`,
  'pages.fileEmpty': 'Die Datei ist leer.',
  'pages.pdfDamaged': 'Die PDF-Datei ist beschädigt und lässt sich nicht lesen.',
  'pages.notPdf': 'Die Datei ist kein PDF.',
  'pages.openFailed': (fileName: string) => `„${fileName}“ konnte nicht geöffnet werden.`,
  'pages.appPartMissing': 'Ein Teil der App konnte nicht geladen werden, die Datei ist wahrscheinlich in Ordnung. Bitte lade die Seite neu, sobald die Verbindung steht.',
  'pages.openKept': 'Der bisherige Stand bleibt geöffnet.',
  'pages.leaveFailed': 'Das offene Dokument konnte nicht sicher verlassen werden.',
  'pages.passwordRequired': 'Dieses PDF benötigt ein Passwort.',
  'pages.passwordWrong': 'Das Passwort ist falsch. Erneut versuchen oder abbrechen.',
  'pages.decryptFailed': 'Dieses PDF konnte nicht entschlüsselt werden. Die Datei ist beschädigt oder verwendet ein nicht unterstütztes Schutzverfahren.',
  'pages.exportPasswordEmpty': 'Bitte ein nicht leeres Export-Passwort eingeben.',
  'pages.encryptFailed': 'Der passwortgeschützte Export ist fehlgeschlagen. Es wurde keine Datei heruntergeladen. PDF/A-Dateien erlauben keine Verschlüsselung.',

  // Drawing pages (pdf/loadPdf.ts, pdf/renderBudget.ts)
  'pages.ocrPrepareFailed': 'Die Seite konnte nicht für die Erkennung vorbereitet werden.',
  'pages.rasterTooLarge': 'Die Seite ist zu groß, um sie sicher als Bild (300 dpi) neu aufzubauen. Der Stand bleibt unverändert.',
  'pages.badRedactionArea': 'Ungültiger Schwärzungsbereich.',
  'pages.rasterFailed': 'Die Seite konnte nicht als Bild aufgebaut werden.',
  'pages.rasterSaveFailed': 'Die Rasterseite konnte nicht gespeichert werden.',
  'pages.renderTooLarge': 'Die Seitenabmessungen sind ungültig oder zu groß für eine sichere Anzeige.',
  'pages.renderBadZoom': 'Ungültiger Zoom oder Pixelfaktor für die Seitenanzeige.',

  // Tables (core/tables/*)
  'pages.columnCrossing': 'Ein Wort liegt über einer Spaltengrenze.',
  'pages.tableNoText': 'In diesem Bereich liegt kein auswählbarer Text. Bei Scans zuerst die Texterkennung nutzen.',
  'pages.tableTooManyWords': (count: number, max: number) => `Der Bereich enthält ${count} Wörter. Möglich sind ${max}. Bitte einen kleineren Bereich wählen.`,
  'pages.tableColumns': (count: number, max: number) => `Die Tabelle hätte ${count} Spalten. Möglich sind ${max}.`,
  'pages.tableRows': (count: number, max: number) => `Die Tabelle hätte ${count} Zeilen. Möglich sind ${max}.`,
  'pages.tableCells': (count: number, max: number) => `Die Tabelle hätte ${count} Zellen. Möglich sind ${max}.`,
  'pages.tableFailed': 'Die Tabelle konnte nicht erzeugt werden.',
  'pages.tableTooLarge': 'Die Tabelle ist für den Export zu groß. Bitte einen kleineren Bereich wählen.',
  'pages.cellAmbiguous': 'Unklar: Dezimaltrennzeichen oder Tausenderpunkt?',
  'pages.cellWrongFormat': 'Passt nicht zum gewählten Zahlenformat.',
  'pages.cellLongNumber': 'Lange Kennnummer bleibt Text.',
  'pages.cellLeadingZero': 'Führende Null bleibt Text.',
  'pages.cellFormula': 'Sieht aus wie eine Formel und bleibt Text.',

  // Images (core/images/*)
  'pages.compressUnavailableHere': 'Bildkomprimierung ist in diesem Browser nicht verfügbar.',
  'pages.compressUnavailable': 'Bildkomprimierung ist nicht verfügbar.',
  'pages.compressJpegFailed': 'JPEG-Komprimierung fehlgeschlagen.',
  'pages.badImageDimensions': 'Ungültige Bildabmessungen.',
  'pages.imagePagesInvalid': 'Diese Seiten gibt es im Dokument nicht. Bitte Seitenzahlen wie „1, 3-5“ eingeben.',
  'pages.imagesTooLarge': 'Die Bilder wären zusammen zu groß für dieses Gerät. Bitte weniger Seiten oder eine kleinere Auflösung wählen. Es wurde keine Datei gespeichert.',
  'pages.imageRenderFailed': 'Eine Seite ließ sich nicht als Bild speichern. Es wurde keine Datei gespeichert.',
  'pages.damagedPng': 'Beschädigtes PNG-Bild.',
  'pages.damagedJpg': 'Beschädigtes JPG-Bild.',
  'pages.notPngJpg': 'Bitte wähle ein PNG- oder JPG-Bild.',
  'pages.imageNoSize': 'Das Bild hat keine gültige Größe.',
  'pages.imageTooLarge': 'Das Bild ist größer als 50 MB. Bitte verwende eine kleinere PNG- oder JPG-Datei.',
  'pages.imageTooManyPixels': 'Das Bild hat mehr als 40 Megapixel. Bitte verkleinere es zuerst.',
  'pages.imageUnreadable': 'Das Bild konnte nicht gelesen werden. Ist die Datei beschädigt?',
  'pages.imageNotLoaded': 'Das Bild konnte auf diesem Gerät nicht geladen werden.',

  // Text recognition (core/ocr/*)
  'pages.ocrGerman': 'Deutsch',
  'pages.ocrEnglish': 'Englisch',
  'pages.ocrBoth': 'Deutsch und Englisch',
  'pages.ocrModelUnavailable': 'Das Sprachmodell konnte nicht geladen werden. Bitte die Verbindung zur App prüfen.',
  'pages.ocrModelDamaged': 'Das Sprachmodell ist beschädigt und wurde nicht verwendet.',
  'pages.ocrEngineFailed': 'Die Texterkennung konnte nicht gestartet werden. Bitte versuch es noch einmal.',
  'pages.ocrTimeout': 'Die Erkennung hat zu lange gedauert und wurde beendet.',

  // Drafts (core/persistence/*)
  'pages.draftImageMissing': 'Im gespeicherten Bearbeitungsstand fehlen Bilddaten.',
  'pages.draftSourceMissing': 'Im gespeicherten Bearbeitungsstand fehlen die Quelldaten einer Seite.',
  'pages.draftPdfMissing': 'Im gespeicherten Bearbeitungsstand fehlt die PDF-Datei.',
  'pages.draftKept': 'Der Eintrag bleibt in „Zuletzt bearbeitet“.',
  'pages.draftTooNew': 'Dieser Bearbeitungsstand wurde mit einer neueren Version gespeichert. Bitte die Seite neu laden.',

  // Scanning (core/scan/*, T39.10)
  'scan.cornersCrossed': 'Die Ecken überkreuzen sich. Bitte zieh sie an die vier Ecken des Blatts.',
  'scan.straightenFailed': 'Das Bild ließ sich nicht gerade rücken. Bitte versuch es noch einmal.',
  'scan.pendingShot': 'Bitte übernimm das aktuelle Bild zuerst oder nimm es neu auf.',
  'scan.cameraLost': 'Die Kamera wurde unterbrochen, etwa durch die Bildschirmsperre. Die gescannten Seiten sind noch hier. Starte die Kamera neu oder wähle ein Foto.',
  'scan.finishFailed': 'Die gescannten Seiten konnten nicht übernommen werden. Sie sind noch hier.',
  'scan.notOpened': 'Das neue PDF wurde nicht geöffnet. Die gescannten Seiten sind noch hier.',
  'scan.redactedPage': 'Eine geschwärzte Seite wird nicht gerade gerückt, damit die Schwärzung unverändert bleibt.',
  'scan.formPage': 'Seiten mit Formularfeldern werden nicht gerade gerückt: Die Felder gingen dabei verloren.',
  'scan.pageChanged': 'Die Seite hat sich inzwischen geändert. Bitte noch einmal „Gerade rücken“ wählen.',
}
