# T21 – Redesign „Folie über dem Original“

Grundlage: Impeccable-Critique vom 2026-12-03 (23/40, drei P1), Variantenvergleich im Artifact „PDF-Editor Richtungen“, gewählte Mischung [docs/design/mischung.html](design/mischung.html), Direction-Contract `.impeccable/surfaces/src-ui-app-tsx.md`. PRODUCT.md gilt vor allem hier.

## Ziel

Gelegenheitsnutzer erledigen „ausfüllen, unterschreiben, exportieren“ ohne Einarbeitung; Vielnutzer werden nicht langsamer. Die Oberfläche macht zwei Dinge sichtbar, die das Produkt ausmachen: Bearbeitungen liegen auf einer Folie über dem Original und werden beim Export fest in ein echtes PDF geschrieben; vorhandener Text wird wirklich geändert, mit ehrlichen Grenzen und Auswegen statt Sackgassen.

Die Entscheidung im Editor: *Was will ich an diesem Dokument tun?* Dafür braucht man die drei Aufgaben vorne und den Stand der Änderungen im Blick; die abschließende Aktion ist „Exportieren“.

## Entscheidungen (2026-12-03)

- Umfang: **alles in einem Zug**, Oberfläche und neue Funktionen. Reihenfolge der Tickets unten.
- T14-Regel „alle Werkzeuge direkt sichtbar“ wird ersetzt. Ausgleich für Vielnutzer: **Einzeltasten-Kürzel für alle Werkzeuge** (im Mehr-Menü angezeigt) und **das zuletzt aus „Mehr“ genutzte Werkzeug erscheint direkt in der Leiste**.
- „Unterschreiben“ = vorhandener **Stift mit Unterschrift-Voreinstellung** (dunkle Tinte, passende Strichstärke). Nichts Neues wird gespeichert.
- Produktname bleibt offen; neutral „PDF-Editor“.

## Grenzen, die nicht verletzt werden

- Kern bleibt framework-frei (ADR-004); jede Änderung läuft über den Befehlsstapel (ADR-002) und ist rückgängig zu machen.
- Kein Server, keine neue Speicherung außer Bedienkomfort pro Gerät (zuletzt genutztes Werkzeug), getrennt pro Browser.
- Accessible Names, auf die Smoke-Tests in `scripts/*-smoke.mjs` zugreifen, ändern sich nur zusammen mit den Tests im selben Ticket. `npm test`, `npm run lint`, `npm run build` und `npm run qa:ci` bleiben grün.
- Neue Funktionen mit asynchronem Prüfen, Vorschau oder Ansichtsumschaltung bekommen vorher einen ausdrücklichen Zustandstyp (Skill `implicit-state-machines`, Präventionsmodus).
- Tastatur und Screenreader bleiben Pflicht; Handy bis 390 px.

## Tägliche Jobs (Redesign-Prüfung)

| Job | Heute | Neu | Wirkung |
|---|---|---|---|
| Formular ausfüllen, Text setzen | „Text“ in Werkzeugzeile | „Ausfüllen“ vorne, Kürzel T | gleich/schneller |
| Unterschreiben | „Stift“ suchen | „Unterschreiben“ vorne, Kürzel U | schneller |
| Kommentieren | 💬-Knopf | „Kommentieren“ vorne, Kürzel K | gleich |
| Formen, Bild, Symbol, Stempel, Markieren, Radierer | direkt sichtbar | „Mehr“ + Kürzel + zuletzt genutzt in Leiste | Mausnutzer: ein Klick mehr beim ersten Mal, danach gleich |
| Schwärzen | Werkzeugzeile „Vertraulich“ | unter „Mehr“, Kürzel S, im Schwärzungsmodus eigene Leiste | ein Klick mehr, Kürzel gleich schnell |
| Originaltext korrigieren | „Textkorrektur“-Modus | „Text ändern“ vorne, Kürzel E | gleich, sichtbarer |
| Suchen, Zoom, Seiten | erste Zeile | obere Leiste, Seitenleiste links | gleich |
| Rückgängig, Strg+Z/Y/F/C/V | vorhanden | bleibt | gleich |

Nichts Tägliches fällt weg.

## Tickets

Jedes Ticket endet mit grünen Tests, Screenshot-Prüfung Desktop (1440 und 1280) und Handy (390), und einem eigenen Commit. Impeccable-Befehl in Klammern.

### T21.1 Visuelle Grundlage (`/impeccable document`-Vorarbeit, `polish`)
- Vite-Template-Reste aus `src/index.css` entfernen (`#root` mit 1440 px und `text-align:center`, `h1` 56 px, `--accent #aa3bff`).
- Tokens in einer Datei: Grund, Tinte, Graphit-Petrol (Shell), Folien-Türkis (Akzent, Fokusring), Petrol-Muster für vorgemerkte Schwärzung, Rot nur für endgültiges Schwärzen; Abstände, Radien, Dauer- und Easing-Tokens. Alle fünf Lila-Töne und der blaue Fokusring in `app.css` laufen auf diese Tokens.
- Schrift Figtree (selbst gehostet über `@fontsource`, kein Google-CDN), tabellarische Ziffern.
- Ein Icon-Satz (SVG, Strichstil der Bordkarte); Emoji (💬, 🗑, ⚠️, ✓, ＋, ⬚) ersetzen.
- Heller Grund als Standard; dunkles Schema bleibt als Variante der Tokens erhalten.

### T21.2 Leiste und Werkzeuge (`/impeccable distill`, `layout`)
- Obere Leiste als volle Shell-Fläche: links Datei-Menü (Öffnen, Entwürfe, Speichern, Seiten verwalten, Dokument-Infos), Mitte Ausfüllen · Unterschreiben · Kommentieren | Text ändern | Mehr, rechts Suche (Lupe, öffnet Feld unter der Leiste), Zoom (−, %, +, Breite), Rückgängig/Wiederholen, Exportieren. Bei 1280 px eine Zeile.
- „Mehr“: Formen, Bild, Symbol, Stempel, Markieren, Radierer, Schwärzen, Tabellen, OCR – jeweils mit Kürzel. Zuletzt aus „Mehr“ genutztes Werkzeug erscheint als fünfter Knopf in der Leiste (pro Gerät gemerkt).
- Einzeltasten-Kürzel (nur wenn kein Eingabefeld fokussiert ist): T, U, K, E, S, R (Rechteck), M (Markieren), … ; Strg+S speichert den Entwurf statt den Browser-Dialog zu öffnen.
- Seitenleiste links mit allen Seiten im festen Maßstab, Zoom-Knöpfe mit Namen („Verkleinern“, „Vergrößern“) und angesagtem Wert, „An Breite anpassen“.
- Kontextleiste der Textbox bleibt; Schriftauswahl bekommt ein Label.
- „Unterschreiben“ öffnet den Stift mit Unterschrift-Voreinstellung.

### T21.3 Klarheit, gesperrte Knöpfe, Texte (`/impeccable clarify`)
- Bei vorgemerkter Schwärzung: Exportieren, Seiten verwalten, Dokument, Text ändern nicht mehr stumm `disabled`, sondern `aria-disabled` mit Hinweis beim Klick; Satz in der Schwärzungsleiste „Zum Exportieren zuerst anwenden oder verwerfen.“ Dasselbe Muster für Zuschneiden und laufende Seitenaktionen.
- Schwärzungs-Bestätigung: ein Kernsatz, „Was passiert genau?“ aufklappbar, linksbündig, Knopf „Jetzt endgültig schwärzen“.
- Vorgemerkte Schwärzung als Petrol-Kreuzmuster, angewendet schwarz.
- Fachbegriffe in Alltagssprache (Export: „Struktur optimieren“, „gerastert“, „vektorbasiert“; Hinweis „Keine Risiken gefunden“ → „Geprüft: keine Probleme gefunden“ mit „Was wurde geprüft?“).
- Speicherhinweis: „Automatisch gespeichert · 10:42 · nur auf diesem Gerät“, Unverschlüsselt-Hinweis aufklappbar statt als erster Satz.
- Doppelte Zoom-Steuerung und gleichlautender Knopf „Zur Dokumentbearbeitung“ in zwei Modi auflösen.

### T21.4 Handy (`/impeccable adapt`)
- Kopfzeile: Menü, Dateiname, Lupe, Export. Unten Leiste mit Ausfüllen, Unterschreiben, Kommentieren, Text ändern, Mehr (je ≥ 44 px), Rückgängig/Wiederholen erreichbar.
- Seite beim Öffnen auf Breite eingepasst; Kommentar-Pins mit ≥ 44 px Trefferfläche; Dokument bekommt den größten Teil der Höhe.

### T21.5 Start und Entwürfe (`/impeccable onboard`)
- Startseite: „Deine PDF verlässt dieses Gerät nicht.“, Drei-Schritte-Zeichnung Original → Folie → fertiges PDF, zweite Aussage „Vorhandenen Text wirklich ändern – nicht nur überdecken“, Ablagefläche und „PDF öffnen“, „Zuletzt bearbeitet“.
- Gleichnamige Entwürfe unterscheidbar (Seitenzahl, Datum, ggf. laufende Nummer); Löschen mit eigenem Dialog statt `window.confirm`.
- Seitentitel zeigt den Dateinamen.

### T21.6 Folie (neu)
- Panel „Auf der Folie“ rechts, einklappbar: Liste aller Bearbeitungen (Textfeld, Unterschrift, Kommentar, Form, Bild, Originaltext geändert, Schwärzung vorgemerkt) mit Seite und Sprung. Quelle ist der vorhandene Dokumentzustand, keine zweite Wahrheit.
- Schalter „Folie abheben – Original ansehen“: reine Ansicht, blendet alle Bearbeitungen aus und zeigt bei Originaltext-Änderungen den alten Stand; keine Bearbeitung in diesem Zustand. Zustandstyp vorher festlegen.
- Feine Folienkante (Türkis) an Bearbeitungen.
- Export-Dialog „Änderungen ins PDF schreiben“: Kernsatz, Zusammenfassung („1 Feld ausgefüllt · 1 Unterschrift · 1 Kommentar · 1 Originaltext geändert“), Vorprüfung, Dateigröße, Passwort, Knopf „‹Dateiname› herunterladen“.

### T21.7 Text ändern: Platz, Auswege, automatische Prüfung (neu)
- Beim Öffnen eines Absatzes: „Noch etwa N Zeilen Platz · ca. M Zeichen“.
- Passt nicht: Kernsatz + Auswege „Etwas enger setzen“ (Zeichenabstand/Größe um höchstens wenige Prozent, nur auf Klick, Vorschau), „Absätze darunter nachrücken“ (nur wenn unten auf der Seite Platz ist; folgende Absätze rücken gemeinsam, nur diese Seite; eigene Bestätigung), „Als Textfeld darüberlegen“ (mit Hinweis, dass der alte Text darunter bleibt), „Kürzer formulieren“.
- Seite nicht änderbar (Formular, gedreht, zugeschnitten): Grund + „Stattdessen Textfeld darüberlegen“.
- Automatische Prüfung beim Verlassen des Absatzes ersetzt „In PDF prüfen“/„Übernehmen“; Ergebnis „Geprüft · passt“ und Eintrag auf der Folie. Fehlgeschlagene Prüfung bleibt als offener Entwurf mit Grund sichtbar. Zustandstyp für Entwurf → prüfend → geprüft/abgelehnt vorher festlegen.
- Bestehende Garantien bleiben: nur der Kandidat aus dem Worker kann übernommen werden; alles ein rückgängig machbarer Befehl.

### T21.8 Fehlende Zeichen aus derselben Schrift (neu)
- Fehlt ein Zeichen in der Schrift des Absatzes, wird dokumentweit nach derselben Schrift gesucht (Grundname ohne Teilmengen-Präfix **und** identische Umrisse gemeinsamer Glyphen). Gefunden: Zeichen wird still verwendet, die Schrift als zusätzliche Ressource auf die Seite übernommen.
- Nicht gefunden: automatisch Ersatzvorschlag („ß → ss“, typografische → gerade Anführungszeichen); sonst kein Knopf.
- Suche im Worker, gecacht, nur Schriften mit passendem Namen; große PDFs (T20) dürfen nicht spürbar langsamer werden.
- Vorher am Korpus messen, wie oft der Fall auftritt; Ergebnis hier nachtragen.
- **Messung (4.12.2026):** `node scripts/measure-missing-glyphs.mjs` prüft für jeden nachgewiesenen Absatz 87 Probezeichen (Buchstaben, Ziffern, Umlaute, ß, übliche Satzzeichen) mit demselben Code wie der Worker; identische Dateien zählen einmal.
  - Lokale Fixtures: 151 verschiedene PDFs (synthetische Fixtures, `qa-artifacts/`, vor allem Exporte der App mit Standard-14-Schriften oder einer einzigen eingebetteten Teilmenge), 456 Absätze: 3896 fehlende Absatz×Zeichen-Paare, davon **0** in derselben Schrift anderswo im Dokument (0 von 150 PDFs; nur das eigens gebaute Fixture `zwei-teilmengen.pdf` trifft, 16 Paare).
  - Echter Korpus (`npm run fixtures:real`, `tests/fixtures/real/`: kg1.pdf, fw9.pdf, dod_character.pdf): nur `dod_character.pdf` hat nachgewiesene Absätze (1 Seite, 14 Absätze, 496 fehlende Paare, **0** aus derselben Schrift). `kg1.pdf` (verschlüsselt) und `fw9.pdf` (XFA) lehnt die Textkorrektur grundsätzlich ab.
  - Ergebnis: Der Fall tritt in keinem vorhandenen PDF auf; die Funktion ist deshalb schlank gebaut. Der echte Korpus ist klein und enthält keine Word-/LibreOffice-PDFs mit mehreren Teilmengen derselben Schrift; dafür eigene Dateien messen: `node scripts/measure-missing-glyphs.mjs pfad/oder/ordner`.
- **Umgesetzt:** `sameFont.ts` (Name ohne Teilmengen-Präfix, Umrissvergleich gemeinsamer Glyphen, Suche nur in Schriften mit passendem Namen, höchstens 48 gelesene Schriften, Cache je Dokument im Worker), `previewBlock` nimmt eine gefundene Teilmenge als zusätzliche Schriftressource nur auf diese Seite (Kopie der Ressourcen, ein Befehl, rückgängig); die Ergebnisprüfung beweist den neuen Text wie jeden anderen. Ersatzvorschläge `substitute.ts` (ß → ss, Umlaute → ae/oe/ue, typografische → gerade Anführungszeichen, Striche → Bindestrich, … → ..., Sonderleerzeichen → Leerzeichen, Ligaturen), nur wenn die Schrift den Ersatz hat. Dauer der Suche: 400-Seiten-PDF aus `large-document-smoke` 1–2 ms, 400 Seiten mit je eigener Teilmenge derselben Schrift 30–60 ms (erst beim tatsächlichen Fehlen, danach aus dem Cache unter 1 ms; `--timing`).

### T21.9 Tastatur, Screenreader, Abschluss (`/impeccable harden`, `polish`)
- Namen und Rollen: Zoom, Schriftauswahl, Kommentar, Suchen (Label = sichtbarer Text), Entwürfe als Menü-Muster.
- Fokusreihenfolge und Fokus-Rückgabe in allen neuen Panels und Popovers.
- Kleinkram aus der Critique: lose „0“ im Seitenmanager, Gruppen-Labels ≥ 12 px, Statuszeile mit Randabstand.
- Abschluss: Impeccable-Finish-Review gegen den Direction-Contract, danach DESIGN.md aus dem gebauten Stand (Impeccable `document`), erneute `/impeccable critique` mit Vergleich zu 23/40.

## Ergebnis (4.12.2026)

Commits auf `claude/t21-redesign-620588`:

| Ticket | Commit | Inhalt |
|---|---|---|
| T21.1 | `13c4778` | Tokens (`src/ui/tokens.css`), Figtree, Icon-Satz (`src/ui/Icon.tsx`), Emoji und Vite-Reste weg |
| T21.2 | `11ba5fd` | Eine Shell-Leiste mit drei Aufgaben, „Mehr“, Einzeltasten, zuletzt genutztes Werkzeug, Seitenleiste |
| T21.3 | `2e0dc50` | Gesperrte Knöpfe sagen warum, Schwärzen klarer, Alltagssprache, Speicherstatus |
| T21.4 | `4413172` | Handy mit Tab-Leiste unten, Seite auf Breite, schwebende Leisten neben der Seite |
| T21.5 | `12ed8ab` | Startseite, unterscheidbare Entwürfe, eigener Lösch-Dialog |
| T21.6 | `799944d` | Panel „Auf der Folie“, Folie abheben, Export „Änderungen ins PDF schreiben“ |
| T21.7 | `86d5d24` | Text ändern: Platz, Auswege, automatische Prüfung |
| T21.8 | `1d2405c` | Fehlende Zeichen aus derselben Schrift, Ersatzvorschläge |
| T21.9 | `83d5dde` | Tastatur, Screenreader, offene Fehler, Kontrasttest |
| T21.9 | Abschluss-Commit | Finish-Review gegen den Direction-Contract, Polish, `DESIGN.md`, neue Critique |

**Critique:** alt 23/40 (2026-12-03, drei P1) → neu **27/40** (2026-12-04, `.impeccable/critique/2026-12-04T11-48-59Z__src-ui-app-tsx.md`, Methode dual-agent wie zuvor). Die drei alten P1 sind behoben bzw. weitgehend behoben (Werkzeugwand, gesperrte Knöpfe ohne Grund, Handy). Neu als P1: Objekte auf der Seite entstehen nur per Zeiger; „Text ändern“ bricht Layout und Bildsprache.

**Finish-Review (Contract-Urteil):** THESIS erfüllt, Folie im Editor aber nur als feine Kante sichtbar · OWN-WORLD erfüllt (Rot bei „Passt nicht“ im Review auf Bernstein umgestellt) · STORY erfüllt, Abschluss nach dem Download schwach · FIRST VIEWPORT erfüllt bei 1440/1280, „Text ändern“ weicht ab (eigener Zoom, eigene Seitenliste) · FORM erfüllt · FINISH: Review, Urteil, `DESIGN.md` liegen vor; ausgelieferte Rastergrafiken gibt es keine (`public/`, `src/` und `dist/` ohne PNG/JPG/WebP/GIF, keine eingebetteten Raster-Data-URLs; PNGs entstehen nur zur Laufzeit beim Schwärzen und für Stempel). Der ungenutzte Vite-Rest `public/icons.svg` wurde entfernt. Screenshots: `qa-artifacts/t21/t21.9b-*` (1440, 1280, 768, 390, hell und dunkel).

## Offene Punkte

- Produktname.
- T21.8: Lokal und im echten Korpus kein Fall (siehe T21.8); aussagekräftig wären Word-/LibreOffice-PDFs mit mehreren Teilmengen derselben Schrift (`node scripts/measure-missing-glyphs.mjs <pfad>`).
- Englische Oberfläche ist weiterhin gefordert, aber nicht Teil von T21; neue Texte so anlegen, dass eine spätere Übersetzungsschicht sie findet.

Gesammelt aus den Tickets T21.1–T21.9 (je ein Satz, Ticket in Klammern):

- Handy-Tab-Leiste: Beschriftung 10,5 px statt mindestens 12 px, weil „Unterschreiben“ und „Kommentieren“ bei 12 px auf 390 px kollidieren; kürzere Namen würden die Kernaufgabe umbenennen – Entscheidung offen (T21.4, T21.9).
- Neue Textfelder, Kommentare, Formen und Schwärzungsbereiche lassen sich nur mit Zeiger setzen; ein Tastaturweg (Werkzeug + Enter setzt in die sichtbare Mitte) fehlt (Critique T21.9, P1).
- „Text ändern“ hat eigenen Zoom, eigene Seitenliste, zwei Überschriften, viel Anleitungstext, eine Legende und zeigt Überlauftext rot über dem nächsten Absatz; Folienzähler zählt offene Entwürfe nicht (Critique T21.9, P1).
- Die Folie ist im Editor nur als 1-px-Kante sichtbar, im dunklen Schema kaum; ein Bewegungsmoment für Abheben/Einschreiben fehlt, ebenso eine Animation beim Ein-/Ausklappen des Panels (T21.6, Critique T21.9).
- Der Sperr-Hinweis am Export verdeckt in der Schwärzen-Leiste die lösenden Knöpfe und bleibt auf Touch stehen; der Hinweisstreifen wiederholt den Leistentext (Critique T21.9).
- Nach dem Download fehlt ein „Fertig“-Zustand; „Zeichnung löschen“ steht als großer Knopf in der Fußzeile; „Speichern“ im Dateimenü ist neben Autosave missverständlich (Critique T21.9).
- Einzeltasten-Kürzel lassen sich nicht abschalten (WCAG 2.1.4) (Critique T21.9).
- Bei 768 px überdeckt ein geöffnetes Folien-Panel die Seite, weil die Breite beim Öffnen des Panels nicht neu eingepasst wird; allgemein wird nur beim Öffnen und beim Wechsel aufs Handy eingepasst (T21.4, T21.9).
- Textbox-Minileiste (B/I/U, Größe) ist auf Touch unter 44 px und kann bei 390 px bündig am rechten Rand stehen; die Formleiste ist auf dem Desktop zu breit für den Streifen neben der Seite (T21.4).
- Der Scrim auf dem Handy dimmt die zweite Leistenzeile (Zoom/Verlauf) nicht mit (T21.9).
- Schwärzungs-Bestätigung ohne Miniatur der Seite; Füllwahl bleibt `<select>` statt Segment (T21.3).
- Miniaturen der Seitenleiste aktualisieren sich nicht bei Seitenänderungen innerhalb derselben Seitenzahl (T21.2).
- Laufende Nummer gleichnamiger Entwürfe ist nicht gespeichert und rückt nach dem Löschen des ältesten nach; die Startseite zeigt keine Miniaturen (T21.5).
- „Folie abheben“ zeigt bei Originaltext-Änderungen den alten Stand, andere Änderungen werden nur ausgeblendet (gewollt, aber nicht „rückgerechnet“) (T21.6).
- „Geprüft · passt“ erscheint ohne eigenen Bewegungsmoment; offene Entwürfe leben nur, solange Text ändern offen ist; Wechsel über die Leiste schließt ohne Frage (T21.7).
- Beim Nachrücken bekommt der verschobene aktive Absatz eine neue Kennung, sein Editor kann während der Neuanalyse kurz neu montieren (T21.9).
- Fehlende Zeichen: gesucht wird nur in derselben PDF-Quelle und nicht in Form-XObjects; offene Entwürfe auf anderen Seiten zeigen nur den allgemeinen Grund (T21.8).
- `focus-smoke` hängt gelegentlich (1 von 8 Läufen im Abschluss, erster qa:ci-Lauf rot durch Zeitüberschreitung): nach dem Wechsel auf 390 px öffnet Enter auf dem Folie-Zähler das Sheet manchmal nicht; vermutlich ein Wettlauf mit dem Panel-Reset beim Breitenwechsel – App oder Test prüfen (T21.9).
- Kein echtes Handy getestet, nur Edge mit emuliertem Viewport und Touch (T21.4).
- Lint-Warnung „unused eslint-disable“ in `src/ui/useMovableBar.ts` (bestand vor T21).
- Die Schriftschnitt-Knöpfe zeigen bewusst die Buchstaben B/I/U statt Icons (typografische Konvention, in `DESIGN.md` festgehalten) (T21.9).
