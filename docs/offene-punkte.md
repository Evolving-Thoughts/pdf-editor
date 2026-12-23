# Offene Punkte

Gesammelt am 2026-12-20 aus den Ticket-Dokus T11 bis T36, bevor sie entfernt wurden. Von etwa 175 Punkten waren rund 135 erledigt und 10 bewusst so entschieden (DESIGN.md, CONTEXT.md, ADR-009). Was hier steht, ist gegen den Code von heute geprüft, aber noch nicht angegangen. Zurückgestellt und hier nicht geführt: HEIC und PDF/A.

## Entscheidung beim Nutzer

- **Produktname:** Oberfläche, Seitentitel und Manifest heißen weiter „PDF-Editor“ (`src/i18n/de/shell.ts`, `index.html`, `public/manifest.webmanifest`); Klarsicht/Clearsheet steht nur in den Entwürfen unter `.impeccable/`.

## Technisch offen

- Gemessen an 40 LibreOffice-PDFs (26.8, je 20 aus Writer und aus DOCX, zehn Schriften, deutsche Geschäftstexte; `scripts/measure-missing-glyphs.mjs`, 2026-12-21): Von allen Absatz×Zeichen-Paaren fehlen 35 % (die Schriften sind Teilmengen), davon lassen sich 1,3 % aus einer anderen Teilmenge derselben Schrift holen; 16 der 40 PDFs haben mindestens einen solchen Fall. Nicht gemessen: PDFs aus Microsoft Word (nicht installiert).

- **Schwärzen** (gemessen 2026-12-23 mit kg1, fw9, dod_character, W-4, 1040, I-9, Bonn und Marburg: keine Seite wird zum Bild, kein Buchstabe eines geschwärzten Worts bleibt). Bewusst so, die Gründe stehen in ADR-005:
  - Weiter zum Bild führen: Kachelmuster, Verläufe aus Netzen oder unruhigen Abtasttabellen, durchscheinende Verläufe, durchscheinende Umrandungen gefüllter Formen, JPEG-2000-Bilder mit mehr als 8 Bit, eigener Transparenz oder Farbtabelle, YCC-Farben oder verkleinerten Farbkanälen.
  - Text, der wirklich über ein gefundenes Wort gesetzt ist, geht mit, und der Balken zeigt es. Wer eine hohe Klammer selbst schwärzt oder einen Rahmen über schrägen Text zieht, nimmt die Zeilen daneben mit: Der Balken ist ein Rechteck, und was unter ihm liegt, muss gehen.
- **Schwärzen, noch offen:**
  - Nennt eine Schrift ihre Zeichen viel schmaler, als sie sie zeichnet, ragt auf Seiten, die zum Bild werden, der letzte Buchstabe über den Balken hinaus. Die Vorschau zeigt denselben Balken über derselben Darstellung, der Buchstabe steht also auch dort daneben (nachgestellt mit halbierten Breiten, in echten Dateien nicht gesehen).

## Auf echtem Gerät prüfen

- iPhone: Abbruch der Absatzfahrt beim Wischen; langer Druck („Auswählen“) und eine Gruppe mit dem Finger ziehen (Tippen, Umschalt+Tippen, Leiste und Ziehen per Zeiger prüft `e2e/group-webkit.spec.mjs` in WebKit; Playwrights WebKit kennt nur Tipps); Safari fokussiert beim Tippen keinen Knopf, Esc nach einem Tipp in „Mehr für die Auswahl“ geht deshalb an die Seite und hebt die Auswahl auf (nur mit Hardware-Tastatur relevant); der leere Raum über der Seite in „Text ändern“ (`--steady-lead`).
- Ob die Touch-Anpassung des Browsers (ein Tipp neben einem Knopf landet auf dem Knopf) auch bei Textfeld-Griffen stört; untersucht ist nur der Pin.
- Ob die Seiten nach dem Schwärzen auf einem langsamen Gerät kurz leer erscheinen.
- Exporte in Acrobat, macOS Vorschau und dem PDF-Viewer des Browsers, dazu ein unabhängig beschaffter echter Scan (`docs/T13-MVP-QA.md`).
