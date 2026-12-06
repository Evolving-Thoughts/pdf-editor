# T26 – Genaues Schwärzen und alle übrigen Findings der Critique 29/40

Grundlage: `.impeccable/critique/2026-12-05T18-34-55Z__src-ui-app-tsx.md` (29/40, ein P1, vier P2, ein P3, Persona Red Flags, Minor Observations), offene Punkte in `docs/t25-critique-fixes.md`, `docs/t10-redaction.md`, `DESIGN.md`. Auftrag des Nutzers (2026-12-06), nach dem Vorschlag, Schwärzen ohne Seitenbild umzusetzen: „ja mach das. Aber plane alle anderen findings (groß und klein) auch direkt mit ein, dass sie geändert bzw. gefixt werden. Der Rest deiner vorschläge war ok so“.

Der P1 der Critique (Klick auf einen Pin verschluckt die Eingabe) ist schon in PR #27 behoben (T25.8, `comment-pin-focus-smoke`).

## Entscheidungen (2026-12-06)

1. **Schwärzen entfernt, statt ein Bild zu machen.** Wo die App jede Zeichenanweisung einer Seite versteht, entfernt sie alles unter einem Bereich aus der Seite und lässt den Rest als Vektor und Text stehen: scharf beim Zoomen, durchsuchbar, klein. Wo sie etwas nicht sicher versteht, wird diese eine Seite wie bisher ein Bild, und der Bestätigungsdialog sagt das vorher. Eine unabhängige Gegenprüfung entscheidet vor dem Anwenden. Was die App nicht versteht, bricht ab (fail closed), wie in T10 und T16.
2. **Einzeltasten-Kürzel ab Werk aus.** Kürzel mit Strg/⌘ bleiben an. Wer die Einzeltasten im Kürzel-Dialog einschaltet, sieht nach jedem Werkzeugwechsel per Taste kurz „Rechteck gewählt · Rückgängig“. Tooltips nennen die Taste nur, wenn sie auch wirkt.
3. **Klick auf einen Pin öffnet immer** (umgesetzt in T25.8). Im Popover steht zusätzlich „Neuer Kommentar daneben“: setzt einen Pin mit Abstand, ohne einen anderen zu überdecken.
4. **Folie auf schmalen Breiten (≤ 1279 px ohne Spalte, Handy): Notiz-Streifen unter der Seite** in Pin-Reihenfolge. Tipp auf eine Notiz springt zum Pin und öffnet ihn, Tipp auf einen Pin hebt seine Notiz hervor. Die Karte „Folie abheben“ erscheint erst ab dem ersten Eintrag; vorher ein kleiner leerer Zustand wie auf der Startseite.
5. **Alle übrigen Findings werden behoben**, auch die kleinen und die Reste aus T24/T25. Wo eine frühere Runde etwas „bewusst“ gelassen hat, macht dieses Paket einen konkreten Vorschlag; nur Mehrfachauswahl und eine allgemeine Hilfe bleiben draußen (wie T25).

## Grenzen

Wie T25: Kern framework-frei (ADR-004), jede Änderung über den Befehlsstapel (ADR-002) und rückgängig zu machen (das endgültige Schwärzen bleibt bewusst endgültig); keine neue Speicherung außer Bedienkomfort pro Gerät; Accessible Names nur zusammen mit den Smoke-Tests ändern; Tastatur, Screenreader und Handy bis 390 px bleiben Pflicht; neue asynchrone oder gespeicherte Zustände bekommen vorher einen ausdrücklichen Typ (Skill `implicit-state-machines`); Kernlogik testgetrieben, beim Schwärzen ausnahmslos Test zuerst. Pro Ticket: `npm test`, `npm run lint` (0 Warnungen), `npm run build`, `npm run qa:ci` grün (CHROMIUM_PATH auf Edge, nie zwei Vite-Server gleichzeitig), Screenshots 1440/1280/768/390 hell und dunkel nach `qa-artifacts/t26/`. Ein Commit pro Ticket. Nichts herunterladen; Test-PDFs werden mit pdf-lib im Repo erzeugt (`scripts/make-fixtures.mjs` bzw. ein neues `scripts/make-redaction-fixtures.mjs`).

---

## Teil A – Spec: Genaues Schwärzen

### Ziel und Versprechen

Nach dem Anwenden enthält die exportierte Datei **keine Information mehr, aus der sich Inhalt unter einem Bereich ableiten lässt**, außer dem, was ohnehin sichtbar ist: Lage und Größe des Bereichs. Das gilt für sichtbaren und unsichtbaren Text, Bilder, Zeichnungen, Anmerkungen, Formularwerte und Doppelungen des Texts an anderen Stellen der Datei. Alles außerhalb der Bereiche bleibt, wie es war: dieselben Zeichen an derselben Stelle, als Text und Vektor.

Bekannte Angriffsklasse, gegen die das gebaut wird: Wiederherstellen geschwärzter Wörter aus Glyphen-Positionen und Zeichenabständen (Bland u. a., „Story Beyond the Eye: Glyph Positions Break PDF Text Redaction“, PETS 2023) und aus Resten in der Datei (Text unter Balken, Kopien in Struktur und Metadaten).

### Begriffe

- **Bereich:** eine vorgemerkte Schwärzung (`Redaction`, Seitenpunkte, schwarz oder weiß).
- **Seitenplan:** was mit einer betroffenen Seite passiert, bevor irgendetwas angewendet wird.
- **Entfernen:** Daten verschwinden aus der Datei. Abdecken, Clipping oder eine weiße Fläche darüber zählen nie als Entfernen.
- **Gegenprüfung:** ein zweiter, unabhängiger Weg, der die fertige Seite neu öffnet und nachweist, dass unter den Bereichen nichts mehr steht.

### Zustand als Typ (vor dem Code festlegen)

```ts
type FallbackReason =
  | 'unknown-operator' | 'content-too-large' | 'type3-font' | 'font-not-cleanable'
  | 'inline-image' | 'image-filter' | 'pattern-or-shading' | 'filled-path-crossing'
  | 'shared-object' | 'annotation-appearance' | 'verification-failed'

type PagePlan =
  | { kind: 'precise'; pageId: string; removed: { glyphs: number; images: number; paths: number; annotations: number } }
  | { kind: 'raster'; pageId: string; reason: FallbackReason }

type RedactionRun =
  | { phase: 'idle' }
  | { phase: 'planning'; runId: string }                     // Worker: entfernen + Gegenprüfung als Trockenlauf
  | { phase: 'ready'; runId: string; plans: PagePlan[]; result: PreparedRedaction }
  | { phase: 'failed'; runId: string; message: string }       // nichts angewendet
```

Der Trockenlauf erzeugt das fertige Ergebnis schon vollständig (inklusive Gegenprüfung). „Jetzt endgültig schwärzen“ veröffentlicht nur dieses Ergebnis, wenn Dokument, Seiten und Bereiche seitdem gleich geblieben sind (wie heute: SHA-256 + Run-ID). Ändert sich etwas, verfällt `ready`.

### Ablauf pro betroffener Seite

1. **Zusammensetzen.** Ergänzungen, die einen Bereich berühren, werden wie heute in die Seite übernommen (`exportPageDocument`); Ergänzungen, die keinen Bereich berühren, **bleiben bearbeitbare Ergänzungen** (Verbesserung gegenüber heute, wo die ganze Seite eingebrannt wird). Formularfelder der Seite werden mit ihren Werten flach gemacht, wenn sie einen Bereich berühren; die übrigen bleiben Felder. Kommentare: wie heute (innerhalb fallen sie weg, außerhalb bleiben sie).
2. **Lesen.** Der Inhalt der Seite wird mit dem vorhandenen Lexer (`src/core/sourceText/contentTokens.ts`) und dem Textzustand aus `mixedPdf.ts` (Textmatrix, `Tc`, `Tw`, `Tz`, `TL`, `Ts`, `Tf`, Schriftbreiten über `fontReader.ts`) Anweisung für Anweisung gelesen, mit vollständigem Grafikzustand (`q`/`Q`, `cm`). Form-XObjects werden rekursiv gelesen.
3. **Entscheiden, was weg muss** (rein geometrisch, unabhängig von Sichtbarkeit):
   - **Glyphen:** jede Glyphe, deren Box (Vorschub × Schrift-Ascent/Descent, nicht nur Tinte) einen Bereich berührt – egal ob Render-Modus 3 (unsichtbar, OCR-Schicht), weiß, außerhalb eines Clips, unter einem Bild oder in einer ausgeblendeten optionalen Ebene. Eine berührte Glyphe fällt ganz weg (wie das Einrasten auf Wörter).
   - **Bilder (Image-XObjects):** Pixel unter dem Bereich werden auf die Füllfarbe gesetzt, das Bild neu kodiert (Flate); `SMask`/`Mask` ebenso. Unterstützt: Flate, DCT (wird dekodiert und als Flate neu geschrieben), DeviceGray/RGB/CMYK, Indexed, 1–8 Bit. Andere Filter (JBIG2, JPX, CCITT) → Rückfall `image-filter`.
   - **Inline-Bilder (`BI … EI`)** → Rückfall `inline-image` (selten, Lexer liest sie heute nicht).
   - **Pfade:** Linien und Kurven, die einen Bereich berühren, werden geometrisch geschnitten: gerade Segmente exakt, Kurven per Unterteilung (de Casteljau) bis unter 0,05 pt; Teile im Bereich fallen weg, der Rest bleibt mit neuem `m`. Gefüllte Rechtecke (`re`) werden exakt in bis zu vier Rechtecke zerlegt. Andere gefüllte Pfade, die die Bereichsgrenze kreuzen → Rückfall `filled-path-crossing`; ganz im Bereich liegende fallen ganz weg.
   - **Muster und Schattierungen** (`sh`, Pattern-Farbräume) im Bereich → Rückfall `pattern-or-shading`.
   - **Anmerkungen**, deren `Rect` einen Bereich berührt, fallen ganz weg (Links, Notizen, Stempel, Widgets nach dem Flachmachen). Anmerkungen außerhalb bleiben; ihr `Contents` wird nicht verändert.
   - **Markierter Inhalt:** `ActualText`, `Alt`, `E` und `Lang` in `BDC`-Eigenschaften und im Strukturbaum, die zu entferntem Inhalt gehören, werden gelöscht (der Tag selbst bleibt, damit die Lesereihenfolge stimmt).
4. **Schreiben.** Entfernte Glyphen werden im `TJ`/`Tj` durch eine Zahl ersetzt, die genau ihren Vorschub einschließlich `Tc`/`Tw`/Kerning ausgleicht, damit die übrigen Zeichen auf ihrer Stelle bleiben. Mehrere entfernte Glyphen werden zu **einer** Zahl zusammengefasst (keine Einzelabstände pro Zeichen übrig). `'` und `"` werden in gleichwertige Anweisungen ohne den Text umgeschrieben (Vorbild: `mixedPdf.ts` „Operators that a replaced ' or " show still has to perform“). Geteilte Objekte (Form-XObject oder Bild, das auch eine andere Seite nutzt) werden für diese Seite kopiert (copy-on-write), nie an der Quelle geändert. Die Seite wird in eine frische Quelle geschrieben (wie `writeRasterSource`, neu `writeVectorSource`), dann gilt die bestehende sichere Zusammensetzung (`sanitizeRedactedSource`: ungenutzte Ressourcen, Metadaten, Aktionen, Navigation weg).
5. **Schriften säubern.** Eingebettete Schriften enthalten die Umrisse aller Zeichen, die die Seite verwendet. Bleibt ein Zeichencode nach dem Entfernen **nirgends mehr** in Gebrauch, verrät seine Umrisslinie, dass dieses Zeichen im geschwärzten Text vorkam (z. B. die einzige „7“ einer Seite). Daher: für jede betroffene Schrift die nicht mehr benutzten Codes bestimmen; bei TrueType (`glyf`/`loca`) ihre Umrisse leeren und den `ToUnicode`-Eintrag entfernen; die Schrift wird für diese Seite kopiert, wenn andere Seiten sie mitbenutzen. CFF/Type1-Schriften mit verwaisten Codes → Rückfall `font-not-cleanable` (bis eine spätere Runde CFF schreiben kann). Type3-Schriften → Rückfall `type3-font`.
6. **Gegenprüfung** (unabhängig vom Entferner, eigener Code-Pfad), alles auf der fertig zusammengesetzten Datei:
   - pdf.js liest die Seite neu: kein Textelement (auch unsichtbares) mit einer Zeichenbox im Bereich.
   - Ein eigener, einfacher Mal-Zähler geht alle Anweisungen durch und meldet jede Glyphe, jedes Bild und jeden Pfadabschnitt mit Box im Bereich; erlaubt ist nur die Füllung selbst und Bildpixel in Füllfarbe (werden dekodiert und geprüft).
   - **Kanarienprüfung:** Jede vor dem Entfernen ausgelesene Zeichenfolge unter den Bereichen (Unicode und Rohcodes, ab 3 Zeichen; Zahlengruppen auch ohne Leerzeichen) darf in keinem dekomprimierten Objekt der Ausgabedatei vorkommen (Inhalte, Strukturbaum, Lesezeichen-Titel, Metadaten, Anmerkungen, Formularwerte, eingebettete Vorschaubilder `/Thumb` müssen ohnehin fehlen).
   - Schlägt etwas fehl, wird diese Seite mit Grund `verification-failed` gerastert und das Ganze erneut geprüft. Schlägt auch das fehl, wird nichts angewendet.
7. **Größe:** Ergebnis wird mitgeführt (Bytes vorher/nachher pro Seite) und im Dialog nicht gezeigt, nur im Test geprüft.

### Bedienung

- **Bestätigungsdialog** startet den Trockenlauf beim Öffnen („Wird geprüft …“ mit Fortschritt; „Jetzt endgültig schwärzen“ erst danach aktiv; Startfokus bleibt „Abbrechen“). Ergebnis in einem Satz pro Fall, z. B. „3 Seiten werden genau geschwärzt. Text und Bilder daneben bleiben erhalten.“ und, wenn es Rückfälle gibt: „Seite 4 wird zum Bild: Sie enthält eine Schrift, die die App nicht sicher bereinigen kann. Text auf dieser Seite ist danach nicht mehr markier- oder durchsuchbar.“ Pro Grund ein Alltagssatz (Tabelle im Code neben `FallbackReason`, Test, dass jeder Grund einen Satz hat).
- **„Was passiert genau?“** erklärt in drei Punkten: was entfernt wird (auch Unsichtbares), dass die Lage des Balkens sichtbar bleibt, dass eine Gegenprüfung lief.
- **Export-Prüfung** (T24/T25) nutzt dieselbe Gegenprüfung; die Zeile „Seite n wurde zum Bild“ erscheint nur bei Rückfall-Seiten.
- **Weiß-Füllung** erzeugt wie heute ein leeres Textfeld an der Stelle.
- **Folie/Panel:** geschwärzte Seiten zeigen im Panel „genau geschwärzt“ bzw. „als Bild geschwärzt“; das Schloss an der Seitenvorschau bekommt einen Tooltip und ein Wort (siehe T26.12).
- **Rückgängig:** Bis zum Bestätigen ist alles rückgängig zu machen; das Anwenden selbst bleibt ein einzelner, rückgängig zu machender Schritt im Editor (wie heute), der Export ist endgültig.

### Testfälle (Test zuerst, im Repo erzeugt)

Jeder Fall wird mit pdf-lib als Fixture erzeugt und in drei Ebenen geprüft: Unit (Entferner), Gegenprüfung (muss den Fehler des **ungeschützten** Stands finden – jeder Fall braucht einen negativen Test, bei dem die Gegenprüfung ein absichtlich übrig gelassenes Zeichen/Pixel meldet) und Smoke im Browser.

| # | Fixture | Erwartung |
|---|---|---|
| R1 | Helvetica, Wort mitten in der Zeile (`Tj`) | Wort weg, Nachbarwörter auf 0,01 pt gleich, Seite bleibt Vektor, Text daneben per pdf.js lesbar |
| R2 | `TJ` mit Kerning-Zahlen, Bereich über drei Glyphen | eine Ausgleichszahl statt drei, keine Einzelabstände übrig |
| R3 | `Tc`, `Tw`, `Tz` 80 %, `Ts` hochgestellt | Positionen der übrigen Zeichen exakt |
| R4 | gedrehte Textmatrix 30°; Seite mit `/Rotate 90` | Glyphenboxen gedreht richtig, Wort weg |
| R5 | Type0/Identity-H, Teilschrift mit `ToUnicode` | Zweibyte-Codes korrekt entfernt |
| R6 | Schrift ohne `ToUnicode` | Entfernen nach Lage funktioniert; Kanarienprüfung über Rohcodes |
| R7 | Type3-Schrift | Rückfall `type3-font`, Seite Bild, Dialog sagt es |
| R8 | gescannte Seite (Bild) mit unsichtbarer OCR-Schicht (Tr 3) | Pixel im Bereich in Füllfarbe, OCR-Text im Bereich weg, OCR-Text daneben durchsuchbar |
| R9 | weißer Text auf weiß; Text außerhalb eines Clips; Text unter einem deckenden Bild; Text in ausgeblendeter optionaler Ebene | alles im Bereich entfernt |
| R10 | Form-XObject mit Text, nur auf dieser Seite | rekursiv bereinigt |
| R11 | Form-XObject/Bild auch auf einer anderen Seite | Kopie für diese Seite; andere Seite byte-gleich |
| R12 | Inline-Bild im Bereich | Rückfall `inline-image` |
| R13 | Bilder Flate RGB, DCT Gray, CMYK, Indexed, mit SMask | Pixel im Bereich = Füllfarbe, außerhalb unverändert (Flate verlustfrei, DCT nur einmal dekodiert) |
| R14 | JBIG2/JPX-Bild im Bereich | Rückfall `image-filter` |
| R15 | Unterschrift als Vektorpfade (Kurven) quer durch den Bereich | Pfadteile im Bereich weg, außerhalb unverändert (Abweichung < 0,05 pt) |
| R16 | Tabelle: Linien und gefüllte `re`-Zellen, die den Bereich kreuzen | Linien geschnitten, Rechtecke zerlegt; gefüllter Freiformpfad über die Grenze → Rückfall |
| R17 | Muster/Schattierung im Bereich | Rückfall `pattern-or-shading` |
| R18 | Link-Anmerkung, Notiz-Anmerkung, Formularfeld mit Wert im Bereich | entfernt bzw. flach gemacht und entfernt; Felder außerhalb bleiben Felder |
| R19 | getaggtes PDF mit `ActualText` und Figur-`Alt` im Bereich | Attribute weg, Tags und Reihenfolge bleiben |
| R20 | Lesezeichen-Titel und Dokument-Info enthalten den geschwärzten Text | Kanarienprüfung schlägt an → Titel/Metadaten werden geleert (sichere Zusammensetzung) |
| R21 | Seite mit eingebettetem Vorschaubild `/Thumb` | Vorschaubild fehlt in der Ausgabe |
| R22 | einzige „7“ der Seite im Bereich (TrueType) | Umriss von „7“ leer, `ToUnicode` ohne „7“; dieselbe Schrift auf einer anderen Seite unverändert |
| R23 | dasselbe mit CFF-Schrift | Rückfall `font-not-cleanable` |
| R24 | Inhaltsstrom > 512 KB; unbekannter Operator | Rückfall `content-too-large` / `unknown-operator` |
| R25 | Ergänzungen: Textfeld im Bereich, Unterschrift außerhalb | Textfeld eingebrannt und entfernt, Unterschrift bleibt bearbeitbare Ergänzung |
| R26 | Größe: Textseite mit drei Bereichen | Ausgabe < 10 % der heutigen Rasterseite; Zoom 400 % scharf (Screenshot-Vergleich) |
| R27 | IBAN aus der Critique, „Alle Treffer schwärzen“ über 2 Seiten | beide Seiten genau, Suche findet die IBAN nicht mehr, übriger Text durchsuchbar |
| R28 | Dokument ändert sich während des Trockenlaufs | `ready` verfällt, nichts angewendet |

Smokes: `redaction-smoke` und `redaction-geometry-smoke` laufen weiter (Rückfall-Pfad); neu `precise-redaction-smoke` (R1, R8, R15, R27 im Browser: Dialogtext, Anwenden, Export, pdf.js-Prüfung der Datei, Suche danach). `scripts/verify-*.py` bekommt eine Prüfung mit einer zweiten Bibliothek, falls lokal vorhanden (sonst übersprungen, nicht heruntergeladen).

### Was dieses Paket bewusst nicht verspricht

- Eine unabhängige Sicherheitsprüfung durch Dritte (wie T10: Tests und Review, kein Audit).
- Lage und Größe des Balkens bleiben sichtbar und damit die ungefähre Länge des entfernten Worts (beim Bild ebenso).
- Originaldatei, Entwürfe und Verlauf auf dem Gerät enthalten weiter alles (wie heute, im Dialog gesagt).

---

## Teil B – Tickets

### T26.1 [Schwärzen] Gegenprüfung und Fixtures zuerst (`/impeccable harden`)
- `scripts/make-redaction-fixtures.mjs` erzeugt R1–R28.
- Kern `src/core/redaction/verify.ts`: Mal-Zähler, Bildpixel-Prüfung, Kanarienprüfung; arbeitet nur auf der Ausgabedatei. Tests: jeder Fixture-Fall mit absichtlich übrig gelassenem Rest muss gemeldet werden; die heutige Rasterausgabe muss bestehen.
- Kurzes ADR in `docs/` (Ablage wie die bestehenden ADR-Verweise): „Schwärzen entfernt Inhalte, Bild nur als Rückfall“, mit Begründung und Grenzen.

### T26.2 [Schwärzen] Seitenplan, Text und Schriften (`/impeccable harden`)
- Typen aus Teil A; Leser mit Grafik- und Textzustand (Wiederverwendung `contentTokens`, `mixedPdf`, `fontReader`); Glyphen entfernen mit Ausgleichszahl; `'`/`"`; Form-XObjects rekursiv; copy-on-write.
- Schriften säubern (TrueType), Rückfälle `type3-font`, `font-not-cleanable`, `unknown-operator`, `content-too-large`.
- Tests R1–R7, R9–R11, R19, R22–R24.

### T26.3 [Schwärzen] Bilder, Pfade, Anmerkungen, Struktur (`/impeccable harden`)
- Bildpixel (Flate/DCT, Farbräume, Masken), Pfade schneiden, `re` zerlegen, Anmerkungen, `ActualText`/`Alt`, `/Thumb`, Lesezeichen/Metadaten über Kanarienprüfung.
- Tests R8, R12–R18, R20, R21.

### T26.4 [Schwärzen] Einbau, Dialog, Export (`/impeccable clarify`)
- `RedactionRun` im Worker; `prepareRedaction` wählt pro Seite genau oder Bild; `writeVectorSource`; Ergänzungen außerhalb bleiben bearbeitbar (R25).
- Bestätigungsdialog mit Trockenlauf und Sätzen pro Grund; „Was passiert genau?“; Export-Prüfung; Panel „genau/als Bild geschwärzt“.
- Tests R25–R28; `precise-redaction-smoke`; `docs/t10-redaction.md` um den neuen Weg ergänzen.

### T26.5 Einzeltasten-Kürzel ab Werk aus (`/impeccable harden`)
- Standard `pdf-editor.singleKeyShortcuts` = aus (vorhandene Speicherung pro Gerät: wer sie bewusst eingeschaltet hat, behält sie). Strg/⌘-Kürzel unverändert.
- Eingeschaltet: Hinweis „Rechteck gewählt · Rückgängig“ (≈ 4 s, `aria-live="polite"`, Rückgängig stellt das vorige Werkzeug her); Einzeltasten wirken nicht, solange gerade ein Textfeld, Kommentar oder Dialog den Fokus erwartet (z. B. direkt nach dem Setzen).
- Kürzel deutsch merkbar prüfen (A Stempel, Y Symbol, F Stift, D Radierer, C Text erkennen): neue Belegung vorschlagen, im Kürzel-Dialog und in Tooltips; nur zusammen mit den Smokes ändern. Tooltips zeigen die Taste nur, wenn Einzeltasten an sind.
- Smokes: `keyboard-place-smoke`, `toolbar-smoke`, `focus-smoke` angepasst; neuer Schritt „Tippen nach Seitenklick wechselt kein Werkzeug“.

### T26.6 Kommentare: „Neu daneben“, nahe Pins, Hervorhebung (`/impeccable layout`)
- Popover-Knopf „Neuer Kommentar daneben“ (setzt einen Pin rechts unten mit Abstand, der keinen anderen Pin berührt; Kern-Funktion mit Test).
- Pins überlagern sich nie (Pin 3 über Pin 2): beim Setzen und Verschieben um die Pin-Größe ausweichen, Nummern bleiben lesbar.
- Hover/Fokus auf einen Pin hebt seine Notiz in der Spalte hervor und umgekehrt.
- Pins verdecken keine Wörter mehr, wo daneben Platz ist (Ankerpunkt bleibt, Pin rückt an den Wortrand).

### T26.7 Folie auf schmalen Breiten (`/impeccable adapt`)
- Notiz-Streifen unter jeder Seite ohne Spalte (768 + Panel, 1280 + Panel wenn die Spalte < 120 px wäre, Handy): Nummer, erste Zeile, Tipp öffnet den Pin; Pin hebt die Notiz hervor.
- Folien-Karte „Folie abheben“ erst ab dem ersten Eintrag; leerer Zustand mit Mini-Grafik.
- `.foil-remove` auf Touch 44 px (`touch-targets-smoke` erweitert).
- 1280 + Panel: Panel schiebt die Seite nicht mehr um 120 px; Randnotizen nicht mehr zweizeilig abgeschnitten (97×40) – Spalte zu schmal → Streifen.
- Sehr viele Notizen laufen nicht über den Seitenabstand (Spalte scrollt mit oder wechselt zum Streifen).

### T26.8 Nichts mehr auf dem Text: Etikett, Suchfenster, Vorschau (`/impeccable layout`)
- Etikett „Endet mitten im Wort“ einer vorgemerkten Schwärzung über `placeChips` (Spalte, freies Papier, sonst Randstrich), nie auf einer Zeile.
- Suchfenster: bei 1280/1440 nicht über der Notiz-Spalte; bei 768 und 390 unten angedockt (eine Zeile, Treffer-Navigation), deckt keine Zeile mit dem aktuellen Treffer ab.
- Hover-Vorschau ohne Spalte neben statt über den Zeilen (768 + Panel); Hover-Hinweise in „Text ändern“ ohne Spalte ebenso.
- `margin-notes-smoke` um Etikett, Suchfenster und Vorschau erweitert (Überlappung mit Textboxen = 0).

### T26.9 „Text ändern“ ohne Seitensprung (`/impeccable layout`)
- `useSteadyContent` auch für den Kopf von „Text ändern“ (Öffnen: 0 px statt +89/+92/+36), beim Beenden Ausgangslage genau wiederherstellen (0 statt −12 px).
- Fragment-Meldung verschwindet nicht schon beim Öffnen derselben Textstelle.
- `bars-layout-smoke` misst den Versatz beim Öffnen und Beenden auf allen vier Breiten.

### T26.10 Handy-Textleiste und Fokus (`/impeccable adapt`)
- Textleiste bei 390 einzeilig als Sheet über der Tab-Leiste (Schrift als Kurzwahl, Mülleimer in derselben Zeile), verdeckt keinen Absatz.
- B/I/U und alle Leistenknöpfe behalten den Fokus im Feld (`pointerdown` ohne Fokuswechsel), Tastatur bleibt offen.
- Feste Bedienfläche am Handy von 221 auf ≤ 160 px von 844 senken (Kopf und Tab-Leiste prüfen).
- Gedrehte Textfelder: Griffe nicht immer daneben, sondern wie ungedrehte frei platziert; Drehgriff nicht auf einer Formularlinie.
- Sehr kurze Zeilen („Name:“) und Überschriften im dichten Text auf Touch mit 44-px-Trefferfläche, die in freies Papier wächst statt in Nachbarabsätze.

### T26.11 Dateiname erkennbar (`/impeccable clarify`)
- 1280–1439: Anfang opfern, letztes Wort behalten („…Wohnung Garten.pdf“); „.pdf“ nur im Tooltip, wenn es eng wird; kein „….pdf“.
- Schloss am Knopf „Text ändern“ kürzt den Dateiknopf nicht mehr (eigener Platz oder Symbol am Knopf ohne Breitenzuwachs).
- Bereinigung: keine doppelten Bindestriche, keine Bindestriche vor/nach Leerzeichen („Mietvertrag- Weber-Hoffmann -final--.pdf“ → „Mietvertrag Weber-Hoffmann final.pdf“); Hinweis schon beim Tippen, nicht erst beim Verlassen.

### T26.12 Wiedererkennen: Tooltips, Schloss, Zuletzt-Platz (`/impeccable clarify`)
- Eigene Tooltips statt nur `title`: bei Hover und Tastaturfokus, auf Touch per langem Druck; `aria-describedby`; Tasten-`kbd` auch unter 1600 px, wenn Einzeltasten an sind.
- Schloss an Seitenvorschau und Knopf: Tooltip „Diese Seite ist geschwärzt …“ und Wort in der Seitenleiste.
- Zuletzt-Platz bekommt ein Wort („Zuletzt: Rechteck“).
- Mehr-Menü von 13 Einträgen gruppieren (Datei · Seiten · Ansicht), Trenner und Überschriften; nichts entfernen.

### T26.13 Kleine Punkte (`/impeccable polish`)
- Schalter-Schiene „aus“ ≥ 3:1 (WCAG 1.4.11), hell und dunkel; Token in DESIGN.md.
- Einrasten nimmt nicht mehr das Wort vor dem Rahmenstart mit (Startkante rastet nach innen, wenn das Wort weniger als zur Hälfte berührt ist; Test mit „Vermieterin:“); IBAN-Gruppe endet an der Gruppe, nicht am Zeilenende, wenn danach Text folgt.
- Eine Wortwahl für die Schnitt-Warnung überall („Schneidet ein Wort an“ am Bereich, im Dialog und im Export).
- Desktop: nach „Folie abheben“ Fokus auf das Banner „Folie wieder auflegen“; „Mehr“ beim Abheben nicht bedienbar.
- Neues Textfeld sitzt auf der Grundlinie des Labels (≈ 4 px tiefer).
- Zoom nach „Breite“ und zurück wieder 100 %, nicht 86 %.
- Export-Dialog: höchstens drei Entscheidungen gleichzeitig sichtbar (Rest unter „Weitere Einstellungen“).
- Silbengetrennte Wörter („Miet-/vertrag“) gelten beim Einrasten und in „Nur ganze Wörter“ als ein Wort.
- Formleiste bei 1440 ohne Panel in derselben schmalen Form wie mit Panel.

### T26.14 Reste aus T24/T25 (`/impeccable harden`)
- Enter-Setzen übernimmt die Größe wie das Klick-Setzen (`surroundingFontSize`).
- Schriftart neuer Textfelder: nächstliegende der drei Ergänzungsschriften aus der umgebenden Schrift (Serif/Mono/Sans wie bei der Weiß-Füllung), änderbar.
- Filter im Folien-Panel nach Art (Text, Unterschrift, Form, Schwärzung, Kommentar).
- Absatz-Zoom mit kurzer Animation (Tokens aus DESIGN.md, reduzierte Bewegung: ohne Zoomfahrt).
- Ältere Entwürfe ohne `DocumentPage.cut` werden beim Laden ergänzt (Migration mit Test).
- Tiefe technische Fehlertexte der Preflight-Prüfung in Alltagssprache mit „Mehr dazu“.
- Wiederhergestellter Entwurf mit nur Drehen/Löschen gilt als bearbeitet.

### T26.15 Abschluss
- Critique (Impeccable, Agenten A und B) gegen den neuen Stand; DESIGN.md (Tokens, Tooltip-Komponente, Streifen); Ergebnis und offene Punkte hier.

## Reihenfolge und Abhängigkeiten

T26.1 → T26.2 → T26.3 → T26.4 nacheinander (gleiche Dateien, Sicherheit). T26.5–T26.14 sind voneinander weitgehend unabhängig und berühren das Schwärzen nicht, mit zwei Ausnahmen: T26.8 (Etikett) und T26.13 (Einrasten, Wortwahl) nach T26.4. Alles auf einem neuen Branch nach dem Merge von PR #27.
