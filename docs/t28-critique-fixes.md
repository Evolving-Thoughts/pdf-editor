# T28 – Funde der Critique nach T27 (28/40)

Grundlage: `.impeccable/critique/2026-12-08T07-05-46Z__src-ui-app-tsx.md` (28/40, ein P1, fünf P2) und der Abschnitt T27.9 in `docs/t27-critique-fixes.md`. Auftrag des Nutzers (2026-12-08), auf die Frage, ob der P1 und die P2-Funde behoben werden sollen: „Alle und außerdem nochmal den Kommentar der ci checken, danach committen und pushen“.

Der neue Copilot-Kommentar (`pageBackground` stürzt ab, wenn die Leinwand nicht lesbar ist) ist schon behoben (Commit 9039bb5, Test `tests/ui/pageBackground.test.ts`).

Alles landet auf `claude/t21-redesign-620588`, also in PR #27. Grenzen und Prüfregeln wie T27 (`docs/t27-critique-fixes.md`, „Grenzen“; `t26-brief.md`, „Gezielt prüfen“).

## Entscheidungen (2026-12-08, von der Leitsession getroffen)

1. **Esc in einem Textfeld** beendet das Schreiben. Der Fokus geht dann auf das Textfeld als Objekt (seine Ziehfläche oder den Gruppenrahmen), nicht auf `<body>`. Pfeiltasten verschieben nur, wenn das gewählte Objekt den Fokus hat. Ein zweites Esc hebt die Auswahl auf.
2. **Graue Fläche in „Text ändern“:** Beim Öffnen bleibt die Seite stehen, wie seit T27.3. Danach rückt sie in einer kurzen Bewegung an ihren Platz unter dem Kopf. Dafür gelten die Tokens `--dur`/`--ease`, und die Fläche verschwindet. Bei reduzierter Bewegung geschieht das als kurzes Überblenden statt als Fahrt. Die Lage bleibt erhalten, die graue Fläche bleibt nicht stehen.
3. **Sperren:** Gesperrt wird nur ein Absatz, den eine Ergänzung wirklich überdeckt, mit einer kleinen Toleranz statt eines großen Rands. Der Grund ist am Touchgerät per Tipp erreichbar, nicht nur per Hover.

## Tickets

### T28.1 [P1] Tastatur auf der Seite: Esc, Pfeiltasten, Panel, Enter (`/impeccable harden`)
- Esc im Textfeld (`src/ui/TextboxView.tsx`, heute nur `blur()`) setzt nach Entscheidung 1 den Fokus auf das Objekt.
- Pfeiltasten verschieben ein gewähltes Objekt nur, wenn es (oder sein Gruppenrahmen) den Fokus hat.
- Wer ein Objekt im Folien-Panel wählt, kann es danach per Tastatur bewegen. Entweder geht der Fokus auf das Objekt auf der Seite, oder es gibt einen klaren Weg dorthin, etwa Enter im Panel-Eintrag.
- Ein per Enter gesetztes Textfeld landet an einer sinnvollen Stelle. Gibt es eine Textauswahl oder eine Formularlinie in der Nähe des sichtbaren Bereichs, gilt die. Sonst gilt wie bisher die Mitte, und der Ansage-Text sagt, wo das Feld steht.
- Smoke: Esc → Fokus auf dem Objekt, Pfeiltaste bewegt es sichtbar, kein Fokus auf `body`.
- Umgesetzt (T28.1): Esc im Textfeld legt den Fokus auf den Griff „Textfeld verschieben“ (Enter dort bearbeitet wieder, ein zweites Esc hebt die Auswahl auf und lässt den Fokus auf der Seite). Pfeiltasten bewegen nur, was selbst oder mit seinem Gruppenrahmen den Fokus hat (`holdsChosen` in `src/ui/objectFocus.ts`). Ein Klick auf ein Textfeld, ein Panel-Eintrag, ein eingefügtes Bild, ein eingefügtes Textfeld (Strg+V) und ein per Enter gesetztes Symbol oder Stempel geben dem Objekt den Fokus; Enter und Esc in den Maßfeldern eines Bilds führen zum Bild zurück. Enter mit „Ausfüllen“ setzt das Textfeld hinter einen markierten Text (auch wenn er vor dem Werkzeugwechsel markiert war) oder an den Anfang der nächsten Linie aus `____`/`....` im sichtbaren Bereich, sonst in die Mitte; die Ansage sagt, wo es steht (`textSpot`, `fillLines`, `textSpotNotice` in `src/core/keyboardPlacement.ts`). Smoke `object-focus-smoke`.

### T28.2 [P2] „Text ändern“ ohne graue Fläche, Zoom am Handy ruhig (`/impeccable animate`)
- Entscheidung 2 umsetzen (`--steady-lead` aus T27.3, `src/core/steadyScroll.ts`, `App.tsx`).
- Am Handy steht im Kopf eine kurze Anleitung, oder sie ist ohne Suchen erreichbar.
- Der erste Tipp springt nicht von 62 auf 72 %. Der Absatz-Zoom wählt beim Öffnen gleich die Stufe, die er beim Tippen braucht, oder er bleibt.
- Der Smoke `source-text-steady` bleibt grün (Lage hält). Neu prüft er, dass nach der Bewegung keine Fläche über der Seite bleibt.
- Umgesetzt (T28.2): „Text ändern“ öffnet mitten im Dokument weiter mit 0 px Versatz; nach einem Moment (`--dur`) fährt die Seite in `--dur` mit `--ease` unter den Kopf, der Raum `--steady-lead` ist dann weg (`settleLead`/`leadFrames` in `src/core/steadyScroll.ts`, `settleSteadyLead` in `src/ui/useSteadyContent.ts`). Das Layout ist sofort fertig und nur das Bild läuft (Web Animations, `data-lead-motion`), deshalb setzen Wischen, Mausrad und Tasten die Seite sofort, ohne den Scroll anzufassen; bei reduzierter Bewegung blendet sie an der alten Stelle aus und an der neuen ein. „Beenden“ gibt dem Dokument die Seite dort, wo „Text ändern“ sie zuletzt zeigte. Am Handy steht die Anleitung im Kopf, bis der erste Absatz geöffnet ist (`data-guide`). Der Absatz-Zoom bleibt, wenn er weniger als ein Viertel mehr brächte (`MIN_STEP`, 62 → 72 % bleibt 62 %). Smokes `source-text-steady` (erster gezeichneter Platz, Fahrt bzw. Überblenden, kein Raum danach, Mausrad beendet die Fahrt, kleiner Zoomschritt bleibt, Anleitung im Kopf) und `source-text-phone` (Kopfzeile plus Anleitung).

### T28.3 [P2] Freie Stiftlinie heißt „Zeichnung“ (`/impeccable clarify`)
- Im Panel, im Filter und im Schwärzen-Dialog heißt eine freie Linie „Zeichnung“, eine Unterschrift „Unterschrift“ (`src/core/foil.ts:145`, `src/core/redactionImpact.ts:78`).
- Der Filter hat eine eigene Gruppe „Zeichnungen“, wenn es welche gibt.
- Unit-Tests zuerst.
- Umgesetzt (T28.3): Freie Stiftlinien heißen auf der Folie, in der Export-Zusammenfassung und im Schwärzen-Dialog „Zeichnung“ (`foil.ts`, `redactionImpact.ts`); eigene Filter-Kategorie `drawing` mit Chip „Zeichnung“ (nur wenn es welche gibt), „Unterschrift“ zählt nur noch Unterschriften aus dem Dialog. Der Entfernen-Knopf im Panel heißt „Diese Zeichnung löschen“, weil „Zeichnung löschen“ schon der Knopf der Stiftleiste für alle Zeichnungen ist. DESIGN.md (Panel, Filter) nachgezogen; `multi-select-smoke` prüft Titel, Chip und Knopf.

### T28.4 [P2] Sperren genau und erklärt (`/impeccable clarify`)
- Entscheidung 3 umsetzen. Eine Unterschrift auf einem Absatz sperrt genau diesen.
- Beim Setzen einer Ergänzung auf Text, der dadurch für „Text ändern“ gesperrt wird, erscheint einmal pro Dokument ein ruhiger Hinweis mit „Mehr dazu“.
- Das Schloss an Thumbnail und Handy-Tab erklärt sich per Tipp.
- Unit-Tests für die Sperrfläche zuerst, Smoke `source-text-locks` erweitern.
- Umgesetzt (T28.4): Zu groß war die Überlappungsprüfung, nicht die Unterschrift: Das Feld eines Absatzes ist sein volles Schriftband (bis 0,93 der Schriftgröße über der Grundlinie), und schon 1 pt Nähe (`TOUCH`) zählte. Im Fall der Critique reichte die Unterschrift 0,2 pt in das Band des zweiten Absatzes, mit dem halben Strich, den die Fläche einer Unterschrift doppelt zählte, 0,9 pt. Jetzt sperrt eine Ergänzung nur, wo sie mehr als 2 pt hineinreicht (`COVER` in `paragraphLocks.ts`, auch für die Prüfung beim Übernehmen), und eine Unterschrift zählt ohne zusätzlichen Strich. Die erste Sperre im Dokument sagt ein ruhiger Hinweis mit „Mehr dazu“ (Hilfe „Text ändern“, neuer Punkt) und Schließen (`LockNote`, `watchLocks` in `src/ui/lockNotice.ts`; `useTextLocks` meldet jetzt, ob die Sperren des Dokuments schon bekannt sind). Am Touchgerät erklärt ein Tipp auf das Thumbnail mit Schloss bzw. den Tab „Text ändern“ mit Schloss die Sperre an Ort und Stelle (`tapped`, `LockableButton explain`). Smoke `source-text-locks`: Hinweis einmal, Unterschrift sperrt einen Absatz, „Mehr dazu“ öffnet die Hilfe, Tipp auf Tab (390) und Thumbnail (768).

### T28.5 [P2] 320 px ohne Überlauf (`/impeccable adapt`)
- Die Ausfüllen-Leiste (`.floating-bar.minibar`) passt bei 320 px, „Textfeld löschen“ ist ganz sichtbar.
- Der Hinweis der Schwärzen-Leiste ist nicht gekappt. Die Seite bekommt bei 320 px wieder deutlich mehr als 51 % der Höhe.
- Ein Smoke prüft bei 320 px: Keine Leiste ragt über den Rand.
- Umgesetzt (T28.5): Unter 384 px stehen in der Textleiste Schriftart, Fett, Größe, „Mehr für das Textfeld“ und der Mülleimer; Kursiv, Unterstrichen und „Drehung zurücksetzen“ öffnen aus „Mehr“ als Liste über der Leiste (Tipp lässt den Cursor im Feld, per Tastatur nimmt die Liste den Fokus; `TextMore`, `useNarrowPhone`). Die Schwärzen-Leiste stellt dort den Papierkorb neben den Satz (auch im DOM), lässt den Swatch weg und hat zwei statt drei Zeilen (Seite 58 statt 51 % bei 320 × 640); die Sätze sind kürzer und stehen ganz: „Zieh einen Rahmen oder markiere Text oder Suchtreffer.“, „Noch nicht entfernt. Vor dem Export anwenden oder verwerfen.“ (`redaction-smoke` angepasst). `phone-chrome-smoke` prüft bei 320 Kopf, Zeile, Tabs, Textleiste (auch gedreht, mit „Mehr“ per Tipp und Tastatur), Schwärzen leer und mit Bereich, Stift- und Formleiste: nichts ragt über den Rand, kein Satz gekappt, Seite ≥ 56 %.

### T28.6 [P2] Handy: Status, Leisten, Auswahl-Menü (`/impeccable adapt`)
- Vor der ersten Änderung liest sich der Status nicht wie ein Befehl, etwa „Noch nichts geändert · nur auf diesem Gerät“. Bei 320 px fehlt nach dem Speichern „Gespeichert“ nicht ganz: Das Häkchen bekommt ein für Screenreader und Tooltip eindeutiges Wort.
- Am Handy mit Formularfeldern stehen unten höchstens zwei Leisten.
- „Mehr für die Auswahl“ verdeckt die gewählten Objekte nicht. Die Seite rückt, oder das Menü öffnet so, dass die Gewählten sichtbar bleiben.
- Umgesetzt (T28.6): Vor der ersten Änderung steht am Handy „Unverändert · nur auf diesem Gerät“ (`brief` in `saveStatus.ts`; „Noch nichts geändert“ passt bei 384–390 px nicht ganz). Unter 384 px trägt das Icon das Wort: Bild „Gespeichert“ (bzw. „Unverändert“, „Speichert …“) mit gleichem Tooltip (`Icon word`). „Felder hervorheben“ steht am Handy als abhakbarer Eintrag im Dateimenü statt als Zeile über den Tabs, unten stehen so höchstens zwei Leisten. „Mehr für die Auswahl“ hat zwei Spalten (höchstens halbe Höhe), und beim Öffnen rückt die Seite die Gewählten zwischen Kopf und Liste (`clearOfList`, Unit-Tests; `keepInSight`), sonst wird die Liste kürzer. Smokes `phone-chrome` (Wort, Icon-Name und Tooltip), `editor-layout` (Formular am Handy: keine Zusatzzeile, Eintrag im Dateimenü schaltet), `multi-select` (390 und 320: keine Gewählte unter der Liste; ohne `keepInSight` rot bei 320).

### T28.7 Abschluss
- Voller `npm run qa:ci` lokal und in der GitHub-CI grün.
- DESIGN.md nachgezogen.
- PR #27: Beschreibung und offene Punkte ergänzen.

- Umgesetzt (T28.7): Voller `npm run qa:ci` lokal grün (69 PASS, 0 FAIL, 3 NOT_RUN). DESIGN.md wurde in den Tickets T28.1–T28.6 jeweils mitgezogen. Zwei Smokes waren wegen neuer Absicht anzupassen: `large-document` (nach dem zweiten Esc hält der Fokus seine Seite geladen) und `keyboard-place` (der Sperr-Hinweis trägt dieselbe Klasse wie der Werkzeug-Hinweis). Der Copilot-Hinweis zu `pageBackground` ist behoben, die übrigen drei Hinweise sind auf GitHub begründet beantwortet (sie gelten unter React 19 nicht).

### T28.8 Kleinigkeiten
- Schwärzen-Leiste bei 320 px: Auch mit zweistelliger Anzahl („12 Bereiche vorgemerkt“ samt Satz), mit der Warnung „N Bereiche schneiden ein Wort an.“ und den übrigen Hinweisen steht der Text ungekürzt. `narrowBars()` in `phone-chrome-smoke` prüft den Fall mit 12 Bereichen.
- Entf/Backspace löschen ein gewähltes Objekt nur, wenn es selbst oder sein Gruppenrahmen den Fokus hat (dieselbe Regel wie die Pfeiltasten in T28.1, `holdsChosen`), auch bei Gruppen und Schwärzungsbereichen. Entf im Panel, Menü oder Feld löscht nichts auf der Seite. `object-focus-smoke` prüft es und ist ohne den Fix rot.
- „Felder hervorheben“ im Datei-Menü am Handy ist bei abgehobener Folie gesperrt, mit Grund (`Lockable`/`locks.ts`). `editor-layout-smoke` prüft es.
- Umgesetzt (T28.8): Am Handy (≤ 640 px) wird der Satz der Schwärzen-Leiste nicht mehr gekappt (kein `line-clamp`); zwei Zeilen bleiben reserviert, ein längerer Satz nimmt eine dritte (bei 320 × 640 mit 12 Bereichen: Satz ganz, Seite ≥ 50 %). `narrowBars()` legt 12 Bereiche über die halbe Zeile (Warnung ganz), deckt sie über „Zeilen ganz abdecken“ ab (Hinweis ganz); ohne die CSS-Änderung rot. Entf/Backspace prüfen im globalen Handler `holdsChosen` für Einzelobjekte, Gruppen und Schwärzungsbereiche; `object-focus-smoke` prüft Panel, Datei-Menü, Maßfeld, Schwärzen-Leiste (nichts gelöscht) und Griff, Bild, Gruppenrahmen, Bereich (gelöscht), ohne den Fix rot. `multi-select-smoke` fokussiert vor Entf den Gruppenrahmen (vorher löschte Entf aus der Liste „Ausrichten und verteilen“). Neue `LockedAction` `highlightFields`, nur bei abgehobener Folie gesperrt (Unit-Test zuerst rot); `editor-layout-smoke` hebt am Handy die Folie ab und prüft Sperre, Grund und Wirkungslosigkeit des Eintrags und wartet nach dem Umstellen der Breite auf die Tab-Leiste des Handys (vorher maß er gelegentlich noch die Desktop-Leiste, 527 px).

## Offene Punkte

- Auf einem echten Gerät: Abbruch der „Text ändern“-Fahrt beim Wischen auf dem iPhone; Touch der Mehrfachauswahl in WebKit.
- T28.1: Als Formularlinie gelten nur `___` und `....` im Seitentext, keine gezeichneten Linien. Symbol und Stempel landen per Enter weiter in der Mitte. Esc in echten PDF-Formularfeldern macht nur `blur()`. Am Handy behält das Folien-Blatt den Fokus nach einem Panel-Eintrag.
- T28.2: Nach der Fahrt gibt „Beenden“ die Seite unter dem Kopf zurück, nicht die Lage vor dem Öffnen.
- T28.3: Eine mit dem Stift gezeichnete Unterschrift heißt „Zeichnung“; Unterschrift ist nur, was über den Dialog entsteht.
- T28.4: Der Sperr-Hinweis nennt die Ergänzung nicht beim Namen. Kommentar-Pins sperren weiter. „Einmal pro Dokument“ gilt pro Öffnen.
- T28.6: Ein Tipp genau auf das 12-px-Häkchen öffnet das Datei-Menü nicht mehr. Am Dokumentende wird die Liste von „Mehr für die Auswahl“ kürzer statt die Seite zu rücken. „Ausrichten und verteilen“ verdeckt am Desktop das erste Objekt.
- P3 aus der Critique nach T27 unverändert offen (Pin-Nummern, Dateiname bei 1280, Hilfe-Hierarchie, Öffnen-Fehler, Fertig-Siegel, schwache Grenzen).

## Reihenfolge

T28.1 → T28.3 → T28.2 → T28.4 → T28.5 → T28.6 nacheinander (gemeinsame Dateien), zuletzt T28.7; danach T28.8.
