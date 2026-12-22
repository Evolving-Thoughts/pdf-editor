# Offene Punkte

Gesammelt am 2026-12-20 aus den Ticket-Dokus T11 bis T36, bevor sie entfernt wurden. Von etwa 175 Punkten waren rund 135 erledigt und 10 bewusst so entschieden (DESIGN.md, CONTEXT.md, ADR-009). Was hier steht, ist gegen den Code von heute geprüft, aber noch nicht angegangen. Zurückgestellt und hier nicht geführt: HEIC und PDF/A.

## Entscheidung beim Nutzer

- **Produktname:** Oberfläche, Seitentitel und Manifest heißen weiter „PDF-Editor“ (`src/i18n/de/shell.ts`, `index.html`, `public/manifest.webmanifest`); Klarsicht/Clearsheet steht nur in den Entwürfen unter `.impeccable/`.

## Technisch offen

- Gemessen an 40 LibreOffice-PDFs (26.8, je 20 aus Writer und aus DOCX, zehn Schriften, deutsche Geschäftstexte; `scripts/measure-missing-glyphs.mjs`, 2026-12-21): Von allen Absatz×Zeichen-Paaren fehlen 35 % (die Schriften sind Teilmengen), davon lassen sich 1,3 % aus einer anderen Teilmenge derselben Schrift holen; 16 der 40 PDFs haben mindestens einen solchen Fall. Nicht gemessen: PDFs aus Microsoft Word (nicht installiert).

- **Kennzeichnungen im Seiteninhalt:** In einer geschwärzten Datei werden die Kürzel der Ebenen neutral, nicht aber selbst erfundene Kennzeichnungen von Abschnitten (`/Akte_Meier BMC`). Programme schreiben dort meist `Span`, `Artifact` oder den Namen einer Formatvorlage.
- **Schwärzen in echten Formularen** (gemessen 2026-12-22 mit kg1, fw9, dod_character, W-4, 1040, I-9, Bonn und Marburg, zwei Probebereiche von 60 × 12 pt auf bis zu fünf Seiten): Keins wird mehr abgelehnt. Offen bleibt:
  - Eine zum Bild gewordene Seite, wo ein übergeordnetes Feld seinen Wert behielte oder die Darstellung eines Nachbarfelds in den Bereich malt (kg1 Seiten 2 und 3), wo eine gefüllte Form die Kante kreuzt (dod_character) und wo ein Hinweistext das geschwärzte Wort wiederholt (I-9 Seite 1).
  - Wer alle Treffer eines Wortes schwärzt, bekommt eine Absage, wenn unter den Bereichen auch ein Wort mit Klammer liegt (kg1 „Familienkasse“: „(zu“, W-4 „withholding“: „(If“). Die Gegenprüfung sucht auch in den rohen Zeichenanweisungen, und dort begrenzen runde Klammern jeden Text; ein harmloses `(zu …)` auf einer anderen Seite sieht deshalb wie der Rest aus. Gemessen: Ohne diese Fehlalarme gehen beide durch. Eine Änderung an `canary.ts` braucht einen ausdrücklichen Auftrag.
  - Wer Seiten löscht und danach schwärzt, bekommt weiter eine Absage (`export.sharedObjects`), wenn eine gelöschte und eine behaltene Seite dasselbe Bild nutzen: Bei einer gelöschten Seite ist alles Entfernte vertraulich, auch ein Bildteil, den nur sie zeigte.

## Auf echtem Gerät prüfen

- iPhone: Abbruch der Absatzfahrt beim Wischen; langer Druck („Auswählen“) und eine Gruppe mit dem Finger ziehen (Tippen, Umschalt+Tippen, Leiste und Ziehen per Zeiger prüft `e2e/group-webkit.spec.mjs` in WebKit; Playwrights WebKit kennt nur Tipps); Safari fokussiert beim Tippen keinen Knopf, Esc nach einem Tipp in „Mehr für die Auswahl“ geht deshalb an die Seite und hebt die Auswahl auf (nur mit Hardware-Tastatur relevant); der leere Raum über der Seite in „Text ändern“ (`--steady-lead`).
- Ob die Touch-Anpassung des Browsers (ein Tipp neben einem Knopf landet auf dem Knopf) auch bei Textfeld-Griffen stört; untersucht ist nur der Pin.
- Ob die Seiten nach dem Schwärzen auf einem langsamen Gerät kurz leer erscheinen.
- Exporte in Acrobat, macOS Vorschau und dem PDF-Viewer des Browsers, dazu ein unabhängig beschaffter echter Scan (`docs/T13-MVP-QA.md`).
