# T24 – Findings der Critique 29/40 umsetzen

Grundlage: `.impeccable/critique/2026-12-05T02-14-32Z__src-ui-app-tsx.md` (29/40, zwei P1, drei P2, Persona Red Flags, Minor Observations), Direction-Contract `.impeccable/surfaces/src-ui-app-tsx.md`, `DESIGN.md`, `docs/t23-critique-fixes.md` (offene Punkte). Auftrag des Nutzers (2026-12-05): „Ja alles was vorgeschlagen ist umsetzen“ – alle Vorschläge der Critique, ausdrücklich auch das Einrasten der Schwärzung an Textzeilen.

## Entscheidungen (2026-12-05)

- **Schwärzen rastet an Textzeilen ein.** Ein Rahmen, der Text berührt, wächst beim Ziehen auf die ganzen Zeilen, die er trifft: senkrecht auf die volle Zeilenhöhe (Ober- bis Unterkante der Glyphen), waagerecht so weit, dass keine Glyphe angeschnitten ist. Mit gedrückter Alt-Taste zieht man frei. Beim Vormerken ist klar zu sehen, was bedeckt ist.
- **Angeschnittener Text wird gemeldet.** Bleibt ein Bereich, der Glyphen nur teilweise bedeckt (Alt, verschobene oder ältere Vormerkung), warnt der Bestätigungsdialog („1 Bereich schneidet Text an“) und bietet „Zeile ganz abdecken“. Die Export-Prüfung meldet angeschnittene Glyphen und sagt nach einem Schwärzen nie „keine Probleme gefunden“.
- **Export-Dateiname:** Vorschlag „<Name>-geschwaerzt.pdf“ nach einem Schwärzen, sonst „<Name>-bearbeitet.pdf“ bei Änderungen; im Dialog änderbar. Der Fertig-Zustand nennt den Unterschied zum Original.
- **Formleiste:** einzeilig wie die Zeichenleiste (Füllung, Kontur, Stärke als Swatch-Popover, Winkel unter „Mehr“) und schon beim Wählen des Werkzeugs gedockt.
- **Gesperrter Absatz:** erster Ausweg führt zur Ursache („Kommentar #2 zeigen“ bzw. „Kommentar neben den Absatz schieben“), „Textfeld darüberlegen“ wird der zweite. Der Schwärzen-Dialog nennt Nummer und Anfang des entfallenden Kommentars.
- **Mehrfachauswahl und allgemeine Hilfe** bleiben außerhalb (nicht als Vorschlag in der Critique).

## Grenzen

Wie T23: Kern framework-frei (ADR-004), jede Änderung über den Befehlsstapel (ADR-002) und rückgängig zu machen (das endgültige Schwärzen bleibt bewusst endgültig); keine neue Speicherung außer Bedienkomfort pro Gerät; Accessible Names nur zusammen mit den Smoke-Tests ändern; Tastatur, Screenreader und Handy bis 390 px bleiben Pflicht; neue asynchrone oder gespeicherte Zustände bekommen vorher einen ausdrücklichen Typ (Skill `implicit-state-machines`); Kernlogik testgetrieben. Pro Ticket: `npm test`, `npm run lint`, `npm run build`, `npm run qa:ci` grün, Screenshots 1440/1280/768/390 hell und dunkel unter `qa-artifacts/t24/`, ein Commit.

## Tickets

### T24.1 [P1] Schwärzung rastet an Textzeilen ein, angeschnittener Text wird gemeldet (`/impeccable harden`)
- Kern, Tests zuerst: Aus den Textzeilen einer Seite (Glyphen-Boxen) zu einem Rechteck berechnen, welche Glyphen es ganz, teilweise oder gar nicht bedeckt, und das eingerastete Rechteck (ganze getroffene Zeilen, keine angeschnittene Glyphe). Ein Test belegt, dass eine halb getroffene Zeile erkannt wird (Muster der Critique: untere Hälfte einer IBAN).
- Ziehen eines Schwärzungsrahmens rastet ein, Alt zieht frei; Vorschau beim Ziehen zeigt die eingerastete Fläche. Auch „Alle Treffer schwärzen“ und Suchtreffer erzeugen nur ganze Glyphen.
- Vorgemerkte Bereiche zeigen klar, was bedeckt ist (deckendere Fläche bzw. bedeckte Zeilen hervorgehoben); für Screenreader beschreibt jeder Bereich, ob er Text ganz oder angeschnitten bedeckt.
- Bestätigungsdialog: „1 Bereich schneidet Text an“ mit „Zeile ganz abdecken“ (ein Befehl, rückgängig zu machen).
- Export-Prüfung meldet angeschnittene Glyphen; nach einem Schwärzen nie „Geprüft: keine Probleme gefunden“ (`src/ui/ExportDialog.tsx:242`), sondern was geprüft wurde und was nicht.
- Straggler „Bildes.“ in der Folgenliste (390).
- Umgesetzt (T24.1): Kern `src/core/textCover.ts` (Glyphen-Boxen je Seite, Abdeckung ganz/angeschnitten/keine, Einrasten, „Zeile ganz abdecken“), Ziehen rastet mit Vorschau ein (Alt frei), Suchtreffer und Auswahl decken nur ganze Glyphen, Vormerkungen zeigen Abdeckung samt Beschreibung, Dialog warnt mit „Zeile ganz abdecken“ (ein Befehl), beim Anwenden merkt sich jede Seite die angeschnittenen Bereiche (`DocumentPage.cut`), die Export-Prüfung meldet sie (Bestätigung nötig) und sagt nach dem Schwärzen, was geprüft wurde und was nicht, statt „keine Probleme gefunden“.

### T24.2 [P1] Export-Dateiname und Fertig-Zustand (`/impeccable clarify`)
- Vorschlag „…-geschwaerzt.pdf“ / „…-bearbeitet.pdf“ (`src/ui/useExportFlow.ts:43`, heute `draft.name`), im Dialog als Feld änderbar; leere oder ungültige Eingaben sinnvoll behandeln (Endung `.pdf` ergänzen, verbotene Zeichen). Namenslogik im Kern, Tests zuerst.
- Fertig-Zustand nennt den Unterschied zum Original („Gespeichert als …-geschwaerzt.pdf. Das Original bleibt unverändert und enthält die geschwärzten Inhalte noch.“) und darf die Folie sichtbar „einrasten“ lassen (Spezifität, Critique-Verdikt).
- Export-Dialog am Desktop: „Abbrechen“ nicht über dem breiten Download-Knopf; „Was wurde geprüft?“ auf Touch 44 px.
- Umgesetzt (T24.2): Kern `src/core/exportName.ts` (`suggestExportName`: „…-geschwaerzt.pdf“ nach dem Schwärzen, „…-bearbeitet.pdf“ bei Änderungen, ohne Änderungen der Originalname; kein doppeltes Anhängen, „-bearbeitet“ wird beim Schwärzen ersetzt; `exportFileName`: leer → Vorschlag, `.pdf` ergänzt, `\/:*?"<>|` und Steuerzeichen → „-“, höchstens 120 Zeichen; `exportChange` aus Verlauf und Zustand), Feld „Dateiname“ im Export-Dialog (16 px auf Touch), Download-Knopf heißt „PDF herunterladen“ und bleibt am Desktop neben „Abbrechen“, Fertig-Zustand „Fertig – gespeichert als ‹Datei›“ mit dem Unterschied zum Original und der Folie, die sich setzt und eingeschrieben wird (`.export-seal`), „Was wurde geprüft?“ auf Touch 44 px; Smokes prüfen Vorschlag nach Schwärzen und Bearbeiten, getippten Namen (`suggestedFilename`) und Fertig-Satz.

### T24.3 [P2] Formleiste einzeilig und gleich gedockt (`/impeccable distill`, `layout`)
- Formleiste wie die Zeichenleiste: eine Zeile, Füllung/Kontur/Stärke als Swatch-Popover, Winkel unter „Mehr“; Ziel ≈ Höhe der Zeichenleiste (106 px gedockt).
- Dockt schon beim Wählen des Werkzeugs (nicht erst nach dem Zeichnen); die Seite springt nicht unter der gerade gezogenen Form weg.
- Accessible Names nur zusammen mit den Smokes ändern.
- Umgesetzt (T24.3): Formleiste in der Form der Zeichenleiste (Griff, eine Zeile Swatch-Picker Füllung/Kontur/Stärke mit Popover im Menü-Muster, „Mehr“ mit Winkel, 90°-Drehen und „Leiste an ihren Platz“, „Element löschen“ oben rechts), gedockt 106 px bei 1280, 768 mit Panel und 390 (vorher 183–333); sie erscheint schon beim Wählen eines Form-Werkzeugs (`ShapeBarSubject`: gewählte Form | Stil der nächsten Form) und dockt dabei, die Seite bleibt beim Zeichnen stehen; Namen der Wahlmöglichkeiten unverändert (jetzt `menuitemradio`), Smokes über `pickShapeStyle`/`openShapeMore`, `bars-layout-smoke` prüft Höhe, Stillstand, Popover per Tastatur und Rückgängig.

### T24.4 [P2] Sperre nennt den blockierenden Kommentar (`/impeccable clarify`)
- Ablehnungskarte nennt, welche Ergänzung sperrt („weil Kommentar #2 „Bitte prüfen…“ darauf liegt“), erster Ausweg „Kommentar #2 zeigen“ (auswählen, Notiz öffnen) bzw. „Kommentar neben den Absatz schieben“ (ein Befehl, rückgängig zu machen), zweiter „Stattdessen Textfeld darüberlegen“. Für andere Ergänzungen sinngemäß (zeigen).
- Auswege-Popover bei „Nachrücken gesperrt“ nennt die blockierende Ergänzung.
- Schwärzen-Dialog nennt Nummer und Anfang des entfallenden Kommentars.
- Fähnchen und Etikett „Gesperrt · Kommentar darauf“ verdecken am Desktop keinen Text des Nachbarabsatzes.
- Umgesetzt (T24.4): Kern `paragraphLocks.ts` nennt die sperrenden Ergänzungen (`ParagraphLock.blockers`, `EditArea.name` mit „Kommentar #2 „Bitte prüfen, ob der Be…““ bzw. „das Textfeld „…““, Nummer wie Pin und Panel, `editsNamed` für eine, zwei oder gezählte Ergänzungen), `besideParagraph`/`freeByMoving` (Pin rechts, sonst links neben den Absatz, auf der Seite, frei von Text, Absätzen und anderen Ergänzungen; ein Befehl, rückgängig), `pushBlockers`; Tests zuerst. Ablehnungskarte: „Kommentar #2 neben den Absatz schieben“ (gefüllt, nimmt den Fokus, danach öffnet der Absatz sofort; Rückgängig legt den Kommentar zurück und schließt den Absatz wieder mit Karte), „Kommentar #2 zeigen“ (beendet „Text ändern“ wie „Beenden“, also mit Prüfung und Nachfrage vor offenen Änderungen, dann Kommentar gewählt, Notiz offen, Fokus am Pin; zurück über „Text ändern“), „Stattdessen Textfeld darüberlegen“ als dritter, leiser Weg; andere Ergänzungen „… zeigen“. Auswege-Popover nennt bei „Nachrücken gesperrt“ die blockierende Ergänzung. Schwärzen-Dialog: „Kommentar #2 „…“ liegt im geschwärzten Bereich und entfällt.“ (bis drei mit Namen, darüber „4 Kommentare … entfallen: #1, #2, #3 und #4.“). Etikett „Gesperrt · Kommentar #1 darauf“ steht rechts neben der ersten Zeile, wenn der Rand Platz hat, sonst auf der eigenen ersten Zeile – nie über dem Nachbarabsatz. Smokes `source-text-locks-smoke`, `redaction-smoke`.

### T24.5 [P2] Reste in „Text ändern“ auf dem Handy (`/impeccable adapt`)
- Absatz-Zoom für kurze Absätze deckeln (Lesegröße statt Absatzbreite), Caret beim Tippen horizontal im Bild halten, beim Verlassen `scrollLeft` zurück.
- Fähnchen „Offen · …“ einzeilig an den Seitenrand, verdeckt keinen Nachbarabsatz.
- Alltagswort statt „Zuschnittgrenze“; „Passt nicht · 3 → 7 Zeilen“ neben „Der Text ist 3 Zeilen zu lang“ prüfen und widerspruchsfrei machen.
- Zuletzt-Werkzeug-Platz in „Text ändern“ ausblenden; Überlauf-Abdeckung auch außerhalb der Absatzbreite (Rest T23.7).
- Umgesetzt (T24.5): Kern `paragraphZoom.ts` deckelt den Absatz-Zoom auf Lesegröße 16 px (`READING_SIZE`, `paragraphZoomFor`: Überschrift 18 pt → 88 % statt 205 %), `SideScroll` (`holdSide`/`releaseSide`) merkt die waagerechte Lage beim Öffnen und gibt sie beim Verlassen zurück, `caretScroll` hält den Caret beim Tippen im Bild (bis zum Seitenrand); Fähnchen an offenen Absätzen einzeilig („Offen · 3 Zeilen zu lang“, `overflowShort`) rechts neben der ersten Zeile oder auf ihr am Seitenrand; „Seiten- oder Zuschnittgrenze“ → „über den Seitenrand hinausragen“; Kopf zählt wie das Sheet („Passt nicht · 7 Zeilen, Platz für 4“ neben „3 Zeilen zu lang“); Zuletzt-Platz in „Text ändern“ leer; Überlauf-Abdeckung reicht über die Absatzbreite bis zum Text darunter (`overflowCover`). Tests zuerst; `source-text-phone-smoke` prüft Zoom der Überschrift, Caret im Bild, `scrollLeft` danach, Fähnchen und Zeilenzahl.

### T24.6 Systemstatus und Alltagssprache (`/impeccable clarify`)
- Panel-Eintrag zeigt beim Tippen den getippten Text statt „Textfeld ohne Text“ / „Kommentar ohne Text“.
- „Automatisch gespeichert“ nicht direkt nach dem Öffnen ohne Änderung.
- Fehler beim Öffnen nennt die zutreffende Ursache; auf der Startseite kein „bisheriger Stand bleibt geöffnet“ (`src/ui/App.tsx:341`).
- Leere Suche mit Satz statt nur „0 / 0“ (Hinweis auf gescannte Seiten ohne Text, ohne „OCR“).
- Fachwörter ersetzen: „keine OCR“, „ins Seitenbild eingebrannt“ (Smokes mitziehen).
- Zustand „Folie abheben“: nur ein gefüllter Türkis-Knopf (One Foil Rule).
- Handy: „Tastenkürzel …“ nicht im Datei-Sheet; Statuszeile einzeilig statt ≈ 60 px.
- Umgesetzt (T24.6): Panel nennt Textfelder und Kommentare beim Tippen mit dem getippten Text (Kern `TypedText` als `store.typed`, keine Befehle pro Taste, nur `TypedFoilPanel` folgt jeder Taste); „Automatisch gespeichert“ erst nach einer Änderung (`AutoSaveEvent.saved.changed`, der Schreibvorgang beim Öffnen bleibt `idle` → „Automatisches Speichern ist aktiv“); Fehler beim Öffnen nennt eine Ursache (Kern `openFailure.ts`: leer / kein PDF / beschädigt, `DocumentProblem.reason`), „Der bisherige Stand bleibt geöffnet“ nur mit offenem Dokument, ebenso im Passwort-Dialog; leere Suche „Nichts gefunden.“ mit Hinweis auf Seiten ohne lesbaren Text („Text erkennen“ unter „Mehr“), Fußnote „Sucht in Seitentext und Textfeldern“; „ins Seitenbild eingebrannt“ → „ist/sind Teil des Seitenbilds“, OCR-, Overlay- und Textbox-Wörter in sichtbaren Sätzen ersetzt (Accessible Names „Textbox …“ unverändert); abgehobene Folie: „Folie wieder auflegen“ bleibt der eine gefüllte Knopf, „Exportieren“ wird leise (`data-quiet`), weil der Export die Folie enthält, die gerade nicht zu sehen ist; Handy: „Tastenkürzel …“ nur mit Maus/Trackpad (`any-pointer: fine`), Statuszeile eine Zeile in 48 px („nur auf diesem Gerät“ nur vorgelesen). Neuer Smoke `status-language-smoke`.

### T24.7 Tastatur, Touch und Feinschliff (`/impeccable polish`, `adapt`)
- Tab-Stopp der Seitenleiste folgt der sichtbaren Seite (hängt heute an der zuletzt gesehenen); „Text ändern“ startet auf der sichtbaren Seite.
- Touch-Ziele: Startseite „Mehr dazu“ 44 px.
- Unterschrift: Tab „Tippen“ setzt den Fokus ins Namensfeld, Dialoghöhe springt beim Tab-Wechsel nicht.
- Dunkles Schema: Kontrast der Tinte „Dunkelblau“ und der Strichproben Fein/Kräftig auf dunklem Grund.
- 768 mit Panel (77 %): Kommentar-Vorschau sichtbar machen (Schwelle prüfen); Kommentartexte im Panel nicht abgeschnitten (ganz bei Fokus/Auswahl oder zweizeilig).
- Lange Dateinamen bei 1280: mehr vom Anfang lesbar, kein Bruchstück des letzten Worts.
- Rohe px-Schriftgrößen in `app.css` (51, 101, 142, 1969, 2009, 2072) als Token.
- Sam: prüfen, ob jede Seite als ein großer Tab-Stopp sinnvoll bleibt; Ergebnis hier notieren.
- Umgesetzt (T24.7): Seitenleiste – Ursache des Messlaufs: Tab durch die Seiten-Textebenen rollt die Ansicht (Seite 2/3 kam ins Bild), der Stopp folgte also richtig; echter Fehler war die gemerkte Fokus-Seite nach Klick/Sprung, die beim Scrollen hängen blieb. Jetzt gilt sie nur, solange dieselbe Seite im Bild ist (`{ index, seen }`), Klick/Sprung geben den Stopp an die sichtbare Seite; Pfeile wandern vom fokussierten Eintrag; „Text ändern“ startet auf der sichtbaren Seite (`focus-smoke` prüft beides). Sam: jede Seite bleibt ein Tab-Stopp – Tastaturweg zum Markieren/Kopieren, Anker für Enter-Setzen, Ergänzungen der Seite folgen direkt; Sprungmarken und Seitenleiste kürzen ab (DESIGN.md). Startseite „Mehr dazu“ 44 px auf Touch. Unterschrift: Klick/Enter auf „Tippen“ fokussiert „Name“ (Pfeile bleiben in der Tab-Liste), Namensfeld so hoch wie die Fläche, „Strich“ behält unsichtbar (`inert`) seinen Platz – Dialoghöhe 621 → 621. Dunkel: Tinten-Punkte und Strichproben auf Papier (weißer Ring/Chip). Kommentar-Vorschau ab 75 % (768 mit Panel 77 % zeigt sie) und höchstens 200 pt der Seite breit; Panel zeigt lange Kommentare ganz (`FoilItem.whole`, zwei Zeilen, ganz bei Auswahl/Fokus). Dateinamen: `fileNameParts` → Anfang/letztes Wort/Endung, `nameFit` misst: letztes Wort nur ganz und neben ≥ 10 Zeichen Anfang, sonst „Mietvertrag W….pdf“. Schriftgrößen: alle Rampenstufen als Token (`--text-headline/-title/-label` neu), keine rohen px außer den bewussten. Platz-Fähnchen des offenen Absatzes einzeilig („Keine Zeile mehr frei · ca. 15 Zeichen“), rechts neben der ersten Zeile oder darüber/darunter, wo kein Text steht, am Zeilenende (beim Caret). Accessible Names „Textfeld löschen/verschieben/drehen“, „Textfeld-Inhalt“ (Smokes mitgezogen); „Strg+S“ im Handy-Datei-Sheet nur mit Maus/Trackpad; Werkzeug „Text erkennen“ ohne „(OCR)“ (Begriff im Tooltip). Lint-Warnung `useMovableBar.ts` behoben.

### T24.8 Abschluss
- Erneute `/impeccable critique`, Vergleich mit 29/40; `DESIGN.md` nachziehen; offene Punkte hier nachtragen.
- Umgesetzt (T24.8): Critique `.impeccable/critique/2026-12-05T12-55-18Z__src-ui-app-tsx.md` (dual-agent: A Design-Review live ohne alte Critique und ohne Detektor, B `impeccable detect --json src index.html` + Overlay in 88 Scans und Messungen; Belege `qa-artifacts/t24/t248/a|b/`), **28/40**, P0 0, P1 1. DESIGN.md nachgezogen, wo T24 fehlte oder Veraltetes stand: Einrasten beim Schwärzen, Warnung „schneidet Text an“ mit „Zeile ganz abdecken“, Export-Prüfung und `DocumentPage.cut`, Kommentar-Nummern im Schwärzen-Dialog, „Teil des Seitenbilds“ statt „eingebrannt“, Sperr-Etikett und Auswege zur Ursache, Fertig-Zustand mit Siegel und „gespeichert als …“, Feld „Dateiname“ samt Namensregeln, „PDF herunterladen“, Panel nennt getippten Text, leiser Export bei abgehobener Folie, Autosave-Satz, Öffnen-Fehler, leere Suche, Tokens `--on-page-warn-chip/-ink`, `--on-page-note`.

## Ergebnis

| # | Heuristik | 29/40 (T23.8) | 28/40 (T24.8) | Grund neu |
|---|---|---|---|---|
| 1 | Systemstatus | 3 | 3 | Panel, Autosave, Fertig-Zustand gelöst; Export-Prüfung sagt „nichts angeschnitten“ trotz IBAN-Rest, alte Erfolgsmeldung im Kopf von „Text ändern“ |
| 2 | Reale Welt | 3 | 3 | Fachwörter weitgehend weg; „Teil des Seitenbilds“, „···“ ohne Wort |
| 3 | Kontrolle/Freiheit | 3 | 3 | Sperre mit Weg zur Ursache; Reparatur angeschnittener Bereiche nur über Merkkette, Handy-Sheet über dem Original |
| 4 | Konsistenz | 3 | **2** | Formleiste dockt quer und schiebt die Seite, wo die Stift-Leiste neben der Seite steht; Handy Stift 158 / Form 106 px |
| 5 | Fehlervermeidung | 2 | 2 | Glyphen-Lücke zu, Wort-Lücke offen (IBAN-Rest, Suchtreffer in Wortteilen) |
| 6 | Wiedererkennen | 3 | 3 | Kürzel erst ab 1600 px, Werkzeuge hinter „···“ |
| 7 | Effizienz | 3 | 3 | Zoom ab 50 %, keine Mehrfachauswahl (nicht in T24) |
| 8 | Minimalismus | 3 | 3 | Formleiste 106 px; Vorschauen/Chips auf dem Text, 239 px Leisten bei 768 im Schwärzen |
| 9 | Fehlerbehebung | 3 | 3 | Öffnen-Fehler mit Ursache; Dateiname wird still umgebaut |
| 10 | Hilfe | 3 | 3 | unverändert gut, keine allgemeine Hilfe (bewusst) |
| **Gesamt** | | **29** | **28** | Good (unterer Rand) |

**Kurzfazit:** Alle fünf Priority Issues der Runde 29/40 sind erledigt oder weitgehend erledigt (Status-Tabelle in der Critique), die Messwerte sind die saubersten bisher (kein UI-Text < 12 px, kein Überlauf, kein UI-Ziel < 44 px auf 390, Detektor 58 Funde = 55 alte + 3 neue bewusste, keine echten Overlay-Funde). Der Score sinkt trotzdem um einen Punkt: Die Konsistenz fällt auf 2, weil die Formleiste seit T24.3 beim Wählen andockt und sich dabei anders verhält als die Stift-Leiste, und die Fehlervermeidung bleibt bei 2, weil hinter der geschlossenen Glyphen-Lücke eine Wort-Lücke liegt (neuer P1). Ein Teil der Differenz ist Streuung zwischen unabhängigen Prüfern; die Synthese hat die Werte nicht zurückgerundet.

## Offene Punkte

### Fragen der Critique (Entscheidung beim Nutzer)
1. Schwärzen waagerecht in ganzen Wörtern/Zahlengruppen: immer einrasten (Alt frei), nur warnen mit „Wort ganz abdecken“, und/oder Suche mit „Nur ganze Wörter“ vor „Alle Treffer schwärzen“?
2. Angedockte Leisten: Formleiste neben der Seite wie die Stift-Leiste, eine Zeile mit Griffpunkten und Scroll-Ausgleich, oder kontextuell an der Form?
3. Notiz-Vorschauen und Zustands-Chips: Folienrand neben der Seite, nur bei Hover/Fokus, oder Notiz nur im Panel?
4. „Original ansehen“ am Handy: Sheet schließt beim Abheben, Peek per Gedrückthalten, oder Schalter neben „Folie · N“?

### Neue Findings (Critique T24.8)
- [P1] Schwärzen lässt Wort-/Zahlenreste stehen (IBAN „2 0130 00,“), Export-Prüfung meldet „nichts angeschnitten“; Suche und „Alle Treffer schwärzen“ treffen Wortteile. → harden
- [P2] Angedockte Leisten schieben die Seite (Form +98 px beim Wählen, Handy-Stift +150, Schwärzen-Leiste ≈ 74 + 13 px) und Form-/Stift-Leiste verhalten sich bei 1440 verschieden; Griffzeile 44 von 106 px. → layout
- [P2] Notiz-Vorschauen und Fähnchen/Etiketten liegen auf Dokumenttext (100 %, 768/77 %, „Text ändern“). → layout
- [P2] Touch: Textfeld-Griff und -Drehgriff 22×22, B/I/U 26 px breit (Spezifität `app.css:991` gegen `:1004`, widerspricht DESIGN.md); Absatz-Treffer in „Text ändern“ bei 62 % 8–9 px hoch. → adapt
- [P2] Handy: „Folie abheben“ im Sheet verdeckt Banner und Original, Sheet bleibt beim Tab-Wechsel offen. → adapt
- Minor: Dateiname im Export still umgebaut (verbotene Zeichen, leer → Vorschlag) und „ae“; Dateiknopf 1440 mit Lücke vor „.pdf“, leerer Zuletzt-Platz ≈ 80 px; Erfolgsmeldung „… liegt jetzt neben dem Absatz“ bleibt im Kopf beim nächsten Absatz (Kopf zweizeilig, Seite rutscht ≈ 15 px); Export-Startfokus überspringt Dateiname und Prüfergebnis (für Tastatur ein Umweg); Signatur „Tippen“: erste Zeichen bei schnellem Tippen verloren (Fokus per rAF, zu prüfen); Kommentar-Popover nach Esc evtl. noch im Tab-Ablauf (zu prüfen); Such-Popover verdeckt bei 1440 die rechte Seitenhälfte, „Alle Treffer schwärzen“ sehr gewichtig; neue Textfelder 14 pt neben 11-pt-Text; dunkel: Unterschrift-Radios kaum sichtbar, Leiste verschmilzt mit der Fläche; Panel nach Position statt nach Art; Seitenleisten-Marke „offen“ über der Überschrift.
- Doku-Lücken (Detektor-Teil): Alias-Tokens in `tokens.css` 131–140, `--font-ui`/`--font-mono`, weitere `--on-page-*` ohne Wert, `--redact-pending(-line)`, Siegel-Tokens `--paper-*` mit rohen Hex-Werten doppelt (`app.css:1847`/`:2185`), Layout-Tokens `--tabbar-h`, `--foil-panel-w`, `--bar-dock-h`.

### Reste aus T24.1–T24.7 (geprüft, trifft noch zu)
- Seite rückt beim Wählen eines Form-Werkzeugs um 98 px und beim Verlassen zurück (T24.3; jetzt Teil des P2 „Leisten“).
- Dateinamen bei 1280–1599 px: letztes Wort erscheint nie, nur „Mietvertrag W….pdf“ (T24.7); Handy zeigt mehr als Desktop.
- Platz-Fähnchen „über dem Absatz“ kann bei engem Zeilenabstand über der Vorzeile liegen (T24.7); Chips liegen generell auf Text (P2).
- Beim Tippen der Unterschrift bleibt unter dem Namensfeld eine leere Zeile (Platz von „Strich“, T24.7).
- Ältere Entwürfe ohne Schnittmesswert (`DocumentPage.cut` unbekannt) – Export kann angeschnittene Bereiche dort nicht melden (T24.1).
- Auswege-Popover „Nachrücken gesperrt“ nennt die Ergänzung, ist aber nur im Kern getestet, nicht per Smoke (T24.4); „Kommentar zeigen“ und „Textfeld darüberlegen“ in der Critique nicht live geklickt.
- Tiefe technische Fehlertexte (Type3, FontFile, XFA in der Preflight-Prüfung) nicht umformuliert (T24.6).
- Absatz-Zoom springt ohne Animation (T24.5); am Handy schneidet der Zoom den linken Absatzrahmen um 1–2 px an; Hand-Scrollen während eines offenen Absatzes wird beim Verlassen überschrieben.
- Wiederhergestellter Entwurf, dessen einzige Änderung Drehen oder Löschen der letzten Seiten war, gilt nicht als bearbeitet → Vorschlag Originalname (T24.2).
- Seitenleiste zeigt nicht, wo auf der Seite Bearbeitungen liegen (seit T23).
- Erledigt und daher nicht mehr offen: Accessible Names „Textbox …“ (T24.7 angeglichen), „Text erkennen (OCR)“ (T24.7), „Strg+S“ im Handy-Sheet (T24.7), Lint-Warnung `useMovableBar` (T24.7).

## Nicht in T24

- Mehrfachauswahl auf der Seite.
- Allgemeine Hilfe über Kürzel-Übersicht und „Mehr dazu“ hinaus.
