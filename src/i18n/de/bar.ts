// The bar: file menu, tasks, „Mehr“, search, zoom, history and export. Hints may hold `{wide|phone}` (see core/help wordHelp).

const place = (what: string) => `Ist das Werkzeug an, setzt Enter ${what} in die Mitte der sichtbaren Seite.`

export const tools = {
  text: { label: 'Ausfüllen', hint: 'Text auf die Seite schreiben, zum Beispiel in ein Formularfeld', place: place('ein Textfeld') },
  sign: { label: 'Unterschreiben', short: 'Signieren', hint: 'Unterschrift zeichnen oder tippen, merken und auf die Seite setzen', place: 'Ist eine Unterschrift bereit, setzt Enter sie in die Mitte der sichtbaren Seite.' },
  comment: { label: 'Kommentieren', short: 'Notiz', hint: '{Klick|Tipp} auf die Seite setzt eine Notiz', place: place('eine Notiz') },
  sourceText: { label: 'Text ändern', hint: 'Vorhandenen Text in derselben Schrift ändern' },
  rect: { label: 'Rechteck', hint: 'Rechteck aufziehen', place: place('ein Rechteck') },
  ellipse: { label: 'Ellipse', hint: 'Ellipse aufziehen', place: place('eine Ellipse') },
  line: { label: 'Linie', hint: 'Linie ziehen', place: place('eine Linie') },
  arrow: { label: 'Pfeil', hint: 'Pfeil ziehen', place: place('einen Pfeil') },
  image: { label: 'Bild einfügen', hint: 'PNG- oder JPG-Bild einfügen{ · auch per Drag & Drop|}' },
  symbol: { label: 'Symbol', hint: 'Häkchen oder anderes Symbol per {Klick|Tipp} setzen', place: place('das Symbol') },
  stamp: { label: 'Stempel', hint: 'Stempel auswählen und per {Klick|Tipp} setzen', place: place('den Stempel') },
  field: { label: 'Formularfeld', hint: 'Textfeld oder Ankreuzfeld aufziehen, verschieben und benennen; Vorschläge prüfen' },
  marker: { label: 'Markieren', hint: 'Textmarker über Text ziehen', place: place('eine Markierung') },
  pen: { label: 'Stift', hint: 'Frei zeichnen, mit dem Finger oder der Maus' },
  eraser: { label: 'Radierer', hint: 'Freihandstriche wegradieren' },
  redact: { label: 'Schwärzen', hint: 'Bereiche zum Schwärzen vormerken', place: place('einen Schwärzungsbereich') },
  table: { label: 'Tabelle exportieren', hint: 'Tabelle von einer Seite als XLSX oder ODS speichern' },
  ocr: { label: 'Text erkennen', hint: 'Text in gescannten Seiten erkennen (OCR)' },
  help: { label: 'Hilfe', hint: 'Kurze Anleitungen zu jeder Aufgabe, vom Ausfüllen bis zum Exportieren, mit Suche' },
}

export const shapeTools = {
  rect: 'Rechteck',
  ellipse: 'Ellipse',
  line: 'Linie',
  arrow: 'Pfeil',
  marker: 'Textmarker',
}

export const moreGroups = {
  shapes: 'Formen',
  insert: 'Einfügen',
  draw: 'Zeichnen',
  content: 'Seiteninhalt',
  help: 'Hilfe',
}

export const bar = {
  help: 'Hilfe',
  helpTip: 'Kurze Anleitungen, mit Suche',
  search: 'Suchen',
  searchTip: 'Im Dokument suchen (Strg/⌘+F)',
  history: 'Verlauf',
  undo: 'Rückgängig',
  undoTip: 'Rückgängig (Strg+Z)',
  redo: 'Wiederholen',
  redoTip: 'Wiederholen (Strg+Y)',
  foilCount: (edits: string) => `Auf der Folie: ${edits}`,
  foilWord: 'Folie · ',
  zoom: 'Zoom',
  zoomOut: 'Verkleinern',
  zoomIn: 'Vergrößern',
  fitWidth: 'An Breite anpassen',
  fitWidthShort: 'Breite',
  recentNamed: (name: string) => `Zuletzt: ${name}`,
  recentTip: (hint: string) => `${hint} · zuletzt aus „Mehr“`,
  recentWord: 'Zuletzt',
  closePages: 'Seitenverwaltung schließen',
  tools: 'Werkzeuge',
  task: 'Aufgabe',
  export: 'Exportieren',
  sign: 'Unterschreiben',
  signSaved: 'Gespeicherte Unterschrift setzen',
  signNew: 'Neue Unterschrift',
  signDelete: 'Gespeicherte Unterschrift löschen …',
  more: 'Mehr',
  moreTools: 'Weitere Werkzeuge',
  moreTip: 'Weitere Werkzeuge: Formen, Stift, Schwärzen, Tabelle und mehr',
  moreTipKeys: 'Weitere Werkzeuge: Formen, Stift, Schwärzen, Tabelle und mehr, jedes mit eigener Taste',
  file: 'Datei',
}

export const fileMenu = {
  open: 'PDF öffnen …',
  scan: 'Scannen …',
  scanDetail: 'Papier mit der Kamera aufnehmen, gerade rücken und als Seiten einfügen.',
  drafts: 'Zuletzt bearbeitet …',
  saving: 'Wird gespeichert …',
  save: 'Jetzt speichern',
  saveDetail: 'Geschieht auch automatisch und bleibt auf diesem Gerät. Die PDF-Datei entsteht erst beim Exportieren.',
  saveKeys: 'Strg+S',
  pages: 'Seiten verwalten',
  info: 'Dokumentinfo …',
  labels: 'Seitenzahlen, Kopf- und Fußzeile …',
  watermark: 'Wasserzeichen …',
  shortcuts: 'Tastenkürzel …',
  highlightFields: 'Felder hervorheben',
  highlightFieldsDetail: 'Füllbare Felder des PDFs farbig hinterlegen',
}
