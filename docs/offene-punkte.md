# Offene Punkte

Gesammelt am 2026-12-20 aus den Ticket-Dokus T11 bis T36, bevor sie entfernt wurden. Von etwa 175 Punkten waren rund 135 erledigt und 10 bewusst so entschieden (DESIGN.md, CONTEXT.md, ADR-009). Was hier steht, ist gegen den Code von heute geprüft, aber noch nicht angegangen. Zurückgestellt und hier nicht geführt: HEIC und PDF/A.

## Entscheidung beim Nutzer

- **Produktname:** Oberfläche, Seitentitel und Manifest heißen weiter „PDF-Editor“ (`src/i18n/de/shell.ts`, `index.html`, `public/manifest.webmanifest`); Klarsicht/Clearsheet steht nur in den Entwürfen unter `.impeccable/`.

## Technisch offen

- Gemessen an 40 LibreOffice-PDFs (26.8, je 20 aus Writer und aus DOCX, zehn Schriften, deutsche Geschäftstexte; `scripts/measure-missing-glyphs.mjs`, 2026-12-21): Von allen Absatz×Zeichen-Paaren fehlen 35 % (die Schriften sind Teilmengen), davon lassen sich 1,3 % aus einer anderen Teilmenge derselben Schrift holen; 16 der 40 PDFs haben mindestens einen solchen Fall. Nicht gemessen: PDFs aus Microsoft Word (nicht installiert).

- **Kennzeichnungen im Seiteninhalt:** In einer geschwärzten Datei werden die Kürzel der Ebenen neutral, nicht aber selbst erfundene Kennzeichnungen von Abschnitten (`/Akte_Meier BMC`). Programme schreiben dort meist `Span`, `Artifact` oder den Namen einer Formatvorlage.
- **Schwärzen in echten Formularen abgelehnt** (gemessen 2026-12-22, Probebereiche von 60 × 12 pt; es wird jeweils nichts angewendet):
  - `kg1.pdf`, Seiten 1 und 2: Beide werden zum Bild, weil die Breite eines Zeichens nicht nachgewiesen ist (`redaction.content.widthCharacterNotEstablished`; auf Seite 1 im Seiteninhalt, auf Seite 2 in einer Anmerkung). Sie teilen sich das Logo der Familienkasse (`Im0`), und `sanitizeRedactedSource` lehnt ein Bild ab, das eine zum Bild gewordene und eine erhaltene Seite nutzen (`export.sharedObjects`).
  - I-9 (uscis.gov), alle 4 Seiten: Auf den Seiten 1 und 2 meldet die Gegenprüfung Schriftreste (Breite und CIDSet nicht mehr benutzter Zeichen), auf 3 und 4 scheitert das genaue Entfernen an einem Objekt in einer Feld-Darstellung (`redaction.file.unsupportedObject`). Der Umweg über das Bild endet auf 1, 3 und 4 am geteilten Siegel, auf 2 an der Gegenprüfung.
  - Wohnungsgeberbestätigung Bonn: ein Bereich über einem Bild oder Formobjekt, das auch an anderer Stelle gezeigt wird.
  - Denkbare Wege: die Ursachen der Umwege beheben (Zeichenbreite, Schriftreste), und Seiten, die sich ein Objekt mit einer Bildseite teilen, nach Ansage ebenfalls zum Bild machen. Die Sperre selbst bleibt.

## Auf echtem Gerät prüfen

- iPhone: Abbruch der Absatzfahrt beim Wischen; langer Druck („Auswählen“) und eine Gruppe mit dem Finger ziehen (Tippen, Umschalt+Tippen, Leiste und Ziehen per Zeiger prüft `e2e/group-webkit.spec.mjs` in WebKit; Playwrights WebKit kennt nur Tipps); Safari fokussiert beim Tippen keinen Knopf, Esc nach einem Tipp in „Mehr für die Auswahl“ geht deshalb an die Seite und hebt die Auswahl auf (nur mit Hardware-Tastatur relevant); der leere Raum über der Seite in „Text ändern“ (`--steady-lead`).
- Ob die Touch-Anpassung des Browsers (ein Tipp neben einem Knopf landet auf dem Knopf) auch bei Textfeld-Griffen stört; untersucht ist nur der Pin.
- Ob die Seiten nach dem Schwärzen auf einem langsamen Gerät kurz leer erscheinen.
- Exporte in Acrobat, macOS Vorschau und dem PDF-Viewer des Browsers, dazu ein unabhängig beschaffter echter Scan (`docs/T13-MVP-QA.md`).
