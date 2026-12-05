# T25 – Findings der Critique 28/40 umsetzen

Grundlage: `.impeccable/critique/2026-12-05T12-55-18Z__src-ui-app-tsx.md` (28/40, ein P1, vier P2, Persona Red Flags, Minor Observations), Direction-Contract `.impeccable/surfaces/src-ui-app-tsx.md`, `DESIGN.md`, `docs/t24-critique-fixes.md` (offene Punkte). Auftrag des Nutzers (2026-12-05): „Setze alle findings aus der critique wieder um und öffne dann einen PR“.

## Entscheidungen (2026-12-05)

- **Schwärzen denkt in Wörtern.** Ein Rahmen rastet waagerecht auf ganze Wörter und Zahlengruppen ein (Alt zieht frei). Die Prüfung arbeitet auf Wortebene: Ein Bereich, der mitten in einem Wort oder einer Zahlengruppe endet, wird im Bestätigungsdialog und im Export gemeldet und bietet „Wort ganz abdecken“. Die Suche bekommt „Nur ganze Wörter“; „Alle Treffer schwärzen“ schwärzt nie Wortteile.
- **Leisten einheitlich und ohne Seitensprung.** Die Formleiste steht wie die Stift-Leiste als Spalte neben der Seite, wo Platz ist. Angedockt sind beide gleich gebaut (Griff in derselben Zeile, ≈ 56–62 px), und beim Andocken wandert der Scroll um die Dockhöhe mit, damit der Lesepunkt bleibt. Die Schwärzen-Leiste hat eine konstante Höhe.
- **Nichts liegt auf den Glyphen.** Notiz-Vorschauen stehen in einem Folienrand neben der Seite mit feiner Führungslinie, auf der Seite nur der Pin; wo kein Rand Platz hat, zeigt sich die Notiz erst bei Hover/Fokus. Zustands-Chips in „Text ändern“ stehen im Seitenrand, nie auf Text.
- **Touch-Ziele ≥ 44 px** auch am gewählten Textfeld (Griff, Drehgriff, B/I/U – Spezifitätskonflikt beheben) und für Absatz-Treffer in „Text ändern“.
- **Handy „Folie abheben“:** das Sheet schließt beim Abheben, das Banner ist sichtbar; das Sheet schließt auch beim Tab-Wechsel.
- **Mehrfachauswahl und allgemeine Hilfe** bleiben außerhalb.
- **Abschluss mit PR** gegen `main` (pushen, PR öffnen, nicht mergen, kein Auto-Merge).

## Grenzen

Wie T24: Kern framework-frei (ADR-004), jede Änderung über den Befehlsstapel (ADR-002) und rückgängig zu machen (das endgültige Schwärzen bleibt bewusst endgültig); keine neue Speicherung außer Bedienkomfort pro Gerät; Accessible Names nur zusammen mit den Smoke-Tests ändern; Tastatur, Screenreader und Handy bis 390 px bleiben Pflicht; neue asynchrone oder gespeicherte Zustände bekommen vorher einen ausdrücklichen Typ (Skill `implicit-state-machines`); Kernlogik testgetrieben. Pro Ticket: `npm test`, `npm run lint`, `npm run build`, `npm run qa:ci` grün, Screenshots 1440/1280/768/390 hell und dunkel unter `qa-artifacts/t25/`, ein Commit.

## Tickets

### T25.1 [P1] Schwärzen rastet auf ganze Wörter ein, Suche „Nur ganze Wörter“ (`/impeccable harden`)
- Kern, Tests zuerst: Wort- und Zahlengruppen-Grenzen aus dem Seitentext (aufbauend auf `src/core/textCover.ts`); Einrasten waagerecht auf ganze Wörter; Prüfung „endet mitten in einem Wort“. Test mit der IBAN-Situation der Critique (Rahmen endet mitten in „0532“, Rest „2 0130 00,“ wird erkannt bzw. eingerastet). Was eine Zahlengruppe ist (Ziffern mit Leerzeichen-Gruppen einer IBAN/Telefonnummer?), mit Begründung festlegen.
- Ziehen rastet auf Wörter ein (Alt frei); Dialog meldet „1 Bereich endet mitten in einem Wort“ mit „Wort ganz abdecken“ (ein Befehl, rückgängig zu machen); Export-Prüfung auf Wortebene, nie „nichts angeschnitten“, wenn ein Wortrest stehen bleibt.
- Nach dem Anwenden angeschnittene Bereiche nicht nur über eine Merkkette reparierbar: Der Export-Hinweis bietet einen direkten Weg (z. B. „Schwärzen rückgängig machen und Wort ganz abdecken“).
- Suche: Schalter „Nur ganze Wörter“ (Bedienkomfort darf pro Gerät gemerkt werden); „Alle Treffer schwärzen“ erweitert Treffer auf ganze Wörter bzw. greift nur mit ganzen Wörtern – nie Wortteile. „Diesen/Alle Treffer schwärzen“ nicht gleich schwer; Such-Popover verdeckt bei 1440 nicht die rechte Seitenhälfte.
- Umgesetzt (T25.1): `pageGlyphs` ordnet jeder Glyphe ein Wort zu (Zeichen einer Zeile ohne Leerzeichen und ohne sichtbare Lücke > 0,15 Zeilenhöhen); Zahlengruppe = benachbarte Wörter mit je einer Ziffer, höchstens 0,6 Zeilenhöhen auseinander auf derselben Zeile (IBAN, Telefonnummer; Tabellenspalten und Zeilenumbrüche trennen) – lieber die ganze IBAN als ein lesbarer Rest. `snapToText` wächst auf ganze Wörter, `textCoverage` meldet `cut: 'line' | 'word'`; Test mit der IBAN der Critique (Rahmen endet in „0532“, Rest „2 0130 00,“). Ziehen rastet auf Wörter ein („An ganze Wörter angepasst · Alt zieht frei“), Etikett „Endet mitten im Wort“, Dialog „1 Bereich endet mitten in einem Wort.“ mit „Wort ganz abdecken“ (ein Befehl); Höhen-Anschnitt behält „Zeile ganz abdecken“. `DocumentPage.cut` zählt Wortreste mit, Export sagt nie „nichts angeschnitten“, solange einer bleibt, und bietet nach dem Anwenden „Schwärzen rückgängig machen und Text ganz abdecken“ (nur wenn das Schwärzen der letzte Schritt war, `EditorStore.undoLabel`), Checkbox nur noch „Trotzdem so exportieren“. Suche: `searchDocument(…, { wholeWords })`, Schalter „Nur ganze Wörter“ (pro Gerät), Hinweis auf Treffer in längeren Wörtern; Auswahl und „Alle Treffer schwärzen“ decken immer ganze Wörter. „Alle Treffer schwärzen (N)“ als leisere Textaktion; Suchfenster kompakt (300 px, Feld und Pfeile in einer Zeile), bei 1440 nur noch über dem rechten Seitenrand.

### T25.2 [P2] Leisten einheitlich und ohne Seitensprung (`/impeccable layout`)
- Formleiste wie die Stift-Leiste als Spalte neben der Seite, wo Platz ist (1440); angedockt beide gleich gebaut mit dem Griff in derselben Zeile (≈ 56–62 px statt 106; Handy-Stift heute 158 px).
- Beim Andocken und Lösen Scroll um die Dockhöhe mitnehmen, damit der Lesepunkt bleibt (kein Sprung beim Wählen des Werkzeugs).
- Schwärzen-Leiste mit konstanter Höhe (kein zweiter Sprung nach dem ersten Bereich); bei 768 im Schwärzen-Modus deutlich weniger als 239 px Leisten über der Seite.
- Erfolgsmeldung im Kopf von „Text ändern“ verschwindet beim nächsten Absatz, der Kopf bleibt in seiner Höhe.
- Umgesetzt (T25.2): Formleiste mit derselben Spalte wie die Stift-Leiste (`SHAPE_FORMS.compact` 112, zwei Picker je Zeile) – bei 1440 mit Panel und 1280 stehen beide neben der Seite. Angedockt sind beide eine Zeile mit dem Griff darin: 58 px bei 1280 + Panel, 768 + Panel und 390 (vorher 106, Handy-Stift 158); im schmalen Streifen (< 530 px) werden Stiftfarbe und Strichstärke zu Pickern wie in der Formleiste (`StylePicker` in eigener Datei). Scroll-Mitnahme als Typ `ContentOrigin` (`src/core/steadyScroll.ts`, Tests zuerst) und `useSteadyContent` am Seiten-Scroller: Andocken, Lösen und die Schwärzen-Leiste verschieben den gelesenen Text um 0 px (vorher 98/150/74 px); `scroll-padding-top` holt Gewähltes unter den Streifen. Schwärzen-Leiste mit konstanter Höhe (Satz auf höchstens zwei Zeilen, Kurzwörter unter 1100 px): 61 px am Desktop vor und nach dem ersten Bereich (vorher 74/61), bei 768 + Panel beginnt die Seite bei 174 statt 257 px (Leisten 174 statt 239). „Text ändern“: eine Kopf-Meldung verschwindet beim nächsten Absatz, die Zustandszeile bricht nie um. Smoke `bars-layout-smoke` prüft Lesepunkt (±3 px) für Stift, Rechteck, Schwärzen bei 1440 + Panel, 1280, 1280 + Panel, 768 + Panel, 390, Leistenhöhen und beide Leisten neben der Seite bei 1440; `source-text-locks-smoke` die Kopf-Meldung.

### T25.3 [P2] Vorschauen und Chips nie auf dem Text (`/impeccable layout`)
- Notiz-Vorschauen in einem Folienrand neben der Seite mit Führungslinie zum Pin; auf der Seite nur der Pin; wo kein Rand Platz hat (Handy, enge Breiten), Notiz bei Hover/Fokus bzw. Antippen.
- Zustands-Chips in „Text ändern“ („Gesperrt · …“, „Offen · …“, „Geprüft · passt“, Platz-Fähnchen) in den Seitenrand mit Bezug zum Absatz, nie auf Glyphen – auch auf dem Handy bei 62 %.
- Seitenleisten-Marke „offen“ überdeckt nicht die Überschrift im Thumbnail; Seitenleiste zeigt, wo auf der Seite Bearbeitungen liegen (offen seit T23).
- Umgesetzt (T25.3): Kern `src/core/pageMargin.ts` (Tests zuerst): `pageMargin` (Spalte rechts neben der Seite: 12 px Abstand, 8 px zum Rand, 88–200 px; 1440 + Panel 178, 1280 + Panel 98, 768 + Panel und Handy keine), `stackMargin` (auf Höhe des Bezugs, untereinander statt übereinander, am Seitenende nach oben), `placeChips` (Spalte, sonst freies Papier rechts/über/unter dem Absatz geprüft gegen alle Textzeilen und gegeneinander, sonst nur Randstrich am Seitenrand). Notizen stehen in der Spalte (`CommentMargin`, Nummer + erste Zeile, gestrichelte Führungslinie vom Pin, bei Hover/Auswahl durchgezogen, Klick öffnet am Pin, gleitet beim Abheben mit), auf der Seite nur der Pin; ohne Spalte nur Pin, Notiz bei Hover bzw. Antippen – die Zoom-Schwelle 75 % entfällt. „Text ändern“: Gesperrt/Offen/Geändert/Geprüft und Platz-Fähnchen über `placeChips` (mit Spalte dort mit Randstrich an der Absatzhöhe, lange Zustände zweizeilig; Handy auf freiem Papier oder Randstrich, nie auf Glyphen), Hover-Hinweise mit Spalte ebenfalls dort. Seitenleiste: Zahl, Schloss und „offen“ in der Zeile unter dem Thumbnail, Marken rechts daneben an der Höhe jeder Bearbeitung (`editHeights`). Neuer Smoke `margin-notes-smoke` (1440/1280/768 mit Panel, Handy: keine Notiz und kein Zustand überlappt Textspans bzw. Absatz-Treffer, Stapeln, Rail-Marken), `comments-touch-smoke` auf Spalte/Hover umgestellt.

### T25.4 [P2] Touch-Ziele und Handy „Folie abheben“ (`/impeccable adapt`)
- „Textfeld verschieben“/„drehen“ mit unsichtbarer 44-px-Trefferfläche auf Touch (wie Pins), Griff verdeckt kein Formular-Label; B/I/U 44 px auf Touch (Spezifitätskonflikt `app.css` `.minibar .style-toggle` gegen die Touch-Regel beheben, Regel so bauen, dass es nicht wieder passiert, z. B. Stylelint-/Smoke-Prüfung aller Minibar-Knöpfe).
- Absatz-Treffer in „Text ändern“ auf Touch mindestens 44 px hoch (Zeilenhöhe + Puffer, ohne Nachbarabsätze zu überlappen).
- Handy: Abheben schließt das Folien-Sheet und zeigt das Banner „Folie wieder auflegen“; das Sheet schließt beim Tab-Wechsel; Tabs unter dem Scrim nicht bedienbar.
- Umgesetzt (T25.4): Kern `src/core/touchTargets.ts` (Tests zuerst): `handlePlaces` stellt Verschiebe- und Drehgriff neben das Textfeld, wo dort kein Text liegt, sonst unter, sonst über seine Ecke (Glyphen der Seite, nur solange ein Textfeld gewählt ist) – „Name:“ links vom Feld bleibt lesbar; auf Touch je eine unsichtbare 44-px-Fläche, die vom Feld weg wächst. B/I/U: Touch-Regel `.minibar.minibar :is(select, input, button)` schlägt jede Desktop-Regel einer Klasse und gilt wie überall auch ≤ 640 px; `touch-targets-smoke` misst alle sichtbaren Bedienelemente von Leiste, Zoomzeile, Tabs, Fußzeile, Textleiste und Größen-Picker auf 390 mit Touch, nicht nach Namen. `touchReach`: Absatz-Treffer in „Text ändern“ wachsen auf Touch unsichtbar auf 44 px, aber höchstens bis zur halben Strecke zur nächsten Zeile mit gemeinsamer Breite (dichter Text teilt sich den Zwischenraum, überlappende Zeilenkästen wachsen nicht ineinander, was eine Seite nicht nehmen kann, nimmt die andere) – bei 62 % ist ein allein stehender Absatz 44 px hoch, im Fließtext etwa Zeilenabstand plus halbe Lücke; begrenzt, weil ein überlappender Treffer den Nachbarabsatz unerreichbar machte. Handy: „Folie abheben“ schließt das Sheet, das Banner bekommt den Fokus (Pille 36 px, Fläche 44 px), Auflegen gibt ihn an den Folie-Zähler zurück (auch am Desktop an Schalter bzw. Zähler statt ins Leere); unter dem Folien-Sheet ruhen die Tabs unter dem Scrim (`inert`, ein Tipp schließt nur das Sheet); ein anderer Tab oder ein Werkzeug per Taste schließt das Sheet, ein Fokus darin geht an den gewählten Tab. Smokes: neu `touch-targets-smoke`, `focus-smoke` prüft Abheben/Auflegen und `inert` am Handy-Sheet.

### T25.5 Schwärzen, Export, Sprache, Tastatur (Persona/Minor, `/impeccable clarify`, `harden`)
- Export-Dateiname: Rückmeldung, wenn Zeichen ersetzt oder ein leeres Feld auf den Vorschlag gesetzt wird; „-geschwaerzt“ mit Umlaut, wenn der Name schon Umlaute/ß enthält (oder immer „-geschwärzt“ – begründen).
- Export nach dem Schwärzen: Checkbox-Text kürzer, Reparatur als Knopf (aus T25.1).
- Bestätigungsdialog mit aufgeklapptem „Was passiert genau?“ kürzer.
- Halbtechnisch: „ist Teil des Seitenbilds“, „Verlustfrei verkleinern“ in Alltagssprache.
- Sam: Export-Dialog am Desktop startet im Dateinamen bzw. Prüfergebnis nicht übersprungen (Handy bleibt wegen Tastatur); nach Taste E weniger Tabs bis zu den Absätzen; Signatur „Tippen“ verliert keine ersten Zeichen (Fokus nicht per rAF verzögern, `SignatureDialog.tsx`); Kommentar-Popover nach Esc nicht mehr im Tab-Ablauf (prüfen, ggf. beheben).
- Neues Textfeld: Schriftgröße/-art an den umgebenden Text anlehnen, wenn sauber möglich (sonst begründet offen).

### T25.6 Leiste, Dateiname, dunkles Schema, Doku (Persona/Minor, `/impeccable polish`)
- „Mehr“ bei 1280/768 nicht nur „···“ (Wort oder sichtbare Beschriftung); Kürzel nicht erst ab 1600 px erkennbar (z. B. im Tooltip).
- Dateiknopf: keine Lücke vor „.pdf“, leerer Zuletzt-Platz frisst keinen Platz, letztes Wort auch bei 1280–1599, wo es passt.
- Folien-Panel bei 1280: zu als reines Icon mit Zahl – erkennbarer machen.
- Panel-Einträge nach Art gruppiert oder sortierbar (prüfen, was zum Folienmodell passt).
- Zoom-Untergrenze unter 50 % (z. B. 25 %) für den Überblick.
- Dunkles Schema: Unterschrift-Radios sichtbar, Leiste hebt sich von der Arbeitsfläche ab, `#shortcuts-toggle-note` und gewählter Folien-Eintrag ≥ 4,5:1 mit Luft.
- Doku-Lücken laut B in `DESIGN.md`: Alias-Tokens, `--font-ui`/`--font-mono`, `--on-page-*`, `--redact-pending(-line)`, Siegel-Tokens (doppelte Hex-Werte in `app.css` zusammenführen), Layout-Tokens `--tabbar-h`, `--foil-panel-w`, `--bar-dock-h`.

### T25.7 Abschluss
- Erneute `/impeccable critique`, Vergleich mit 28/40; `DESIGN.md` nachziehen; offene Punkte hier nachtragen.
- Branch pushen, PR gegen `main` mit Zusammenfassung T21–T25 (Ziel, Entscheidungen, Critique-Verlauf, offene Punkte, Testplan). Nicht mergen, kein Auto-Merge.

## Nicht in T25

- Mehrfachauswahl auf der Seite.
- Allgemeine Hilfe über Kürzel-Übersicht und „Mehr dazu“ hinaus.
