# T22 – Findings der Critique 27/40 umsetzen

Grundlage: `.impeccable/critique/2026-12-04T11-48-59Z__src-ui-app-tsx.md` (27/40, zwei P1, drei P2), Direction-Contract `.impeccable/surfaces/src-ui-app-tsx.md`, `DESIGN.md`, `docs/t21-redesign.md`. Auftrag des Nutzers (2026-12-04): alle Findings mit ihren Vorschlägen umsetzen.

## Entscheidungen (2026-12-04)

- Critique-Frage 2: „Text ändern“ bleibt ein eigener Modus, aber im normalen Editor-Rahmen (Seitenleiste, Leistenzoom, Kürzel, Esc wie im Editor).
- Critique-Frage 3: „Unterschreiben“ bekommt eine Unterschriftsfläche und eine lokal gespeicherte Unterschrift, die man wieder setzen und löschen kann. Ehrlich benannt: unverschlüsselt in diesem Browser, wie Entwürfe.
- Größe per Tastatur (T22.1): kein neues Umschalt+Pfeil-Verhalten. Umschalt+Pfeil bleibt 10-pt-Verschieben (bestehende Funktion); Größe geht per Tab zum Eck-Griff und Pfeilen. Die Größenänderung stand nicht in der Critique.
- Einzeltasten-Kürzel werden abschaltbar (WCAG 2.1.4); die Kürzel-Übersicht ist der Hilfe-Einstieg.
- **Offen, Entscheidung beim Nutzer:** 10,5-px-Beschriftung der Handy-Tabs (Kernaufgaben umbenennen oder Ausnahme behalten). Wird in T22 nicht angefasst.

## Grenzen

Wie T21: Kern framework-frei (ADR-004), jede Änderung über den Befehlsstapel (ADR-002) und rückgängig zu machen; keine neue Speicherung außer Bedienkomfort pro Gerät und der gespeicherten Unterschrift (T22.5); Accessible Names nur zusammen mit den Smoke-Tests ändern; Tastatur, Screenreader und Handy bis 390 px bleiben Pflicht; neue asynchrone oder gespeicherte Zustände bekommen vorher einen ausdrücklichen Typ (Skill `implicit-state-machines`). Pro Ticket: `npm test`, `npm run lint`, `npm run build`, `npm run qa:ci` grün, Screenshots 1440/1280/768/390 hell und dunkel, ein Commit.

## Tickets

### T22.1 Objekte per Tastatur, Kürzel abschaltbar (`/impeccable harden`)
- Aktives Werkzeug + Enter (auf der Seite bzw. am Werkzeugknopf) setzt Textfeld, Kommentar, Form oder Schwärzungsbereich in die sichtbare Seitenmitte und fokussiert es; Pfeile verschieben (vorhanden), Umschalt+Pfeile verschieben weiter in 10-pt-Schritten; Größe per Tastatur über die Eck-Griffe. Ein Befehl, rückgängig zu machen.
- Einzeltasten-Kürzel abschaltbar (Einstellung pro Gerät), Kürzel-Übersicht als Hilfe-Einstieg (Taste „?“ und Eintrag im Datei- oder Mehr-Menü); Übersicht nennt auch Strg-Kürzel.

### T22.2 Schwärzen: Auswahl, Suche, Ansicht (`/impeccable layout`)
- Schwärzen aus markiertem Text und aus Suchtreffern, inklusive „Alle Treffer schwärzen“ (vormerken, nicht sofort anwenden).
- Sperrgrund so verankern, dass er die lösenden Knöpfe nicht verdeckt; auf Touch schließbar.
- Hinweisstreifen (Original/Entwürfe enthalten weiter vertrauliche Inhalte) in den Bestätigungsdialog statt dauerhaft über der Seite.
- Kein Zuletzt-Slot für Werkzeuge mit eigener Leiste (Schwärzen); der Zuletzt-Slot verschiebt die Leiste nicht (fester Platz).
- Bestätigung für Vielnutzer verkürzen, ohne die Endgültigkeit zu verstecken (z. B. Kernsatz und Knopf sofort, Details aufklappbar, Fokus auf „Abbrechen“).

### T22.3 Text ändern im Editor-Rahmen (`/impeccable distill`, dann `clarify`)
- Seitenleiste und Leistenzoom behalten, eigene Seitenliste und eigenen Zoom entfernen.
- Ein Name („Text ändern“), eine Überschrift; Anleitung auf einen Satz plus „Mehr dazu“.
- Legende am Absatz statt als Kasten, in Alltagssprache.
- Überlauf abschneiden oder schraffieren statt über den nächsten Absatz drucken.
- Offene Entwürfe zählen auf der Folie als eigene Gruppe („offen“).
- Globale Kürzel und Esc wie im Editor.
- Umgesetzt (T22.3): Das Panel gibt nur seine eigene Navigation ab und zeigt die Seite weiter einzeln mit eigener Vorschau und eigenem Worker-Kandidaten (kein Umbau in `.pages`); Seitenleiste und Leistenzoom steuern es über `SourceControls`. Werkzeug, Leistenknopf, Strg+F und Suche beenden „Text ändern“ jetzt wie „Text ändern beenden“ (erst prüfen, offene Änderungen erfragen) statt sie still zu verwerfen.

### T22.4 Folie sichtbar machen (`/impeccable animate`)
- Kräftigere Folienkante bzw. leichter Folienton über bearbeiteten Seiten, auch im Dunkelmodus.
- Griff an der Seitenkante zum Abheben (zusätzlich zum Schalter im Panel).
- Abheben und Wieder-Auflegen als ein Bewegungsmoment mit den Tokens aus `DESIGN.md`; Panel ein-/ausklappen animiert; reduzierte Bewegung = kürzer und nur Deckkraft, nicht aus.
- Panel-Fuß ohne dauerhafte Wiederholung des Export-Satzes; bei 768 px neu einpassen, wenn das Folien-Panel öffnet.
- Umgesetzt (T22.4): Folienblatt über bearbeiteten Seiten (Kante `--foil-sheet-edge` ≥ 3:1, Ton `--on-page-foil-tone`, umgeschlagene Ecke) mit der Ecke als Knopf `.foil-grip` („Folie abheben“ / „Folie wieder auflegen“, derselbe `LiftState` wie der Schalter). Abheben: Blatt, Griff und Bearbeitungen gleiten um `--foil-lift` (neu), das Blatt wird blass und wirft `--shadow-pop`. Panel gleitet in der Breite (`--foil-panel-w`), Handy-Sheet fährt hoch. Export-Satz nur noch im leeren Zustand. Öffnen auf schmalen Desktops passt die Seite ein (wenn sie passte oder ≤ 100 % hatte) und hält die Lesestelle; Schließen gibt den Zoom zurück. `.pages` oben 24 px Luft für das gehobene Blatt.

### T22.5 Unterschrift mit Fläche und Speicher (neu)
- Zustand vorher festlegen (keine / wird gezeichnet / gespeichert / wird gesetzt; Speicherfehler).
- „Unterschreiben“ öffnet eine Unterschriftsfläche (Dialog/Sheet) zum Zeichnen; „Speichern und setzen“ legt sie auf der Seite ab (verschiebbar, skalierbar, ein Befehl).
- Gespeicherte Unterschrift lokal pro Browser, ehrlich als unverschlüsselt benannt; wieder setzen mit einem Klick, löschen mit eigenem Dialog. Freihandstift bleibt unter „Mehr“ erreichbar.
- Tastatur: Fläche hat Alternative (z. B. getippter Name in Schreibschrift), damit Unterschreiben nicht nur per Zeiger geht.
- Umgesetzt (T22.5): „Unterschreiben“ (Leiste, Handy-Tab, U) öffnet ohne gespeicherte Unterschrift die Unterschriftsfläche (`SignatureDialog`, Handy volles Sheet), mit gespeicherter ein Menü „Gespeicherte Unterschrift setzen“ (mit Vorschau) · „Neue Unterschrift“ · „Gespeicherte Unterschrift löschen …“ (`ConfirmDialog`). Fläche: Zeichnen (Zeiger/Finger/Stift) oder Tippen (Name in Caveat, als Glyphen-Umriss), Tinte Dunkelblau/Schwarz, „Auf diesem Gerät merken“ standardmäßig aus. „Setzen“ macht die Unterschrift bereit: Klick auf die Seite setzt sie dort (sie folgt dem Zeiger blass), Enter in die Mitte der sichtbaren Seite. Auf der Seite ist sie eine Form `shape: 'signature'` (Vektor, Eck-Griffe mit festem Seitenverhältnis, Drehen, Pfeile, ein Befehl), auf der Folie „Unterschrift“. Gemerkt wird in einer eigenen IndexedDB `pdf-editor-signature` (≤ 256 KB, ≤ 3000 Punkte), Zustand `MemoryState` (lädt / keine / vorhanden / Fehler beim Lesen, Speichern, Löschen) mit Warteschlange; die Fläche hat `PadState` (leer / zeichnet / gezeichnet / getippt / wird vorbereitet / Fehler). Der Freihandstift heißt „Stift“ (F) unter „Mehr“.

### T22.6 Ende der Reise, Handy, Kleinkram (`/impeccable clarify`, `adapt`)
- Fertig-Zustand nach dem Download: „Fertig – liegt in deinem Download-Ordner. Nichts wurde hochgeladen.“
- „Zeichnung löschen“ klein und weg von der Tab-Leiste; „Speichern“ im Dateimenü klar von automatischem Speichern und Export abgegrenzt.
- Kommentar nicht nur als nummerierte Kachel (Vorschau des Textes an der Notiz).
- Handy: Exportieren in Daumenreichweite; Zeichenleiste nicht über dem unteren Seitendrittel; Textbox-Minileiste auf Touch ≥ 44 px und nicht bündig am Rand.
- „Leiste ziehen“ bricht in der Spaltenform nicht um; leere rechte Startspalte bei 1440 ohne Entwürfe füllen oder schließen.
- Umgesetzt (T22.6): Nach dem Download wird der Export-Dialog zum Fertig-Zustand (`ExportStep` `done`, Status-Region, Fokus auf „Schließen“): „Fertig – liegt in deinem Download-Ordner.“ / „Nichts wurde hochgeladen.“ plus Dateiname. „Zeichnung löschen“ steht klein am Ende der Zeichenleiste statt in der Fußzeile; das Dateimenü heißt „Entwurf jetzt speichern“ (Strg+S) mit dem Satz „Geschieht auch automatisch und bleibt auf diesem Gerät. Die PDF-Datei entsteht erst beim Exportieren.“ Kommentar-Pins zeigen die erste Zeile der Notiz daneben (`--on-page-ink` neu). Handy: „Exportieren“ rechts in der Speicherzeile über den Tabs; die Zeichenleiste dockt oben an (die Seite beginnt darunter; die Formleiste bleibt unten); die Suche ist ein kompaktes Sheet über den Tabs, der Treffer wird darüber gezeigt; die Textbox-Minileiste hat auf Touch 44-px-Ziele, Element-Leisten halten 8 px Randabstand. In der Spaltenform zeigt der Griff nur Punkte (Name und Tooltip bleiben). Ohne Entwürfe füllt die Ablagefläche die rechte Startspalte. Zusätzlich aus T22.1–T22.5: Leiste 1280–1439 mit Puffer (Dateiknopf ≥ 196 px, „Breite“ als Icon, rund 15 px Luft in allen Modi); nach Wahl aus „Mehr“ liegt der Fokus auf dem Knopf des Werkzeugs, Enter setzt; Formen heißen für Screenreader deutsch (`shapeName`: Rechteck, Ellipse, Linie, Pfeil, Markierung, Unterschrift).

### T22.7 Abschluss
- Erneute `/impeccable critique`, Vergleich mit 27/40; `DESIGN.md` nachziehen; offene Punkte hier nachtragen.
- Umgesetzt (T22.7): Vorlauf-Fix WCAG 2.4.3 – auf dem Handy (≤ 640 px) wird „Exportieren“ in der Fußzeile nach dem Speicherstatus gerendert statt in der Kopfleiste (`ExportButton` aus `TopBar.tsx`, `BarDocument.exportInFooter`); sichtbar unverändert rechts über den Tabs, die Fokus-Reihenfolge folgt jetzt der sichtbaren (editor-layout-smoke prüft Ort und DOM-Reihenfolge). Critique `.impeccable/critique/2026-12-04T20-06-24Z__src-ui-app-tsx.md`, DESIGN.md nachgezogen.

## Ergebnis

Critique 2026-12-04T20-06-24Z (dual-agent: Design-Review und Detektor/Browser-Overlay isoliert, Synthese im Abschluss-Agenten): **30/40, Good (unterer Rand)**, vorher 27/40. P0 0, P1 3, P2 2.

| # | Heuristik | Alt | Neu |
|---|---|---|---|
| 1 | Systemstatus | 3 | 3 |
| 2 | Reale Welt | 3 | 3 |
| 3 | Kontrolle/Freiheit | 3 | 3 |
| 4 | Konsistenz | 2 | 3 |
| 5 | Fehlervermeidung | 3 | 3 |
| 6 | Wiedererkennen | 3 | 3 |
| 7 | Effizienz | 3 | 3 |
| 8 | Minimalismus | 2 | 3 |
| 9 | Fehlerbehebung | 3 | 3 |
| 10 | Hilfe | 2 | 3 |
| | **Gesamt** | **27** | **30** |

Kurzfazit: Alle fünf alten Priority Issues sind erledigt oder weitgehend erledigt (Objekte per Tastatur, Text ändern im Editor-Rahmen, sichtbare Folie mit Griff, Hinweise ohne Verdecken, Fertig-Zustand), ebenso Unterschrift mit Fläche und Speicher, abschaltbare Einzeltasten und Kürzel-Übersicht. Keine Heuristik erreicht 4. Die neuen Schwächen liegen an den Nahtstellen zwischen Aufgaben: Schwärzen nimmt Kommentare der Seite still mit, „Text ändern“ lehnt Seiten mit Ergänzungen erst nach dem Klick ab und ist auf dem Handy kaum bedienbar. Der Detektor fand keine Slop-Muster in der Oberfläche, nur Token-Drift (Radien, Schriftgrößen) und die 10,5-px-Tabs.

## Offene Punkte

Stand T22.7, geprüft gegen Code und Critique. Ohne Entscheidung wird keiner davon umgesetzt.

**Entscheidung beim Nutzer**
- Handy-Tab-Beschriftung 10,5 px (siehe Entscheidungen; Detektor: undersized-ui-text ×5).
- „B“ als Fett-Knopf (Buchstaben B/I/U statt Strich-Icons, in DESIGN.md als Ausnahme geführt) – behalten oder eigene Icons.
- Fokus-Reihenfolge Handy: Die Tab-Leiste steht im DOM in der Kopfleiste und kommt im Fokus vor „Suchen“ und der Zeile darunter, sichtbar ist sie unten. Das zu ändern wäre ein Umbau der Leiste (TopBar rendert die Aufgaben in der Kopfleiste), nicht klein.
- Kommentare auf geschwärzten Seiten (Critique P1): nennen und verlieren, oder als Annotation erhalten (Rasterung ist gewollt, siehe `src/core/pdf/redactDocument.ts`).
- „Text ändern“ auf Seiten mit Ergänzungen (Critique P1, `src/core/sourceText/revision.ts`): Grenze vorher zeigen, Folie beim Ändern ausblenden oder nur überdeckte Absätze sperren.

**Neu aus der Critique (Priorität)**
- [P1] Endgültiges Schwärzen: Bestätigungsdialog nennt Kommentare nicht, die auf den Seiten verloren gehen; danach Folie „0“ und Export „keine Bearbeitungen“, obwohl Textfeld/Unterschrift eingebrannt sind; während des Neuaufbaus leere Fläche. → clarify, harden
- [P1] „Text ändern“ lehnt jede Seite mit Ergänzung erst nach dem Klick ab. → clarify
- [P1] „Text ändern“ auf dem Handy: Kopf ≈ 217 px, Seite bei 62 % mit ≈ 7-px-Text, Auswege-Sheet deckt den Rest, kein Seitenwechsel im Modus. → adapt
- [P2] Kommentar-Vorschau verdeckt bei Zoom < 100 % den Seitentext (390, 768 mit Panel). → layout
- [P2] Touch-Ziele: Kommentar-Notiz „Kommentar löschen“/„Fertig“ 20 px hoch, Zoom ± 32 px breit, „Details“ 32 px hoch; offenes Kommentar-Popover kommt in der Fokus-Reihenfolge erst nach „Exportieren“. → adapt, polish
- [P2] Zeichenleiste liegt bei 1280/768 mit offenem Panel über dem Seitenanfang; Schwärzen-Leiste nimmt auf 390 ≈ 230 px oben ein. → adapt
- [P3] „Hier unterschreiben“ (`.signature-placeholder` #6b7a7e) 4,46:1, knapp unter 4,5:1; fest codiert statt Token.
- [P3] Token-Drift in app.css: Radien 2/3/7/9/11/12/16/18/20/22 px und Schriftgrößen 16/17/18/22 px neben der Skala (Detektor, 34 bzw. 15 echte Funde).
- [P3] Überlauf-Abdeckung in „Text ändern“ blendet den nächsten Absatz ganz aus; Kopf bricht bei 1440 mit einem Wort um und wird bei 768 mit offenem Panel sechszeilig.
- [P3] Seitenleiste zeigt nicht, auf welchen Seiten etwas auf der Folie liegt; keine Mehrfachauswahl; Panel-Eintrag beim Tippen „Textfeld „““; Kürzel-Übersicht: „Schließen“ nur am Ende, straggler „Strg.“; Leistenbeschriftungen per Ziehen markierbar.

**Aus T22.1–T22.6 übrig**
- „Fertig – liegt in deinem Download-Ordner.“ stimmt nicht, wenn der Browser jedes Mal nach dem Speicherort fragt.
- Formleiste dockt auf dem Handy unten (nur die Zeichenleiste oben).
- Dateinamen über etwa 18 Zeichen werden bei 1280 gekürzt (Titel trägt den ganzen Namen).
- Andere Tabs desselben Browsers sehen eine neu gemerkte oder gelöschte Unterschrift erst nach Neuladen.
- Kein Vorschaugeist der bereiten Unterschrift auf Touch (kein Hover).
- Feste Strichbreite der Unterschrift, keine Wahl.
- Sperr-Hinweis verschwindet nach 4 s.
- 768 px mit offenem Folien-Panel: Seite bleibt klein (52 %); Fenster-Resize passt nicht neu ein.
- Getippte Unterschrift nur mit Zeichen aus Caveat (z. B. „Ł“ nicht).
