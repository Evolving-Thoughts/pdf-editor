# Offene Punkte

Gesammelt am 2026-12-20 aus den Ticket-Dokus T11 bis T36, bevor sie entfernt wurden. Von etwa 175 Punkten waren rund 135 erledigt und 10 bewusst so entschieden (DESIGN.md, CONTEXT.md, ADR-009). Was hier steht, ist gegen den Code von heute geprüft, aber noch nicht angegangen. Zurückgestellt und hier nicht geführt: HEIC und PDF/A.

## Entscheidung beim Nutzer

- **Produktname:** Oberfläche, Seitentitel und Manifest heißen weiter „PDF-Editor“ (`src/i18n/de/shell.ts`, `index.html`, `public/manifest.webmanifest`); Klarsicht/Clearsheet steht nur in den Entwürfen unter `.impeccable/`.

## Technisch offen

- Textfelder betten ihre Schriften nur in der Teilmenge Latin ein: Zeichen wie „Ł“ fehlen in allen mitgelieferten Textfeld-Schriften (`src/core/fonts.ts`). Die getippte Unterschrift lädt dafür Latin Extended und Kyrillisch nach; für Textfelder müsste der Export Läufe auf mehrere eingebettete Schriften verteilen.
- Die Sperrfläche eines Textfelds in einer mitgelieferten Schrift (Noto, Lato, Caveat …) ist weiter geschätzt; nur Helvetica, Times, Courier und Symbole messen wie der Export (`src/core/standardFonts.ts`). Die Schriftdatei lädt erst der Export, `areaOf` ist synchron.
- Gemessen an 40 LibreOffice-PDFs (26.8, je 20 aus Writer und aus DOCX, zehn Schriften, deutsche Geschäftstexte; `scripts/measure-missing-glyphs.mjs`, 2026-12-21): Von allen Absatz×Zeichen-Paaren fehlen 35 % (die Schriften sind Teilmengen), davon lassen sich 1,3 % aus einer anderen Teilmenge derselben Schrift holen; 16 der 40 PDFs haben mindestens einen solchen Fall. Nicht gemessen: PDFs aus Microsoft Word (nicht installiert).

## Auf echtem Gerät prüfen

- iPhone: Abbruch der Absatzfahrt beim Wischen; langer Druck („Auswählen“) und eine Gruppe mit dem Finger ziehen (Tippen, Umschalt+Tippen, Leiste und Ziehen per Zeiger prüft `e2e/group-webkit.spec.mjs` in WebKit; Playwrights WebKit kennt nur Tipps); Safari fokussiert beim Tippen keinen Knopf, Esc nach einem Tipp in „Mehr für die Auswahl“ geht deshalb an die Seite und hebt die Auswahl auf (nur mit Hardware-Tastatur relevant); der leere Raum über der Seite in „Text ändern“ (`--steady-lead`).
- Ob die Touch-Anpassung des Browsers (ein Tipp neben einem Knopf landet auf dem Knopf) auch bei Textfeld-Griffen stört; untersucht ist nur der Pin.
- Ob die Seiten nach dem Schwärzen auf einem langsamen Gerät kurz leer erscheinen.
- Exporte in Acrobat, macOS Vorschau und dem PDF-Viewer des Browsers, dazu ein unabhängig beschaffter echter Scan (`docs/T13-MVP-QA.md`).
