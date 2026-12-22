# Offene Punkte

Gesammelt am 2026-12-20 aus den Ticket-Dokus T11 bis T36, bevor sie entfernt wurden. Von etwa 175 Punkten waren rund 135 erledigt und 10 bewusst so entschieden (DESIGN.md, CONTEXT.md, ADR-009). Was hier steht, ist gegen den Code von heute geprüft, aber noch nicht angegangen. Zurückgestellt und hier nicht geführt: HEIC und PDF/A.

## Entscheidung beim Nutzer

- **Produktname:** Oberfläche, Seitentitel und Manifest heißen weiter „PDF-Editor“ (`src/i18n/de/shell.ts`, `index.html`, `public/manifest.webmanifest`); Klarsicht/Clearsheet steht nur in den Entwürfen unter `.impeccable/`.

## Technisch offen

- Gemessen an 40 LibreOffice-PDFs (26.8, je 20 aus Writer und aus DOCX, zehn Schriften, deutsche Geschäftstexte; `scripts/measure-missing-glyphs.mjs`, 2026-12-21): Von allen Absatz×Zeichen-Paaren fehlen 35 % (die Schriften sind Teilmengen), davon lassen sich 1,3 % aus einer anderen Teilmenge derselben Schrift holen; 16 der 40 PDFs haben mindestens einen solchen Fall. Nicht gemessen: PDFs aus Microsoft Word (nicht installiert).

- **Kennzeichnungen im Seiteninhalt:** In einer geschwärzten Datei werden die Kürzel der Ebenen neutral, nicht aber selbst erfundene Kennzeichnungen von Abschnitten (`/Akte_Meier BMC`). Programme schreiben dort meist `Span`, `Artifact` oder den Namen einer Formatvorlage.
- **Schwärzen in echten Formularen** (gemessen 2026-12-22 mit kg1, fw9, dod_character, W-4, 1040, I-9, Bonn und Marburg; je sechs ganze Wörter und neun Probebereiche): Wegen Formen, Verläufen, Bildern oder Feldern wird dort keine Seite mehr zum Bild. Offen bleibt:
  - Steht das geschwärzte Wort in einem Namen, den ein Programm selbst vergeben hat (Name einer eigenen Schrift, Formatvorlage oder Kennzeichnung), wird die Seite weiter zum Bild oder die Schwärzung abgelehnt.
  - Weiter zum Bild führen: Bilder in JBIG2, JPEG 2000 und Fax-Kodierung (Scans), Kachelmuster, durchscheinende Verläufe, Verläufe ohne Ausschnitt oder aus Netzen und Abtasttabellen, gestrichelte Kurven an der Kante, durchscheinende Umrandungen gefüllter Formen.
  - Text, der wirklich über ein gefundenes Wort gesetzt ist, geht mit, und der Balken zeigt es: ein zweiter Druck desselben Worts, Zeichen, die sich in der Höhe um mehr als 40 % überdecken, und ein Zeichen, das mehr als 70 % des Worts verdeckt. Hohe Klammern, hochkant und schräg gesetzter Text verlieren seit 2026-12-22 nur noch das gesuchte Wort. Wer eine hohe Klammer selbst schwärzt oder einen Rahmen über schrägen Text zieht, nimmt weiter die Zeilen daneben mit.
  - Seiten mit Schriften, die untereinander schreiben (Japanisch, Chinesisch), werden weiter zum Bild: Die Gegenprüfung liest diese Schriften nicht.
  - Wer Seiten löscht und danach schwärzt, bekommt weiter eine Absage (`export.sharedObjects`), wenn eine gelöschte und eine behaltene Seite dasselbe Bild nutzen: Bei einer gelöschten Seite ist alles Entfernte vertraulich, auch ein Bildteil, den nur sie zeigte.

## Auf echtem Gerät prüfen

- iPhone: Abbruch der Absatzfahrt beim Wischen; langer Druck („Auswählen“) und eine Gruppe mit dem Finger ziehen (Tippen, Umschalt+Tippen, Leiste und Ziehen per Zeiger prüft `e2e/group-webkit.spec.mjs` in WebKit; Playwrights WebKit kennt nur Tipps); Safari fokussiert beim Tippen keinen Knopf, Esc nach einem Tipp in „Mehr für die Auswahl“ geht deshalb an die Seite und hebt die Auswahl auf (nur mit Hardware-Tastatur relevant); der leere Raum über der Seite in „Text ändern“ (`--steady-lead`).
- Ob die Touch-Anpassung des Browsers (ein Tipp neben einem Knopf landet auf dem Knopf) auch bei Textfeld-Griffen stört; untersucht ist nur der Pin.
- Ob die Seiten nach dem Schwärzen auf einem langsamen Gerät kurz leer erscheinen.
- Exporte in Acrobat, macOS Vorschau und dem PDF-Viewer des Browsers, dazu ein unabhängig beschaffter echter Scan (`docs/T13-MVP-QA.md`).
