# T27 – Funde der Abschluss-Critique (29/40) und Reste der Mehrfachauswahl

Grundlage: `.impeccable/critique/2026-12-07T19-29-47Z__src-ui-app-tsx.md` (29/40, ein P1, fünf P2), die offenen Punkte unter T26.15 in `docs/t26-precise-redaction-and-fixes.md` und die Notizen zu T26.16. Auftrag des Nutzers (2026-12-07), auf die Frage, ob P1 und P2 noch behoben werden sollen: „Ja, alle und die punkte die von der mehrfachauswahl noch offen sind.“

Alles landet auf `claude/t21-redesign-620588` und damit in PR #27.

## Grenzen

Wie T26: Kern framework-frei (ADR-004), jede Änderung über den Befehlsstapel (ADR-002) und rückgängig zu machen. Accessible Names nur zusammen mit den Smokes ändern. Tastatur, Screenreader und Handy bis 320 px bleiben Pflicht. Neue Zustände bekommen vorher einen ausdrücklichen Typ (Skill `implicit-state-machines`). Kernlogik testgetrieben. Geprüft wird gezielt (siehe `t26-brief.md`, „Gezielt prüfen“), der volle `qa:ci` läuft in der GitHub-CI nach dem Push. Ein Commit pro Ticket.

## Entscheidungen (2026-12-07, von der Leitsession getroffen)

1. **Kommentare:** Mit aktivem Kommentar-Werkzeug zählt auf Touch nur der sichtbare Pin als Treffer. Ein Tipp daneben setzt einen neuen Pin. Öffnet doch ein vorhandener Pin, steht der Cursor nicht am Textende, und der Kopf sagt „Kommentar N bearbeiten“. Getippter Text wird nie still an einen fremden Kommentar gehängt.
2. **Wortschatz:** Die Handy-Tabs behalten kurze Wörter, wenn die vollen Namen bei 320 px nicht in 12 px passen. Dann nennen alle Texte (Hilfe, Dialoge, Hinweise) die Aufgabe so, wie sie auf dem jeweiligen Gerät zu sehen ist, aus einer einzigen Quelle (`tools.ts`). Kein Text darf auf einen Namen verweisen, der auf dem Gerät nirgends steht.
3. **„gesperrt“:** Das Wort erscheint nur in „Text ändern“. Außerhalb davon zeigt das Thumbnail höchstens ein wortloses Zeichen mit Tooltip („Text ändern: 1 Absatz gesperrt, weil …“). „geschwärzt“ bleibt immer sichtbar.

## Tickets

### T27.1 [P1] Nahe Kommentare am Handy verschmelzen nicht (`/impeccable harden`)
- Stellen: `src/ui/app.css` (Touch-Fläche `max(100%, 44px)` an `.comment-pin`), `src/ui/PageView.tsx` (Tipp auf `.comment-pin` legt nichts an), `clearOfPins`.
- Mit „Kommentieren“ aktiv: Ein Tipp außerhalb des sichtbaren Pins setzt einen neuen Pin mit Abstand (`clearOfPins`), auch wenn er in der 44-px-Fläche liegt. Ohne aktives Werkzeug bleibt die 44-px-Fläche, damit Pins gut zu treffen sind.
- Öffnet ein vorhandener Pin: Der Cursor steht am Anfang oder der Text ist markiert, nicht am Ende. Der Kopf zeigt „Kommentar N bearbeiten“.
- Smoke `comments-touch` (oder ein neuer) prüft bei 390 px und 62 % Zoom: Zwei Tipps im Abstand von zwei Zeilen ergeben zwei Kommentare mit getrenntem Text.
- Umgesetzt (T27.1): Mit „Kommentieren“ auf Touch zählt nur der sichtbare Pin (CSS-Fläche gleich dem Pin, dazu `besideSeenPin` in `src/ui/pinTap.ts` gegen die Touch-Anpassung des Browsers, die einen Tipp daneben auf den Pin rückt); ein Tipp daneben setzt über `clearOfPins` einen neuen Pin, der Klick am Ende des Tipps wird verworfen (`swallowNextClick`). Ein Tipp auf einen Pin mit Text setzt den Cursor an den Anfang; das Popover hat einen Kopf „Kommentar N“ bzw. „Kommentar N bearbeiten“. Maus und Tastatur unverändert (Cursor am Ende, `comment-pin-focus`). `comments-touch` prüft bei 390 px/62 %: zwei Tipps zwei Zeilen auseinander (in der alten 44-px-Fläche) ergeben „Kommentar 1: EINS“ und „Kommentar 2: ZWEI“, getrennt; Tipp auf den Pin → Cursor 0, Kopf „Kommentar 1 bearbeiten“; ohne Werkzeug weiter 44 px.

### T27.2 [P2] Pins verdecken keine Wörter (`/impeccable layout`)
- Stelle: `pinSpots` in `src/core/commentPins.ts`. Bei 16-pt-Zeilen und langen Zeilen findet der Pin heute keinen Platz am Wortrand.
- Lösung: zwischen die Zeilen ausweichen oder den Pin mit seiner Spitze an den Anker setzen, so dass der Pinkörper über dem Zeilenzwischenraum oder am Rand liegt. Erst Unit-Tests mit 12-, 16- und 24-pt-Zeilen, dann Code.
- Belegen bei 1440, 768 und 390 px: Kein Pin deckt ein Wort (Overlay-Prüfung wie in `comment-pins-smoke`).
- Umgesetzt (T27.2): `pinSpots` sucht erst wie bisher am Wortrand (höchstens sechs Pin-Größen); ist dort nichts frei, kommen weiter entfernte Plätze dazu (`offText`): vor dem Anfang und hinter dem Ende der Zeile sowie in der Spalte des Punkts zwischen zwei Zeilen bzw. über und unter dem Absatz – der nächste freie gewinnt, der Punkt bleibt mit Linie markiert. Unit-Tests mit 12-, 16- und 24-pt-Zeilen (100 % und Touch 62 %, ein Pin und drei Pins auf Nachbarzeilen). `comment-pins-smoke` hat einen dichten Absatz langer Zeilen und läuft jetzt bei 1440, 768 und 390: kein Pin deckt ein Wort (mit dem alten Code rot). `comments-touch` (T27.1) tippt jetzt zweimal an derselben Stelle zwei Zeilen auseinander und einmal knapp neben einen Pin.

### T27.3 [P2] „Text ändern“ am Handy ohne Sprung (`/impeccable layout`)
- Mitten im Dokument öffnet heute die untere Seite (−258 px), nach „Beenden“ steht das Dokument 162 px tiefer.
- Öffnen: die überwiegend sichtbare Seite wählen und ihre Lage übergeben. Beenden: zurück an dieselbe Stelle. Stellen: `handedTop`/`placePageTop` in `src/ui/App.tsx` und `src/core/steadyScroll.ts`.
- Ab 1280 px ist der Kopf von `SourceTextPanel` einzeilig, und der Seitenanfang ist nicht angeschnitten.
- Am Handy zoomt der Absatz-Zoom höchstens auf die Bildschirmbreite, Zeilenenden werden nicht abgeschnitten.
- Smoke misst Öffnen und Beenden mitten im Dokument bei 390 und 768 px: höchstens 2 px Versatz.
- Umgesetzt (T27.3): Ursache war, dass „Text ändern“ eine Seite nicht tiefer stellen konnte, als es seine Seite beginnt (`placePageTop` klemmte bei 0); mitten im Dokument ist die überwiegend sichtbare Seite aber oft die untere. Jetzt gibt `placePageTop` dafür Raum über der Seite (`lead`, CSS `--steady-lead` am `::before` des Scrollers), `followAboveStart` lässt ihn wachsen, wenn der Kopf darüber schrumpft, und `handedPage` (`src/core/pageViewport.ts`) liefert Seite und Lage aus einer Messung. Ab 780 px Kopfbreite ist der Kopf einzeilig (Anleitung ein Satz, der zweite unter „Mehr dazu“; der Absatzzustand ersetzt die Anleitung), der Seitentext liegt am Anfang unter ihm frei. Am Handy hält `caretScroll` einen Absatz, der in die Breite passt, beim Tippen ganz im Bild (die Zeilenenden fielen beim Umbruch des Cursors heraus, der Zoom selbst passte). Neuer Smoke `source-text-steady` (390/768: beide Seitenlagen, Öffnen und Beenden 0 px, ohne Fix −247 px; 1440/1280 Kopf einzeilig, erster Text unter dem Kopf; 390 Rahmen nach dem Tippen im Bild).

### T27.4 [P2] Ein Wortschatz, Status vollständig (`/impeccable clarify`)
- Entscheidung 2 umsetzen: Texte nennen die Aufgabe so, wie sie auf dem Gerät steht, aus einer Quelle (`short` in `src/ui/tools.ts`, `phoneTabName`). Betroffen sind mindestens die Hilfe (`src/help/*.md`), der Unterschrift-Dialog („Löschen geht jederzeit über …“) und Hinweise.
- Die Hilfe sagt am Handy „tippe“ statt „klicke“ und nennt keine Tasten, die es dort nicht gibt.
- Speicherstatus am Handy: kurz und vollständig „Gespeichert · nur auf diesem Gerät“, die Uhrzeit hinter ⓘ. Bei 320 px darf es kürzer werden, „nur auf diesem Gerät“ bleibt sichtbar.
- Smokes `phone-chrome` und `help` prüfen, dass kein Text am Handy einen Namen nennt, der dort nicht sichtbar ist.
- Umgesetzt (T27.4): Eine Quelle für Aufgabennamen, `visibleName`/`taskName` in `src/ui/tools.ts` (am Handy das `short` des Tabs), dazu `useTaskName`/`usePhoneLayout`/`useKeysAtHand` in `src/ui/device.ts`. Die Hilfe-Dateien tragen Platzhalter (`{tool:sign}`, `{klicke|tippe}`, `{keys:…|…}`), die `wordHelp`/`wordedSections` in `src/core/help.ts` auflösen; am Handy sagt die Hilfe „Signieren“/„Notiz“ und „tippe“, nennt keine Tasten und lässt „Tastenkürzel“ ohne Tastatur weg, die Suche findet beide Namen; am Desktop ist der Text unverändert (Vergleich vorher/nachher). Ebenso der Unterschrift-Dialog („Löschen geht jederzeit über „Signieren““), der Hinweis nach einer Werkzeugtaste und F1 in „Mehr“ (nur mit Tasten). Speicherstatus am Handy kurz und ganz: „Gespeichert · nur auf diesem Gerät“ (vorher „Speichern an“), die Zeile läuft unter ⓘ weiter; unter 384 px ein Icon statt des Worts, „nur auf diesem Gerät“ bleibt; Uhrzeit hinter ⓘ, vorgelesen wird die volle Zeile. Der Hilfe-Link unter „Details“ lag am Handy über dem Dateinamen, er steht jetzt im Hinweis. `help-smoke` prüft am Handy Hilfe, „Mehr“ und Unterschrift-Dialog auf versteckte Namen, Klicks und Tasten sowie die Suche (mit den alten Texten rot); `phone-chrome-smoke` prüft die Statuszeile bei 390 und 320 ungekürzt, Vorlesetext und Uhrzeit hinter ⓘ.
- Umgesetzt (T27.4b): Tooltips sprechen wie die Hilfe: `visibleHint` in `src/ui/tools.ts` löst die Platzhalter der `hint`-Texte mit `wordHelp` und dem Wortschatz des Geräts (`useHelpWording`) auf, am Handy also „Tipp auf die Seite setzt eine Notiz“, „per Tipp setzen“ und kein Drag & Drop (Leiste, „Mehr“, Symbol- und Stempelwahl). „Text ändern“ nimmt seine Texte mit Gesten und Tasten aus `src/ui/sourceWording.ts`: Ohne Tastatur nennt „Mehr dazu“ statt der Tastenzeile den Knopf „Rückgängig“ oben und „Beenden“, die Anleitung sagt „antippen“, ein Tipp nennt den Grund, und Hinweise sagen „„Rückgängig“ oben nimmt das zurück“ statt „Strg+Z“. `help-smoke` prüft am Handy Tooltips, „Mehr dazu“ und dass die genannten Knöpfe da sind; der Text-Leser des Smokes zählt jetzt auch Text in `display: contents`.

### T27.5 [P2] Feldkanten mindestens 3:1 (`/impeccable polish`)
- Ein Token `--field-edge` mit mindestens 3:1 zu Papier und Fläche, hell und dunkel, für alle Eingaben und Auswahlfelder: `#export-name`, `select` in `.redaction-bar` und `.minibar`, Hilfe-Suche, Kommentar-`textarea` und alle übrigen.
- Der Kontrast-Test (wie bei `--switch-off`) prüft das Token in beiden Schemata.
- DESIGN.md nennt das Token für Felder.
- Umgesetzt (T27.5): Neues Token `--field-edge` (hell #798c91, dunkel #627e85; ≥ 3,08:1 zu `--paper`, `--surf` und `--canvas` in beiden Schemata, vorher `--line` 1,38:1 bzw. `--line-strong` 1,72:1). Es trägt die Grundregel aller Eingaben, Textfelder und Auswahlfelder (`src/index.css`) und jede eigene Feldregel in `app.css`: Auswahlfelder in `.minibar` und `.redaction-bar`, Suche, Passwort, Hilfe-Suche, Ersatztext in „Text ändern“, Export-Qualität, Bild-Optionen, Winkel, Seitenverwaltung und die Zellen der Tabellenprüfung; Dateiname, Kommentar und Unterschrift-Name folgen der Grundregel. `tests/ui/contrast.test.ts` prüft das Token in beiden Schemata; neuer `field-edge-smoke` misst bei 1440 hell und dunkel jedes sichtbare Feld in Textleiste, Schwärzen-Leiste, Suche, Kommentar, Hilfe, Unterschrift und Export gegen seine Füllung und seine Umgebung (mit `--line-strong` als Token rot: 1,72:1 an allen sieben Feldern). DESIGN.md nennt das Token unter „Felder und Auswahl“.

### T27.6 [P2] „gesperrt“ nur in „Text ändern“ (`/impeccable distill`)
- Entscheidung 3 umsetzen. Stellen: `pageMark` in `src/ui/pageMarks.ts`, `RailNote.mark` in `App`.
- Das Etikett ragt nicht mehr aus `.rail-page` heraus.
- Unit-Test für `pageMark` je Modus, Smoke prüft das Thumbnail nach einer Unterschrift auf Text.
- Umgesetzt (T27.6): `pageMark(page, lock, mode)` in `src/ui/pageMarks.ts` kennt den Modus (`PageMarkMode` `'edit' | 'sourceText'`): „geschwärzt“ immer als Wort; in „Text ändern“ „gesperrt“ als Wort; beim Bearbeiten gesperrte Absätze nur als Zeichen ohne Wort (`word: null`, leises Schloss `data-mark="sign"`), ganz gesperrte Seiten (Formular) gar nicht. Der Satz in Tooltip und Beschreibung nennt den Grund: „Text ändern: 1 Absatz gesperrt, weil darauf etwas ergänzt ist“ (`textLockLabel`). Die Filterlogik aus `App` liegt jetzt in `pageMark`. Der Knopf in der Seitenleiste ist so breit wie sein Thumbnail (`width: min-content`), das Etikett bricht darunter um statt 5 px seitlich herauszuragen. Unit-Tests je Modus (zuerst rot); neuer `page-marks-smoke` (1440, 1280): nach einer Unterschrift auf Text kein lesbares „gesperrt“, ein Zeichen mit dem Satz im Tooltip, in „Text ändern“ das Wort, das Etikett unter dem Thumbnail (ohne die Breitenregel rot: 5 px); `tooltip-smoke` prüft dasselbe für „geschwärzt“, `source-text-locks-smoke` die neuen Sätze.

### T27.7 Reste der Mehrfachauswahl (`/impeccable harden`)
- **Freie Stiftlinien** (`kind: 'ink'` in `src/core/foil.ts`) sind wählbar: einzeln, mit Umschalt-Klick, im Rahmen, mit Strg/⌘+A und mit Touch-„Auswählen“. Sie bewegen sich mit einer Gruppe mit, lassen sich löschen und duplizieren und werden beim Ausrichten mit ihrer Umrissbox behandelt. Jede Aktion ist ein Befehl.
- **Randnotizen folgen der Ziehvorschau** schon während des Ziehens, nicht erst nach dem Loslassen.
- **Handy:** Die angedockte Gruppenleiste bleibt einzeilig. Seltenes kommt in ein Menü „Mehr“ der Leiste, und die Seite wird nicht stärker überdeckt als von der Textleiste.
- **ARIA:** kein `aria-selected` mehr auf `role=group` oder dem Pin-Knopf. Die Auswahl wird mit einem gültigen Muster angezeigt, etwa `aria-pressed` am Pin-Knopf oder „gewählt“ in der Beschreibung (`aria-describedby`). Die Ansage „N Ergänzungen gewählt“ bleibt. Die Smokes werden mit angepasst.
- **Folien-Panel:** Alle Gewählten einer Mehrfachauswahl sind im Panel markiert, wie bei der Einzelauswahl.
- **„Ausrichten und verteilen“:** Die sieben Knöpfe tragen sichtbare Namen oder stehen in einem Menü mit Text. Icons allein reichen nicht.
- Smoke `multi-select-smoke` erweitern: Stiftlinie in der Gruppe, Panel-Markierung, Handy-Leiste einzeilig, keine ungültigen ARIA-Attribute.
- Umgesetzt (T27.7, 1/2): Freie Stiftlinien sind wählbar. Gespeichert ist jede Linie als eigener Strich; Striche nah beieinander sind wie auf der Folie eine Zeichnung (`inkGroups`). Ein Druck auf eine Linie (unsichtbare breitere Trefferlinie) wählt die ganze Zeichnung und zieht sie gleich, Umschalt-Klick, Rahmen, Strg/⌘+A und Touch-„Auswählen“ nehmen sie ganz mit, ein Eintrag im Folien-Panel wählt sie ebenso. Gezählt wird eine Zeichnung einmal (`selectionUnits`), allein gewählt zeigt sie den Gruppenrahmen. In der Gruppe bewegt sie sich mit (Ziehen, Pfeiltasten; ihre Zuschnitte gehen mit, die Umrissbox hält am Seitenrand), Löschen und Duplizieren wirken auf alle ihre Striche, Ausrichten und Verteilen nehmen ihre Umrissbox (`unitDeltas`); jede Aktion bleibt ein Befehl. Kern testgetrieben (`selection.test.ts`, `groupEdit.test.ts`), `multi-select-smoke` prüft Maus, Tastatur, Rahmen, Ausrichten, Duplizieren, Löschen und Touch mit einer Zeichnung aus zwei Strichen.

### T27.8 Abschluss
- Voller `npm run qa:ci` lokal und in der GitHub-CI grün.
- DESIGN.md nachgezogen (Feld-Token, Pin-Lage, „gesperrt“, Gruppenleiste am Handy).
- PR #27: Titel und Beschreibung um T27 ergänzen, offene Punkte aktualisieren.

## Reihenfolge

T27.1 → T27.2 (beide Kommentare), dann T27.3, T27.4, T27.5, T27.6, T27.7 nacheinander (gemeinsame Dateien `App.tsx`, `app.css`), zuletzt T27.8.
