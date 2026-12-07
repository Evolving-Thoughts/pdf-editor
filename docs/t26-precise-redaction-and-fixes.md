# T26 – Genaues Schwärzen und alle übrigen Findings der Critique 29/40

Grundlage: `.impeccable/critique/2026-12-05T18-34-55Z__src-ui-app-tsx.md` (29/40, ein P1, vier P2, ein P3, Persona Red Flags, Minor Observations), offene Punkte in `docs/t25-critique-fixes.md`, `docs/t10-redaction.md`, `DESIGN.md`. Auftrag des Nutzers (2026-12-06), nach dem Vorschlag, Schwärzen ohne Seitenbild umzusetzen: „ja mach das. Aber plane alle anderen findings (groß und klein) auch direkt mit ein, dass sie geändert bzw. gefixt werden. Der Rest deiner vorschläge war ok so“.

Der P1 der Critique (Klick auf einen Pin verschluckt die Eingabe) ist schon in PR #27 behoben (T25.8, `comment-pin-focus-smoke`).

Nachtrag des Nutzers (2026-12-06), zum Leeren verwaister Zeichen in eingebetteten Schriften: „Also wäre mir es schon lieber wenn es geleert wird in allen fällen (wenn das zeichen nur in den geschwärzten stellen vorkommt), weil es meiner meinung nach die cleanste lösung wäre. Mehrfachauswahl und allgemeine hilfe auch einplanen und mit einbauen. Das ganze kann ins redesign mit rein.“

## Entscheidungen (2026-12-06)

1. **Schwärzen entfernt, statt ein Bild zu machen.** Wo die App jede Zeichenanweisung einer Seite versteht, entfernt sie alles unter einem Bereich aus der Seite und lässt den Rest als Vektor und Text stehen: scharf beim Zoomen, durchsuchbar, klein. Wo sie etwas nicht sicher versteht, wird diese eine Seite wie bisher ein Bild, und der Bestätigungsdialog sagt das vorher. Eine unabhängige Gegenprüfung entscheidet vor dem Anwenden. Was die App nicht versteht, bricht ab (fail closed), wie in T10 und T16.
2. **Einzeltasten-Kürzel ab Werk aus.** Kürzel mit Strg/⌘ bleiben an. Wer die Einzeltasten im Kürzel-Dialog einschaltet, sieht nach jedem Werkzeugwechsel per Taste kurz „Rechteck gewählt · Rückgängig“. Tooltips nennen die Taste nur, wenn sie auch wirkt.
3. **Klick auf einen Pin öffnet immer** (umgesetzt in T25.8). Im Popover steht zusätzlich „Neuer Kommentar daneben“: setzt einen Pin mit Abstand, ohne einen anderen zu überdecken.
4. **Folie auf schmalen Breiten (≤ 1279 px ohne Spalte, Handy): Notiz-Streifen unter der Seite** in Pin-Reihenfolge. Tipp auf eine Notiz springt zum Pin und öffnet ihn, Tipp auf einen Pin hebt seine Notiz hervor. Die Karte „Folie abheben“ erscheint erst ab dem ersten Eintrag; vorher ein kleiner leerer Zustand wie auf der Startseite.
5. **Alle übrigen Findings werden behoben**, auch die kleinen und die Reste aus T24/T25. Wo eine frühere Runde etwas „bewusst“ gelassen hat, macht dieses Paket einen konkreten Vorschlag.
6. **Verwaiste Zeichen werden in jeder Schrift geleert**, dokumentweit und in allen Fällen – auch wenn eine Seite aufs Bild zurückfällt. Kommt ein Zeichen nach dem Schwärzen nirgends mehr im Dokument vor, ist sein Umriss leer und seine Zuordnung zu Unicode weg. Das gilt für TrueType, CFF, Type1 und Type3. Gibt es dafür keinen Rückfall aufs Bild: Kann eine Schrift nicht gesäubert werden, wird nichts angewendet (fail closed).
7. **Mehrfachauswahl und eine allgemeine Hilfe kommen dazu** (T26.16, T26.17); sie waren in T25 ausgeklammert.
8. **Alles landet im Redesign-Branch** `claude/t21-redesign-620588` und damit in PR #27.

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
  | 'unknown-operator' | 'content-too-large' | 'type3-geometry'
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
   - **Inline-Bilder (`BI … EI`)** → Rückfall `inline-image`, wenn sie im Bereich liegen. Seit T26.4b liest der Lexer ihr Ende sicher (`inlineImage`); ein Inline-Bild außerhalb hält das genaue Schwärzen nicht mehr auf.
   - **Pfade:** Linien und Kurven, die einen Bereich berühren, werden geometrisch geschnitten: gerade Segmente exakt, Kurven per Unterteilung (de Casteljau) bis unter 0,05 pt; Teile im Bereich fallen weg, der Rest bleibt mit neuem `m`. Gefüllte Rechtecke (`re`) werden exakt in bis zu vier Rechtecke zerlegt. Andere gefüllte Pfade, die die Bereichsgrenze kreuzen → Rückfall `filled-path-crossing`; ganz im Bereich liegende fallen ganz weg.
   - **Muster und Schattierungen** (`sh`, Pattern-Farbräume) im Bereich → Rückfall `pattern-or-shading`.
   - **Anmerkungen**, deren `Rect` einen Bereich berührt, fallen ganz weg (Links, Notizen, Stempel, Widgets nach dem Flachmachen). Anmerkungen außerhalb bleiben; ihr `Contents` wird nicht verändert.
   - **Markierter Inhalt:** `ActualText`, `Alt`, `E` und `Lang` in `BDC`-Eigenschaften und im Strukturbaum, die zu entferntem Inhalt gehören, werden gelöscht (der Tag selbst bleibt, damit die Lesereihenfolge stimmt).
4. **Schreiben.** Entfernte Glyphen werden im `TJ`/`Tj` durch eine Zahl ersetzt, die genau ihren Vorschub einschließlich `Tc`/`Tw`/Kerning ausgleicht, damit die übrigen Zeichen auf ihrer Stelle bleiben. Mehrere entfernte Glyphen werden zu **einer** Zahl zusammengefasst (keine Einzelabstände pro Zeichen übrig). Seit T26.4b steht die Zahl nur, wenn späterer Text derselben Textstrecke von der Lage abhängt; am Ende einer Strecke (vor `Td`, `Tm`, `T*`, `'`, `"`, `ET`) entfällt sie, sonst verriete sie die entfernte Breite. `'` und `"` werden in gleichwertige Anweisungen ohne den Text umgeschrieben (Vorbild: `mixedPdf.ts` „Operators that a replaced ' or " show still has to perform“). Geteilte Objekte (Form-XObject oder Bild, das auch eine andere Seite nutzt) werden kopiert (copy-on-write), nie an der Quelle geändert; seit T26.4b zeigen alle Zeichnungen des Objekts dieselbe letzte Kopie, damit das Original nicht für eine andere Stelle in der Datei bleibt. Die Seite wird in eine frische Quelle geschrieben (wie `writeRasterSource`, neu `writeVectorSource`), dann gilt die bestehende sichere Zusammensetzung (`sanitizeRedactedSource`: ungenutzte Ressourcen, Metadaten, Aktionen, Navigation weg).
5. **Schriften säubern (dokumentweit, alle Schriftformate).** Eingebettete Schriften enthalten die Umrisse aller Zeichen, die das Dokument verwendet, und werden oft von allen Seiten geteilt. Bleibt ein Zeichen nach dem Entfernen **nirgends mehr im ganzen Dokument** in Gebrauch, verrät sein Umriss, dass es im geschwärzten Text vorkam (z. B. die einzige „7“ in der IBAN). Das gilt genauso, wenn die geschwärzte Seite zum Bild wird: die anderen Seiten teilen die Schrift weiter. Daher nach dem Entfernen (und nach jedem Rückfall aufs Bild):
   - **Verwaiste Zeichen bestimmen:** für jede Schrift im Ausgabedokument (Seiteninhalte, Form-XObjects, Anmerkungs-Erscheinungen, Formular-Standardschriften `DR`) die Menge der noch benutzten Codes bzw. Glyph-IDs; alles, was die Schrift sonst enthält und vorher unter einem Bereich benutzt wurde, ist verwaist. Zeichen, die schon vorher nirgends benutzt waren, werden ebenfalls geleert (sie verraten nichts über die Schwärzung, aber eine kleinere, sauberere Schrift schadet nicht und macht die Regel einfach: **eine Schrift enthält nur noch Zeichen, die das Dokument zeigt**).
   - **Leeren je Format:** TrueType – Länge des Zeichens in `loca` auf null, `glyf` neu schreiben (zusammengesetzte Zeichen, die ein geleertes nutzen, bleiben gültig, weil das Teil leer ist), `hmtx` bleibt. CFF (FontFile3/Type1C und CIDFontType0C) – Charstring durch `endchar` ersetzen, INDEX und Offsets neu schreiben, `Private`/`Subrs` bleiben; lokale/globale Subroutinen, die nur noch von geleerten Zeichen benutzt werden, werden ebenfalls geleert. Type1 (FontFile, eexec) – entschlüsseln, CharString durch `endchar` ersetzen, neu verschlüsseln, `Length1/2/3` anpassen. Type3 – `CharProcs`-Strom des Zeichens durch einen leeren Strom ersetzen.
   - **Begleitdaten:** `ToUnicode`-Einträge verwaister Codes entfernen; `CharSet` (Liste der Zeichennamen im FontDescriptor) und `CIDSet` (Bitfeld) anpassen; `Differences`-Namen verwaister Codes durch `/.notdef` ersetzen. Breiten geleerter Zeichen werden genullt (seit T26.4b; vorher „`Widths` bleiben“, doch die Breite eines nirgends gezeigten Zeichens verrät, welche Zeichen die Schrift hatte): `Widths` → `MissingWidth` bzw. 0, `W`/`W2` nur noch gezeigte CIDs, `hmtx`-Vorschub 0; Type1/CFF schon durch `endchar` bzw. gelöschte CharStrings. Ein CID-CFF gibt geleerten Glyphen neutrale CIDs, eine `CIDToGIDMap` zeigt nicht gezeigte CIDs auf Glyphe 0, der CFF-String-INDEX behält keine Namen geleerter Glyphen.
   - **Geteilte Schriften** werden für das Ausgabedokument einmal gesäubert (die Ausgabe ist ohnehin eine frische Datei); die Originaldatei wird nie verändert.
   - **Kein Rückfall:** Kann eine Schrift nicht gelesen oder geschrieben werden (beschädigt, unbekanntes Format, OpenType-Varianten mit `CFF2`), wird **nichts angewendet** und der Dialog sagt, welche Schrift auf welchen Seiten (Fehlerfall, kein Teilerfolg). Type3-Schriften werden immer gesäubert; nur das Lesen ihrer Glyphenlage für das Entfernen kann scheitern (`type3-geometry`, dann wird die Seite zum Bild, die Schrift trotzdem gesäubert).
6. **Gegenprüfung** (unabhängig vom Entferner, eigener Code-Pfad), alles auf der fertig zusammengesetzten Datei:
   - pdf.js liest die Seite neu: kein Textelement (auch unsichtbares) mit einer Zeichenbox im Bereich.
   - Ein eigener, einfacher Mal-Zähler geht alle Anweisungen durch und meldet jede Glyphe, jedes Bild und jeden Pfadabschnitt mit Box im Bereich; erlaubt ist nur die Füllung selbst und Bildpixel in Füllfarbe (werden dekodiert und geprüft).
   - **Schriftprüfung:** Jede Schrift der Ausgabe wird neu eingelesen; jedes Zeichen mit nicht leerem Umriss muss im Dokument benutzt werden, jeder `ToUnicode`-/`CharSet`-/`CIDSet`-Eintrag ebenso.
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

Jeder Fall wird mit pdf-lib als Fixture erzeugt (Schriften: die im Repo vorhandenen Schriftdateien bzw. per Code erzeugte Minimal-Schriften für CFF, Type1 und Type3; nichts herunterladen) und in drei Ebenen geprüft: Unit (Entferner), Gegenprüfung (muss den Fehler des **ungeschützten** Stands finden – jeder Fall braucht einen negativen Test, bei dem die Gegenprüfung ein absichtlich übrig gelassenes Zeichen/Pixel meldet) und Smoke im Browser.

| # | Fixture | Erwartung |
|---|---|---|
| R1 | Helvetica, Wort mitten in der Zeile (`Tj`) | Wort weg, Nachbarwörter auf 0,01 pt gleich, Seite bleibt Vektor, Text daneben per pdf.js lesbar |
| R2 | `TJ` mit Kerning-Zahlen, Bereich über drei Glyphen | eine Ausgleichszahl statt drei, keine Einzelabstände übrig |
| R3 | `Tc`, `Tw`, `Tz` 80 %, `Ts` hochgestellt | Positionen der übrigen Zeichen exakt |
| R4 | gedrehte Textmatrix 30°; Seite mit `/Rotate 90` | Glyphenboxen gedreht richtig, Wort weg |
| R5 | Type0/Identity-H, Teilschrift mit `ToUnicode` | Zweibyte-Codes korrekt entfernt |
| R6 | Schrift ohne `ToUnicode` | Entfernen nach Lage funktioniert; Kanarienprüfung über Rohcodes |
| R7 | Type3-Schrift, deren Glyphenlage nicht sicher lesbar ist | Rückfall `type3-geometry`, Seite Bild, Dialog sagt es; Schrift trotzdem gesäubert (R30) |
| R8 | gescannte Seite (Bild) mit unsichtbarer OCR-Schicht (Tr 3) | Pixel im Bereich in Füllfarbe, OCR-Text im Bereich weg, OCR-Text daneben durchsuchbar |
| R9 | weißer Text auf weiß; Text außerhalb eines Clips; Text unter einem deckenden Bild; Text in ausgeblendeter optionaler Ebene | alles im Bereich entfernt |
| R10 | Form-XObject mit Text, nur auf dieser Seite | rekursiv bereinigt |
| R11 | Form-XObject/Bild auch auf einer anderen Seite | Kopie; seit T26.4b zeigt auch die andere Seite dieselbe geschwärzte Kopie (das Original darf nicht in der Datei bleiben) |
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
| R22 | einzige „7“ des Dokuments im Bereich (TrueType) | Umriss von „7“ leer, `ToUnicode` ohne „7“; alle anderen Zeichen und Seiten sehen pixelgleich aus |
| R23 | dasselbe mit CFF (Type1C) und CIDFontType0C, mit lokalen und globalen Subroutinen | Charstring `endchar`, nur noch von geleerten Zeichen benutzte Subroutinen leer, übrige Zeichen pixelgleich |
| R29 | dasselbe mit Type1 (eexec) | entschlüsselt, geleert, neu verschlüsselt; `Length1/2/3` stimmen; pixelgleich |
| R30 | Type3-Schrift: „7“ nur im Bereich | `CharProcs` der „7“ leer; Seite wegen `type3-geometry` gegebenenfalls Bild, Schrift trotzdem gesäubert |
| R31 | Schrift von 4 Seiten geteilt, Seite 3 fällt aufs Bild zurück, „7“ nur auf Seite 3 | Umriss der „7“ in der geteilten Schrift leer; Seiten 1, 2, 4 pixelgleich |
| R32 | FontDescriptor mit `CharSet` und `CIDSet`; `Differences`-Kodierung | Einträge verwaister Zeichen entfernt bzw. `/.notdef` |
| R33 | Formular-Standardschrift im `DR` und Anmerkungs-Erscheinung mit derselben Schrift | Zeichen, die nur noch dort benutzt werden, bleiben; verwaiste geleert |
| R34 | beschädigte Schrift bzw. `CFF2` | nichts angewendet, Dialog nennt Schrift und Seiten |
| R35 | einfache TrueType-Schrift (zusammengesetzte Glyphen, `cmap`, `post`) und OpenType-CFF, „7“ nur im Bereich (ergänzt in T26.2b) | Umriss, `cmap`-Eintrag und Name der „7“ leer, ihr Bauteil auch |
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
- Umgesetzt (T26.1): `scripts/make-redaction-fixtures.mjs` erzeugt R1–R34 (außer R28, ein Zustandsfall für T26.4) nach `tests/fixtures/redaction/` samt `manifest.json`; Minimal-Schriften für CFF/Type1C, CIDFontType0C, Type1 (eexec), Type3 und CFF2 entstehen per Code (`scripts/fixtures/minimal-fonts.mjs`). Gegenprüfung `src/core/redaction/verify.ts` (Mal-Zähler, Bildpixel und Masken, Kanarien, Schriften; fail closed, ohne DOM). Schriftprüfung voll für CIDFontType2 (TrueType), Type3, ToUnicode, CharSet, CIDSet, Differences; einfache TrueType-, Type1-, CFF- und CIDFontType0C-Umrisse melden `font-unchecked` (T26.2b). Jeder Fall hat einen Gegentest (nur abgedeckt → gemeldet), dazu gezielte Reste in der Rasterausgabe. Die heutige Rasterausgabe besteht, bis auf die erwarteten Schrift-Reste (R22, R23, R29–R33) und R11, das der Rasterweg heute ganz ablehnt. Mal-Logik von `rasterizePage` nach `src/core/pdf/rasterMask.ts` gezogen, damit der Node-Test dieselbe Rundung nutzt. ADR: `docs/adr/ADR-005-schwaerzen-entfernt-inhalte.md`.

### T26.2 [Schwärzen] Seitenplan, Text und Schriften (`/impeccable harden`)
- Typen aus Teil A; Leser mit Grafik- und Textzustand (Wiederverwendung `contentTokens`, `mixedPdf`, `fontReader`); Glyphen entfernen mit Ausgleichszahl; `'`/`"`; Form-XObjects rekursiv; copy-on-write.
- Rückfälle `type3-geometry`, `unknown-operator`, `content-too-large`.
- Tests R1–R7, R9–R11, R19, R24.
- Umgesetzt (T26.2): Kern `src/core/redaction/remove.ts` (`removeUnderAreas(bytes, areas, { pageIds, paintBars })` → `{ bytes, plans: PagePlan[] }`) mit eigenem Code-Pfad `remove*.ts` (Typen `FallbackReason`/`PagePlan` in `removePlan.ts`, Leser/Schreiber `removeContent.ts`, Schriftmaße `removeFonts.ts`, Geometrie, Ströme, Struktur), framework-frei. Entfernt jede Glyphe, deren Box (Vorschub inkl. Tc/Tw/Tz × Ascent/Descent wie die Gegenprüfung, Type3 zusätzlich FontBBox) einen Bereich berührt, unabhängig von Tr, Farbe, Clip und Ebene; pro entfernter Strecke eine Ausgleichszahl (Kerning daneben geht darin auf), `'`/`"` werden umgeschrieben, Formulare rekursiv als Kopie (andere Seiten behalten dieselben Objekte), ActualText/Alt/E/Lang in BDC und Strukturbaum gelöscht, Unerreichbares fällt aus der Datei. Rückfälle `type3-geometry`, `unknown-operator`, `content-too-large`; Inhalte von T26.3 im Bereich (Pfade, Muster, Inline-Bilder, Anmerkungen, nicht einfache Bilder) → typisierter Rückfall. Einfache Bilder (8 Bit Gray/RGB/CMYK, Flate/roh, ohne Masken) werden schon hier geschwärzt, weil R9, R11 und R19 Bilder unter dem Bereich haben. Gegenprüfung: Fehler bei `"` behoben (las den Text als Zahl, jede `"`-Zeile war „unlesbar“), mit Gegentest. Fixture R9: Ebenenname heißt nicht mehr wie die Kanarie. Tests `tests/core/redactionRemove.test.ts`: R1–R6, R9–R11, R19 (dazu R22, R23, R29, R30) bestehen die Gegenprüfung bis auf Schrift-Funde (T26.2b), übrige Glyphen auf 0,01 pt (eigener Vergleich mit den Schriftmaßen der Gegenprüfung und pdf.js), Text daneben per pdf.js lesbar; R7, R24 und T26.3-Fälle mit Grund.

### T26.2b [Schwärzen] Schriften säubern, dokumentweit (`/impeccable harden`)
- Kern `src/core/redaction/fontClean.ts` (Test zuerst): benutzte Codes/Glyph-IDs über das ganze Ausgabedokument; Leeren für TrueType (`glyf`/`loca`), CFF und CIDFontType0C (INDEX, Subroutinen), Type1 (eexec), Type3 (`CharProcs`); `ToUnicode`, `CharSet`, `CIDSet`, `Differences`. Läuft nach dem Entfernen und nach jedem Rückfall aufs Bild.
- Schriftprüfung in der Gegenprüfung; Fehlerfall ohne Teilerfolg.
- Tests R22, R23, R29–R34 (pixelgleich gerendert vor/nach für alle nicht geleerten Zeichen).
- Umgesetzt (T26.2b): Eigene Stufe `cleanFonts(bytes)` in `src/core/redaction/fontClean.ts` (Leser/Schreiber `fontCleanSfnt.ts`, `fontCleanCff.ts`, `fontCleanType1.ts`, `fontCleanCMap.ts`, Nutzung `fontCleanUsage.ts`), framework-frei. Sie läuft auf der fertig zusammengesetzten Ausgabe (nach `removeUnderAreas` und nach dem Einsetzen der Bildseiten), braucht keine Bereiche und wird in T26.4 eingehängt: Erst dann ist klar, welche Seiten Bild sind. Regel: Eine Schrift behält nur Zeichen, die die Datei irgendwo zeigt (Seiten, Formulare, Soft-Mask-Gruppen, alle Anmerkungs-Erscheinungen, Type3-Prozeduren); alle anderen Glyphen werden geleert, auch vorher schon unbenutzte. TrueType `glyf`/`loca` mit zusammengesetzten Glyphen, CFF/CIDFontType0C (`endchar`, verwaiste lokale und globale Subroutinen → `return`), OpenType mit `glyf` oder `CFF`, Type1 (eexec entschlüsseln, Einträge löschen, Subroutinen leeren, neu verschlüsseln mit Length1–3), Type3 (`CharProcs`-Einträge gelöscht); `ToUnicode`, `CharSet`, `CIDSet`, `Differences` (→ `/.notdef`), `Widths` bleiben. Über die Spec hinaus verlieren geleerte Glyphen auch Namen und Codes im Programm (`cmap`-Einträge, `post`-Namen, CFF-Charset und eigene Kodierung, Type1-Kodierung), sfnt behält nur Tabellen ohne Glyphendaten. Schriften nur im `DR` werden geleert, nicht entfernt (DA bleibt auflösbar). Nicht lesbare oder nicht unterstützte Schrift (z. B. CFF2, unbekannte cmap-Formate, Text in Kachelmustern) → `FontCleanError` mit Schrift, Grund und Seiten, kein Teilerfolg. Gegenprüfung geschärft (`fontCheck.ts` auf eigenen Lesern in `fontCheckPrograms.ts`): `font-unchecked` entfällt, neue Funde `subr`, `glyph-name`, `cmap`, `encoding`, `table`; Type3-Prozeduren zählen immer für die Nutzung. Neuer Fall R35 (einfache TrueType mit zusammengesetzten Glyphen, OpenType-CFF). Tests `tests/core/redactionFontClean.test.ts`: R22, R23, R29–R33, R35 bestehen nach dem Säubern, pixelgleich vor/nach, geleerte Zeichen ohne Tinte (bei einfachen Schriften wie ein fehlendes Zeichen), R34 und R24 scheitern ganz, Gegentest pro Format und Prüfung; die Schrift-Ausnahme in `redactionRemove.test.ts` ist entfernt.

### T26.3 [Schwärzen] Bilder, Pfade, Anmerkungen, Struktur (`/impeccable harden`)
- Bildpixel (Flate/DCT, Farbräume, Masken), Pfade schneiden, `re` zerlegen, Anmerkungen, `ActualText`/`Alt`, `/Thumb`, Lesezeichen/Metadaten über Kanarienprüfung.
- Tests R8, R12–R18, R20, R21.
- Umgesetzt (T26.3): Bilder `removeImages.ts`: Flate und DCT (einmal dekodiert mit dem `JpegImage` aus `pdfjs-dist`, das schon Abhängigkeit ist; das Repo hat keinen JPEG-Encoder, daher verlustfrei als Flate neu geschrieben), PNG/TIFF-Prädiktoren, Gray/RGB/CMYK, Cal*, ICCBased, Indexed (Palette um die Balkenfarbe erweitert, volle Palette → Rückfall), 1–16 Bit, Decode, ImageMask, SMask und /Mask-Strom; JBIG2/JPX/LZW/CCITT, Separation, Inline-Bilder und Muster bleiben Rückfall. Pfade `removePaths.ts`: Striche im Geräteraum geschnitten (Liang–Barsky, de Casteljau, Abweichung außerhalb < 0,05 pt), geräteachsige Rechtecke (`re` und m/l/h) zerlegt, Formen ganz im Bereich entfallen, Clip-Pfade verlieren die Bereiche; freie Flächen über die Grenze, gestrichelte Striche über die Grenze und freie Clips → Rückfall. Anmerkungen `removeAnnotations.ts`: berührte Anmerkungen samt Popup entfernt, Felder mit Erscheinung in die Seite geplättet (Rest bleibt sichtbar), Feld außerhalb bleibt Feld; NeedAppearances, Feld mit Widget außerhalb und Erscheinungen von außen in den Bereich → `annotation-appearance`; Verweise in AcroForm, Strukturbaum (OBJR samt ActualText/Alt/E/Lang) und Namen/Zahlenbäumen gelöscht; XFA bricht ab. `/Thumb` fällt auf allen Seiten. Formulare erben Grafik- und Textzustand; geteilte oder geerbte Ressourcen, die sich ändern würden → `shared-object`; Kopien geerbter Ressourcen enthalten nur noch benutzte Namen. Zähler `paths`, `annotations`. Gegenprüfung: zwei echte Fehler behoben (Clip-Pfade wurden nicht geprüft, Formulare erbten den Zustand nicht), je mit Gegentest. Tests `tests/core/redactionRemoveContent.test.ts`: R8, R13, R15, R16 (Tabelle; Fixture selbst Rückfall wegen Dreieck über die Grenze), R18, R20, R21, weitere Bildarten pixelgenau, Reste-Gegentests; R12, R14, R17 bleiben Rückfall.

### T26.4 [Schwärzen] Einbau, Dialog, Export (`/impeccable clarify`)
- `RedactionRun` im Worker; `prepareRedaction` wählt pro Seite genau oder Bild; `writeVectorSource`; Ergänzungen außerhalb bleiben bearbeitbar (R25).
- Bestätigungsdialog mit Trockenlauf und Sätzen pro Grund; „Was passiert genau?“; Export-Prüfung; Panel „genau/als Bild geschwärzt“.
- Tests R25–R28; `precise-redaction-smoke`; `docs/t10-redaction.md` um den neuen Weg ergänzen.
- Umgesetzt (T26.4): Ablauf `prepareRedaction` (`src/core/pdf/redactDocument.ts`): Worker-Auftrag `redact-compose` (`redactionPipeline.ts`: Ergänzungen, die in einen Bereich malen, per Mal-Zähler der Gegenprüfung erkannt und eingebrannt, alle anderen bleiben bearbeitbar; dann `removeUnderAreas` mit Plan pro Seite), pdf.js im Hauptthread (Kanarien unter den Bereichen, ohne Text, der auch außerhalb steht; Bildseiten 300 dpi), Worker-Auftrag `redact-finish` (Bildseiten, sichere Zusammensetzung, `cleanFonts`, Gegenprüfung), danach pdf.js-Prüfung „kein Textelement im Bereich“. Fund auf einer genauen Seite → einmal Bild (`verification-failed`), jeder weitere Fund → nichts angewendet. Statt `writeVectorSource` stammen nach dem Schwärzen alle Seiten aus einer neuen Quelle (Schriften sind dateiweit gesäubert); geschwärzte Seiten tragen `redaction { as, reason, areas, frame }`. Sich überdeckende Bereiche einer Füllung werden ein gemeinsamer Balken, schwarz über weiß wird abgelehnt. `FontCleanError` nennt Schrift und Seiten (auch eine Schrift, die nach dem Entfernen nichts mehr zeichnet, über die Ressourcen der Seite); NeedAppearances mit eingebetteter DA-Schrift → `FontCleanError`. `RedactionRun` (idle/planning/ready/failed) als Typ, `ready` verfällt bei jeder Änderung (R28), Veröffentlichen nur über `publishable`. Dialog: „Wird geprüft …“ mit Schritt, roter Knopf erst bei `ready`, Satz für genaue Seiten und je Grund (`redactionPlanLines`, `FALLBACK_SENTENCES`), Ergänzungen „fest in die Seite übernommen“ bzw. „bleibt bearbeitbar“, Fehlermeldung im Dialog, „Was passiert genau?“ in drei Punkten. Export-Prüfung `checkAppliedRedactions` (Gegenprüfung auf den Seiten ohne Ergänzungen, nur bei gleichem Seitenrahmen) mit „Seite n wurde zum Bild“ nur für Bildseiten und eigener Bestätigung bei Fund; Panel-Gruppe „Geschwärzt · fest in der Seite“ mit „Genau geschwärzt“/„Als Bild geschwärzt“. `JpegImage` liegt im Export-Worker-Bundle (R13 im Browser-Smoke). Tests `tests/core/redactionApply.test.ts` (R1, R12, R25, R26 < 10 % der Bildseite, R27, R28, R34, Rückfall nach Gegenprüfung samt Gegentest, geteilte Ressourcen), `redactionBars`, `redactionNeedAppearances`, Worker-Aufträge; neuer Smoke `precise-redaction-smoke` (R1, R8, R13, R15, R27); `redaction-smoke`, `redaction-geometry-smoke` und der Schwärzungsteil von `compression-smoke` (prüft die Bildseite in 1800 px) laufen über eine weiße Schattierung weiter im Bildweg. Kein `scripts/verify-*.py` (keine zweite PDF-Bibliothek lokal). App-Zoom endet bei 300 %: Vergleich genau/Bild bei 300 % per Screenshot.
- Umgesetzt (T26.4b): Befunde des unabhängigen Reviews. Ausgleichszahl nur noch, wenn späterer Text derselben Textstrecke von der Lage abhängt (eine zusammengefasste Zahl, vor `Td`/`Tm`/`T*`/`'`/`"`/`ET` entfällt sie); Gegenprüfung meldet eine Zahl über dem Bereich, die nichts trägt (`width-residue`). Inline-Bilder: gemeinsame Endeerkennung `inlineImage` für Lexer und sichere Zusammensetzung (`>EI` nach ASCII-Filtern, sonst `EI` nur nach Leerraum, `/L` muss passen, sonst fail closed); ein Inline-Bild außerhalb der Bereiche hält das genaue Schwärzen nicht mehr auf, benannte Farbräume zählen als Nutzung. Geteilte Bilder/Formulare: alle Zeichnungen zeigen dieselbe letzte geschwärzte Kopie (`removeShared.ts`, `CopyBook`), die Rohdaten der Originale dürfen nicht im fertigen File stehen (`KEPT_ORIGINAL`, sonst nichts angewendet); R11 entsprechend geändert. Kanarien: nur ganze Namen filtern, pdf-lib-Ressourcennamen (`Name-123`) zählen nicht und werden bei der Suche ausgeblendet. Schriften: CID-CFF gibt geleerten Glyphen neutrale CIDs (ab der höchsten behaltenen oder gezeigten CID weitergezählt, in Glyphenreihenfolge), `CIDToGIDMap` zeigt nicht gezeigte CIDs auf Glyphe 0, der CFF-String-INDEX leert unbenutzte Strings (SIDs bleiben), Breiten nicht gezeigter Zeichen: `Widths` → `MissingWidth` bzw. 0 (auch Type3), `W`/`W2` nur gezeigte CIDs und CID 0, `hmtx`-Vorschub und -Seitenabstand 0 (`hhea` folgt); neue Funde `cid`, `string`, `width` mit Gegentests. ADR-005: Grenzen um Ausgleichszahl bei kurzem Folgetext, gemeinsame Glyphenbox (Vorschub × Ascent/Descent) und gemeinsamen Lexer ergänzt. Tests `tests/core/redactionLeftovers.test.ts`, `tests/core/redactionFontLeftovers.test.ts`; `redaction-geometry-smoke` prüft den atomaren Abbruch jetzt mit einem Inline-Bild, dessen Farbraum fehlt.

### T26.5 Einzeltasten-Kürzel ab Werk aus (`/impeccable harden`)
- Standard `pdf-editor.singleKeyShortcuts` = aus (vorhandene Speicherung pro Gerät: wer sie bewusst eingeschaltet hat, behält sie). Strg/⌘-Kürzel unverändert.
- Eingeschaltet: Hinweis „Rechteck gewählt · Rückgängig“ (≈ 4 s, `aria-live="polite"`, Rückgängig stellt das vorige Werkzeug her); Einzeltasten wirken nicht, solange gerade ein Textfeld, Kommentar oder Dialog den Fokus erwartet (z. B. direkt nach dem Setzen).
- Kürzel deutsch merkbar prüfen (A Stempel, Y Symbol, F Stift, D Radierer, C Text erkennen): neue Belegung vorschlagen, im Kürzel-Dialog und in Tooltips; nur zusammen mit den Smokes ändern. Tooltips zeigen die Taste nur, wenn Einzeltasten an sind.
- Smokes: `keyboard-place-smoke`, `toolbar-smoke`, `focus-smoke` angepasst; neuer Schritt „Tippen nach Seitenklick wechselt kein Werkzeug“.
- Umgesetzt (T26.5): `loadSingleKeys` gilt nur bei gespeichertem `on` (fehlend, `off` oder Fremdwert = aus; wer eingeschaltet hat, behält es). Neue Belegung: H Symbol (Häkchen), G Stempel (Gummistempel), Z Stift (zeichnen), W Radierer (wegradieren), D Text erkennen (durchsuchbar machen); übrige Tasten unverändert, Symbol/Stempel-Knöpfe lesen die Taste jetzt aus `tools.ts`. Zustand als Typ in `src/ui/toolKeyHint.ts`: `ToolKeyHint` (none / switched {from, to, text} / held) und `KeyHold` (free / held {until}); `runCommand` meldet seinen Werkzeugwechsel zurück, `ToolSwitchNote` zeigt „Rechteck gewählt · Rückgängig“ (`role="status"`, 4 s, bleibt bei Zeiger oder Fokus, Knopf „Rückgängig: zurück zu …“, stellt das vorige Werkzeug nur her, solange das gewählte noch aktiv ist). Nach einem Druck auf die Seite warten Buchstaben 2 s, jeder getippte Buchstabe verlängert; ein abgefangener Werkzeugbuchstabe zeigt „Kein Feld offen – Buchstaben wechseln gerade kein Werkzeug. Esc gibt sie frei.“ Esc, Tab oder ein Druck außerhalb der Seite geben frei. Kürzel-Dialog nennt die Pause. Tests `tests/ui/toolKeyHint.test.ts`, `shortcutPreference`, `shortcuts`; Smokes `keyboard-place` (ab Werk aus, Einschalten, Hinweis, Rückgängig, Seitenklick + „Grundmiete 820“), `toolbar` (Tooltips und „Mehr“ ohne/mit Tasten), `focus` (Kommentar-Klick, sofort tippen); Smokes, die Buchstaben drücken, schalten sie per `withSingleKeys` ein (`bars-layout`, `comments-touch`, `comment-pin-focus`, `editor-layout`, `redaction`, `signature`, `touch-targets`).

### T26.6 Kommentare: „Neu daneben“, nahe Pins, Hervorhebung (`/impeccable layout`)
- Popover-Knopf „Neuer Kommentar daneben“ (setzt einen Pin rechts unten mit Abstand, der keinen anderen Pin berührt; Kern-Funktion mit Test).
- Pins überlagern sich nie (Pin 3 über Pin 2): beim Setzen und Verschieben um die Pin-Größe ausweichen, Nummern bleiben lesbar.
- Hover/Fokus auf einen Pin hebt seine Notiz in der Spalte hervor und umgekehrt.
- Pins verdecken keine Wörter mehr, wo daneben Platz ist (Ankerpunkt bleibt, Pin rückt an den Wortrand).
- Umgesetzt (T26.6): Kern `src/core/commentPins.ts`. `clearOfPins` (Setzen per Klick und per Enter, Ziehen): auf einem anderen Pin rückt der neue zum nächsten freien Platz, der um die Pin-Größe ausweicht (2 pt Abstand; mit der Pin-Größe, wie man sie sieht). `besideComment` für den Popover-Knopf „Neuer Kommentar daneben“ (unter dem Text, vor „Löschen“/„Fertig“): rechts unterhalb mit 6 pt Abstand, berührt keinen Pin, Notiz offen zum Tippen, ein eigener Befehl. `pinSpots` zeichnet jeden Pin (Typ `PinSpot`: `anchor` / `beside-text` / `apart`): auf freiem Papier am Punkt, auf Wörtern an den Wortrand (über/unter dem Wort, vor/hinter jedem Wort der Zeile, höchstens 6 Pin-Größen weit, sonst bleibt er), nie auf einem anderen Pin (auch ältere Entwürfe, herausgezoomt, Touch: `pinSpacing` hält die 44-px-Fläche vom Nachbarn fern). Wortboxen aus `wordBoxes` (`textCover`, dieselben Glyphen wie das Einrasten). Neben der Zeile liegt die Pin-Mitte knapp unter der Zeile, damit die Führungslinie zur Spalte nicht durch die Wörter läuft. Der Punkt des Kommentars bleibt gespeichert (Export, Reihenfolge, Schwärzen), ein kleiner Punkt mit feiner Linie (`.comment-anchor`) zeigt ihn; ein Ziehen beginnt am gezeichneten Pin. Hervorhebung: `NoteLink` (`src/ui/noteLink.ts`, Zeiger und Fokus getrennt) in `PageView`; Pin-Hover/-Fokus → `.margin-note[data-linked]`, Notiz-Hover → `.comment-pin[data-linked]`, Führungslinie durchgezogen. Tests `tests/core/commentPins.test.ts`, `tests/ui/noteLink.test.ts`, `keyboardPlacement`; neuer Smoke `comment-pins-smoke` (1440 und 390 Touch: Pin vom Wort weg mit Punkt am Klick, kein Pin auf einem Wort der Textebene, keine Überlappung beim Setzen und Ziehen, „Neuer Kommentar daneben“ per Zeiger und Tastatur, Hervorhebung in beide Richtungen und per Fokus); `comments-touch-smoke` um den neuen Knopf in der Tab-Folge und als 44-px-Ziel ergänzt.

### T26.7 Folie auf schmalen Breiten (`/impeccable adapt`)
- Notiz-Streifen unter jeder Seite ohne Spalte (768 + Panel, 1280 + Panel wenn die Spalte < 120 px wäre, Handy): Nummer, erste Zeile, Tipp öffnet den Pin; Pin hebt die Notiz hervor.
- Folien-Karte „Folie abheben“ erst ab dem ersten Eintrag; leerer Zustand mit Mini-Grafik.
- `.foil-remove` auf Touch 44 px (`touch-targets-smoke` erweitert).
- 1280 + Panel: Panel schiebt die Seite nicht mehr um 120 px; Randnotizen nicht mehr zweizeilig abgeschnitten (97×40) – Spalte zu schmal → Streifen.
- Sehr viele Notizen laufen nicht über den Seitenabstand (Spalte scrollt mit oder wechselt zum Streifen).
- Umgesetzt (T26.7): Kern `src/core/notePlace.ts` mit Typ `NotePlace` (`column` / `strip` / `none`, pro Seite abgeleitet): Spalte für Notizen erst ab 120 px (`pageMargin` bekam ein Minimum als Parameter, „Text ändern“ behält 88 px), immer einzeilig (der zweizeilige Modus ist weg); passt der Stapel (24 px + 4 px je Notiz) nicht neben die Seite, wechselt die Seite in den Streifen – bewusst statt einer mitscrollenden Spalte (keine Scroll-Fläche in der scrollenden Seite, keine weit vom Pin verschobenen Notizen). `NoteStrip` (in `CommentMargin.tsx`): 14 px unter der Seite, so breit wie das Folienblatt, Nummer und erste Zeile in Pin-Reihenfolge, 32 px bzw. 44 px auf Touch; `VirtualPage` reserviert die Höhe (`below`). Tipp öffnet den Pin und holt ihn mit 48 px Luft ins Bild; Zeiger/Fokus auf dem Pin und der geöffnete Pin heben die Zeile hervor, Zeiger auf der Zeile den Pin (`NoteLink`). 1280 + Panel: `--foil-panel-w` 272 px bis 1299 px und `pageShift`/`usePageShift` (Panel-Breite Bild für Bild per ResizeObserver, `--page-shift` als `margin-left` der Seiten-Slots): die Seite bleibt beim Öffnen und Schließen stehen (vorher 120 px), Notizen im Streifen; wo die mittige Seite mit offenem Panel eine Spalte hat (1440), bleibt es beim alten Weg. Folien-Panel: Karte „Folie abheben“ erst ab dem ersten Eintrag (auch bei geschwärzten Seiten und abgehobener Folie), leerer Zustand mit kleiner Zeichnung (`EmptyFoilDrawing`); `.foil-remove` auf Touch 44 px. Tests `tests/core/notePlace.test.ts`; neuer Smoke `note-strip-smoke` (768 + Panel und 390: Streifen, Tipp öffnet Pin, Hervorhebung in beide Richtungen und per Fokus, 44-px-Zeilen; 1280: Seite steht beim Öffnen und Schließen Bild für Bild still, Streifen, geschlossen wieder Spalte; 1440 bei 50 %: 15 Notizen in der Spalte, die 16. schickt alle in den Streifen, nichts läuft in die nächste Seite); `margin-notes-smoke` (1280 + Panel: Streifen statt Spalte, Zustände von „Text ändern“ weiter in der Spalte), `foil-smoke` (keine Karte ohne Eintrag, Zeichnung), `touch-targets-smoke` (alle Bedienelemente im Folien-Sheet ≥ 44 px), `focus-smoke` (legt vor dem Abheben einen Eintrag an), `bars-layout-smoke` (1280 + Panel: Zeichen- und Formleiste stehen jetzt links neben der Seite statt angedockt; die Prüfung „angedockte Leiste endet über dem Seitenanfang“ läuft jetzt bei 768).

### T26.8 Nichts mehr auf dem Text: Etikett, Suchfenster, Vorschau (`/impeccable layout`)
- Etikett „Endet mitten im Wort“ einer vorgemerkten Schwärzung über `placeChips` (Spalte, freies Papier, sonst Randstrich), nie auf einer Zeile.
- Suchfenster: bei 1280/1440 nicht über der Notiz-Spalte; bei 768 und 390 unten angedockt (eine Zeile, Treffer-Navigation), deckt keine Zeile mit dem aktuellen Treffer ab.
- Hover-Vorschau ohne Spalte neben statt über den Zeilen (768 + Panel); Hover-Hinweise in „Text ändern“ ohne Spalte ebenso.
- `margin-notes-smoke` um Etikett, Suchfenster und Vorschau erweitert (Überlappung mit Textboxen = 0).
- Umgesetzt (T26.8): Etikett „Endet mitten im Wort“/„Schneidet Text an“ (Wortlaut unverändert) als eigene Ebene `RedactionLabels` neben der Seite statt in der Reichweite: über `placeChips` in die Spalte rechts (ab 88 px und so breit wie das Etikett, an den Notizen vorbei – `placeChips` nimmt dafür belegte Strecken `Band[]`, `columnNotes` aus `CommentMargin` herausgelöst; feine Bernstein-Linie zur Reichweite), sonst auf freies Papier rechts neben, über oder unter dem Bereich, sonst Randstrich `.redaction-cut-mark`; Wörter dafür aus `wordBoxes` (die Seite lädt ihre Glyphen jetzt auch bei vorgemerkten Bereichen), Screenreader-Satz am Bereich unverändert; beim Verschieben wartet das Etikett. Suche: dockt auf allen Breiten unten an den Arbeitsbereich an wie eine Browser-Suchleiste, die Seiten enden darüber (`--search-h`, gemessen in `SearchWindow`), damit deckt sie keine Zeile, keine Notiz der Spalte und nie den aktuellen Treffer ab (auch der offene Punkt aus T26.7 bei 1280 + Panel ist damit weg); breit eine Zeile mit Feld, Zahl, Pfeilen, „Nur ganze Wörter“, Hinweis und Schließen, bei Treffern darunter „Treffer schwärzen“; bei 768/390 eine Zeile mit „Weitere Suchoptionen“ (···, `aria-expanded`), Feld, Zahl, Pfeilen, Schließen, Optionen klappen darunter auf. Neuer Kern `besideText` (`pageMargin.ts`): Hover-Vorschau am Pin ohne Spalte und Hover-Hinweise in „Text ändern“ ohne Spalte stehen neben den Zeilen (zuerst auf Höhe des Ankers, sonst nächste freie Reihe; Hinweise höchstens 48 px weit, sonst keiner, der Tooltip bleibt). Tests in `tests/core/pageMargin.test.ts`; `margin-notes-smoke` prüft bei 1440/1280/768 mit Panel und 390 Etikett, Hover-Vorschau, Hover-Hinweise und Suche (Zeilen, Notizen, Treffer) auf Überlappung 0 und die einzeilige Suche bei 768/390. DESIGN.md: Suche angedockt, Etikett, Vorschau, Hinweise.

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
- Umgesetzt (T26.14, 1/2): Wackelnde Smokes geklärt. `shapes-repeat-smoke` (Handy) war ein App-Fehler: Dockt die Formleiste an, rückt die Seite im Layout um die Streifenhöhe (50 px) nach unten, `useSteadyContent` glich das erst im nächsten Frame per ResizeObserver aus. Bis dahin lag die Seite, wo sie nie gezeichnet wird; ein Tipp in dieser Lücke (Test oder langsames Gerät) traf 50 px neben das Sichtbare, der zweite Strich landete auf dem Drehgriff der ersten Form. Jetzt folgt der Scroll zusätzlich per MutationObserver im Microtask direkt nach dem Commit (`changesOutsideContent` im Kern, Änderungen in den Seiten selbst zählen nicht); der ResizeObserver bleibt für Fenstergröße und Schriften. `foil-smoke` bei 768 px war ein Wettlauf im Test: Er scrollte nach dem Verkleinern des Fensters, bevor die App einen Frame gezeichnet hatte; der Ausgleich der um 57 px gewachsenen Kopfzeile kam danach obendrauf. Er wartet jetzt mit `frameDrawn` (browser-helper) auf den nächsten Frame.

### T26.16 Mehrfachauswahl (`/impeccable shape`, dann `/impeccable harden`)
- Zustand als Typ vor dem Code: `Selection = { kind: 'none' } | { kind: 'one'; id } | { kind: 'many'; ids; anchor }` (ersetzt das heutige `selectedId`), Auswahl nur auf einer Seite.
- Auswählen: Umschalt-Klick fügt hinzu/entfernt; Rahmen ziehen auf freiem Papier im Auswahl-Werkzeug; Strg/⌘+A wählt alle Ergänzungen der Seite; Esc hebt auf. Touch: langer Druck startet „Auswählen“ (Leiste zeigt „3 gewählt · Fertig“), dann fügt Tippen hinzu.
- Aktionen auf alle: verschieben (Ziehen, Pfeiltasten, Umschalt+Pfeil 10 pt), löschen, duplizieren, gemeinsame Formatierung, wo alle Gewählten sie haben (Schrift/Größe/Farbe bei Textfeldern, Farbe/Strich bei Formen), ausrichten (links, mittig, rechts, oben, unten) und gleichmäßig verteilen ab drei. Jede Aktion ist **ein** Befehl (ADR-002), ein Rückgängig.
- Kommentare und Unterschriften können mitgewählt werden; Schwärzungsbereiche haben eine eigene Auswahl (nicht gemischt), dort gilt dasselbe für Verschieben und Löschen.
- Screenreader: „3 Ergänzungen gewählt“ (`aria-live`), jede Gewählte `aria-selected`; Tastatur erreicht die Gruppenleiste mit Tab.
- Smoke `multi-select-smoke` (Maus, Tastatur, Touch, Rückgängig als ein Schritt).

### T26.17 Allgemeine Hilfe (`/impeccable onboard`, dann `/impeccable clarify`)
- Eintrag „Hilfe“ im Mehr-Menü und auf der Startseite, Taste F1 (und `?` nur mit Einzeltasten an); öffnet ein Panel neben der Seite (Handy: Sheet), die Arbeit bleibt sichtbar.
- Kurze Anleitungen in Alltagssprache, je ein Absatz mit kleiner Grafik aus den App-Komponenten: Ausfüllen, Unterschreiben, Kommentieren, Text ändern, sicher Schwärzen (was entfernt wird, wann eine Seite zum Bild wird, was auf dem Gerät bleibt), Exportieren, Entwürfe und Datenschutz (alles bleibt auf dem Gerät), Tastenkürzel.
- Suche über die Anleitungen; „Mehr dazu“-Links überall in der App springen in den passenden Abschnitt; funktioniert offline, keine externen Links nötig.
- Inhalte als Daten im Repo (eine Datei pro Abschnitt), damit Texte ohne Code-Änderung gepflegt werden; Smoke prüft, dass jeder „Mehr dazu“-Anker existiert.

### T26.15 Abschluss
- Critique (Impeccable, Agenten A und B) gegen den neuen Stand; DESIGN.md (Tokens, Tooltip-Komponente, Streifen); Ergebnis und offene Punkte hier.

## Reihenfolge und Abhängigkeiten

T26.1 → T26.2 → T26.2b → T26.3 → T26.4 nacheinander (gleiche Dateien, Sicherheit). T26.5–T26.14 sind voneinander weitgehend unabhängig und berühren das Schwärzen nicht, mit zwei Ausnahmen: T26.8 (Etikett) und T26.13 (Einrasten, Wortwahl) nach T26.4. T26.16 und T26.17 nach T26.12 (Tooltips, Mehr-Menü). Alles auf `claude/t21-redesign-620588`, also in PR #27.
