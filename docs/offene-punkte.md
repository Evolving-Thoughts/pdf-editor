# Offene Punkte

Gesammelt am 2026-12-20 aus den Ticket-Dokus T11 bis T36, bevor sie entfernt wurden. Von etwa 175 Punkten waren rund 135 erledigt und 10 bewusst so entschieden (DESIGN.md, CONTEXT.md, ADR-009). Was hier steht, ist gegen den Code von heute geprüft, aber noch nicht angegangen. Zurückgestellt und hier nicht geführt: HEIC und PDF/A.

## Entscheidung beim Nutzer

- **Produktname:** Oberfläche, Seitentitel und Manifest heißen weiter „PDF-Editor“ (`src/i18n/de/shell.ts`, `index.html`, `public/manifest.webmanifest`); Klarsicht/Clearsheet steht nur in den Entwürfen unter `.impeccable/`.
- Der Bestätigungsdialog beim Schwärzen zeigt keine Miniatur der Seite; die Füllung (Schwarz/Weiß) ist eine Auswahlliste statt eines Umschalters (`src/ui/RedactionBar.tsx`).
- Die laufende Nummer gleichnamiger Einträge in „Zuletzt bearbeitet“ wird beim Anzeigen berechnet und ändert sich, wenn der älteste gelöscht wird; die Startseite zeigt keine Seitenvorschau (`src/ui/draftLabels.ts`).
- „Geprüft · passt“ in „Text ändern“ erscheint ohne eigene Bewegung.
- Namen mit Zeichen, die Caveat nicht hat (z. B. „Ł“), lassen sich nicht als getippte Unterschrift setzen; die App lehnt verständlich ab, eine Ersatzschrift gibt es nicht (`src/core/signature.ts`).
- Der Text nach dem Export („Dort, wo dein Browser Downloads ablegt“, `src/i18n/de/exporting.ts`) stimmt nicht, wenn der Browser jedes Mal nach dem Ort fragt.
- Der Seitenwechsel ‹ n/m › in „Text ändern“ am Handy zeigt nicht, auf welchen Seiten noch offene Absätze liegen.
- Ob das wortlose Schloss außerhalb von „Text ändern“ bleibt (T27.6).
- Nach einer Absatzfahrt gibt „Beenden“ die Seite unter dem Kopf zurück, nicht die Lage vor dem Öffnen (T28.2).
- 1280 px: Der Dateiknopf ist 199 px breit (Name „…Garten 2026.pdf“), bei 768 px 296 px, weil die Leiste ab 1280 einzeilig ist und mit belegtem „Zuletzt“-Platz nur 6 px frei bleiben (`e2e/shell-widths.spec.mjs`). Mehr Platz gäbe es nur, wenn etwas anderes weicht (Datei-Icon oder Pfeil am Dateiknopf, „Breite“, oder zweizeilig bis 1439 px).

## Technisch offen

- Ersatzzeichen für fehlende Glyphen werden nur in den Seitenschriften gesucht, nicht in Form-XObjects (`src/core/sourceText/sameFont.ts`).
- Rückt eine geänderte Zeile zu nah an eine Ergänzung, nennt die Meldung nur allgemein „benachbarten Text, Bild …“; die Sperrfläche eines Textfelds ist geschätzt (`src/core/sourceText/paragraphLocks.ts`).
- Die Erklärung, warum das Nachrücken an einer Ergänzung scheitert (`pushBlockedBy`), prüft kein Test.
- Als Formularlinie für Enter-Setzen gelten nur `___` und `....` im Seitentext, keine gezeichneten Linien (`src/core/keyboardPlacement.ts`); Esc in echten Formularfeldern macht nur `blur()` (`src/ui/NativeFormLayer.tsx`).
- Unklar, erst ein Lauf zeigt es: ob der aktive Absatz beim Nachrücken eine neue Kennung bekommt und sein Editor neu einhängt (`mixedBlocks.ts`); ob `e2e/field-edge.spec.mjs` auch die Felder der seltenen Dialoge misst (OCR, Passwort, Seitenbeschriftung, Winkel).
- Nicht nachgeprüft (T27.7, T28): die schwebende Gruppenleiste springt erst nach dem Loslassen zum Rahmen; der Punkt eines Pins wandert beim Gruppen-Ziehen nicht mit; einzelne Zeichnungen sind per Tastatur nur über Strg+A und das Panel erreichbar; am Handy behält das Folien-Blatt den Fokus nach einem Panel-Eintrag; „Ausrichten und verteilen“ verdeckt am Desktop das erste Objekt.
- Nie an echten Word- oder LibreOffice-PDFs gemessen: wie oft einem Absatz ein Zeichen fehlt, das eine andere Teilmenge derselben Schrift hat (`scripts/measure-missing-glyphs.mjs`).

## Auf echtem Gerät prüfen

- iPhone: Abbruch der Absatzfahrt beim Wischen; Mehrfachauswahl und Gruppen-Gesten in WebKit; der leere Raum über der Seite in „Text ändern“ (`--steady-lead`).
- Ob die Touch-Anpassung des Browsers (ein Tipp neben einem Knopf landet auf dem Knopf) auch bei Textfeld-Griffen stört; untersucht ist nur der Pin.
- Ob die Seiten nach dem Schwärzen auf einem langsamen Gerät kurz leer erscheinen.
- Exporte in Acrobat, macOS Vorschau und dem PDF-Viewer des Browsers, dazu ein unabhängig beschaffter echter Scan (`docs/T13-MVP-QA.md`).
