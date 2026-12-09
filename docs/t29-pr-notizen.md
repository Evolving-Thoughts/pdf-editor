# PR-Notizen T29, T30.1 und T32

Bausteine für die eine PR-Beschreibung (T29, T30.1, T30.2). T30.2 ergänzt seinen eigenen Abschnitt. Die Zeile 🤖 am Ende kommt erst in die PR-Beschreibung.

Umsetzung der Spec `docs/t29-architektur.md` (T29.1–T29.7). Tiefe Module ohne Framework unter `src/core/`, React liest nur noch ihre Schnappschüsse und schickt Absichten. Schwärzen-Engine (`src/core/redaction/*`), Export und Formate sind unverändert. Keine neuen Abhängigkeiten, kein neuer Test-Stack.

**`src/ui/App.tsx`: 1760 → 1573 Zeilen.**

## Was wohin gewandert ist

**T29.1 Seitentext** (85dd864)
- `src/core/textCache.ts`: ein Cache pro Dokument, die einzige Stelle, die PDF.js nach Seitentext fragt (über einen ersetzbaren Zugang). Er wird bei jeder neuen Revision verworfen, gleichzeitige Anfragen laden einmal. Es gibt nur noch einen `PageText`-Typ.
- Alle acht Aufrufer gehen über ihn. Eine Lint-Regel verbietet `getSearchText` außerhalb des Caches.

**T29.2 Vorgemerkte Schwärzungen** (366ac9d)
- `src/core/pendingRedactions.ts` besitzt die vorgemerkten Schwärzungen:
  - Absichten als je ein benannter Befehl (markieren, entfernen, umfärben, leeren, abdecken, Gruppe verschieben oder in der Größe ändern).
  - Eine Messung pro Stand; „Anwenden“ wartet auf die laufende Messung.
  - Trockenlauf, Anwenden und Reparatur.
  - Zustand als Union.
- `useRedactionRun`/`usePageText` sind entfallen. `commentNoteSide` liegt in `comments.ts`.
- `replaceRedactions` ist in `src/ui/` per Lint gesperrt.

**T29.3 Fokus und Tastenbesitz** (13534c7, 052735b)
- `src/core/keyOwner.ts`: eine reine Entscheidung, wem ein Tastendruck gehört.
- `src/ui/keyRouter.ts`: die eine Stelle, an der Tasten ankommen; die früheren Listener sind Einträge.
- `src/ui/focusPlace.ts`: eine Liste der Seitenobjekte (Id ↔ Element ↔ Fokusziel).
- Die Klickregel „Ziehen bleibt beim Objekt“ ist Teil der Entscheidung.
- Lint sperrt neue `addEventListener('key…')`.

**T29.4 Editor-Modus** (ad0da4e, c479e17)
- `src/core/editorMode.ts`: Werkzeug, Auswahl oder Signier-Schritt, bereitgelegter Stempel oder bereitgelegte Unterschrift, Hinweis, Key-Hold und zuletzt benutztes Werkzeug als ein Zustand. Jeder Befehl hat einen Übergang.
- `availability()` ist die eine Antwort mit Grund (verfügbar · gesperrt · nicht da) und nimmt `lockReason` auf. `locks.ts` ist nach `src/core/` gezogen.
- Text ändern wird über einen Übergang verlassen, der `afterSource`-Ref ist weg.

**T29.5 Text-ändern-Sitzung** (23bf97f)
- `src/core/sourceText/session.ts`: Entwürfe, Prüf-Warteschlange mit ersetzbarem Worker, Verlauf und „Beenden“ mit Rückfrage.
- Das Panel ist nur noch Bildschirm der Sitzung; `onHistory`/`onDrafts`/`onControls` sind entfallen.

**T29.6 Ansicht und Leseposition** (50ca31a, 5523bad)
- `src/core/viewport.ts` (aus `pageViewport.ts`) besitzt:
  - die Zoom-Anpassung (Breite, Panel, Fenster, Handy-Grenze, neu geladenes Dokument);
  - die gehaltene Leseposition;
  - Sprünge zu einem Punkt, die auf noch nicht gemessene Seiten warten (die `tries`-Schleifen in App sind weg);
  - die Rückkehr aus anderen Ansichten;
  - alle Umrechnungen.
- `src/core/rects.ts`: **drei** Rechteck-Typen mit Markenfeld: `PageRect` (Seitenpunkte, y nach oben), `PageTextRect` (Textpunkte, y nach unten, so wie PDF.js den Text liefert; vom Nutzer am 2026-12-08 als „Dritter Typ“ entschieden) und `ScreenRect`.
  - Die alten `Box`/`Rect` in `foil`, `pageLabels`, `pageViewport`, `pageMargin`, `barPosition`, `textRedaction`, `sourceText/space`, `sourceText/mixedBlocks` und `ui/tooltip` gehen darin auf.
  - Die Marke hat schon Verwechslungen aufgedeckt: Kommentar-Pins und `touchReach` rechneten in Textpunkten unter einem Bildschirm-Typ, `bandHits` lief mit Bildschirm-Kästen unter einem Seiten-Typ.
- Die Handumrechnungen in CommentView, PageView, TextboxView, RedactionView, RedactionLabels, ImageView, ShapeView, GroupSelection, columnNotes und App fragen das Modul. Eine Lint-Regel meldet „(… height − y) · zoom“ außerhalb von `viewport.ts`.
- `redaction/geometry.ts` und `removeGeometry.ts` sind unverändert (ADR-005).

**Doku:** `CONTEXT.md` hat neue Begriffe: Seitentext, Gesperrt / nicht da, Wartende Buchstaben, Text-ändern-Sitzung und Textpunkt. Die Spec ist um den dritten Rechteck-Typ ergänzt.

## Verhaltensänderungen

**T29.1:** keine.

**T29.2**
- Rückgängig-Schritte tragen eigene Namen pro Absicht (die Oberfläche zeigt sie heute nicht).
- „Anwenden“ misst nicht neu, sondern nutzt die Messung des Stands; das Ergebnis ist dasselbe.

**T29.3**
- Ist ein Menü fokussiert oder ein Dialog offen, gehören alle Tasten ihm. Esc, Strg+Z/Y, Strg+A/C/V, Pfeile und Entf erreichen den Editor dann nicht mehr; vorher war das nur in einem `<dialog>` gesperrt.
- Das Suchfenster nimmt Esc nicht mehr aus einem offenen Menü oder Dialog.
- „Tippen“ ist überall gleich definiert (input, textarea, select, editierbarer Text). Text ändern prüfte vorher nur `contenteditable="true"`.
- Ein aufgezogener Auswahlrahmen fängt einen Schwärzungsbereich nur noch über den Bereich, nicht über sein Anschnitt-Etikett.

**T29.4**
- Eine Werkzeug-Taste während des Neuaufbaus der Seiten nennt den Grund, wie ein Klick. Vorher passierte stumm nichts.
- Eine Taste, die eine Ansicht oder einen Dialog öffnet (E, X, D, B, U), räumt den Hinweis „… gewählt · Rückgängig“ weg.
- Jede Rückkehr zum Auswählen ohne Befehl schließt auch eine offene Symbol-/Stempelauswahl oder das Unterschriften-Menü. Vorher blieben sie in einigen Fällen offen.
- Der Enter-Hinweis fehlt während des Neuaufbaus der Seiten (Enter setzte da schon vorher nichts).

**T29.5:** keine beabsichtigt.

**T29.6**
- Der Sprung aus der Suche wartet bis zu 30 Frames auf eine noch nicht gemessene Seite. Vorher tat er dann nichts.
- „Zur Stelle“ aus der Exportprüfung und „mit dem Textwerkzeug weiter“ holen die Seite in den Blick, sobald sie eine Größe hat (bis zu 30 Frames). Vorher geschah das genau einen Frame später.
- Der Sprung aus der Folienliste wartet bis zu 30 statt 20 Frames, eine Regel für alle Sprünge.
- Die Rückkehr aus Text ändern setzt die Seite immer drei Frames nach. Vorher entfiel das, wenn schon drei Frames auf die Seite gewartet worden war.
- Zoomen mit gehaltener Leseposition misst nur Seiten mit Größe. Vorher konnte eine Seite ohne Höhe eine unendliche Position festhalten.
- **Unverändert gelassen:** „−“/„+“ in der Leiste halten die Leseposition weiterhin nicht (sie taten es auch vorher nicht). Das Modul kann es (`zoomKeepingPlace`). Ob die Knöpfe es tun sollen, ist eine eigene Entscheidung.

## T30.1 Startseite auf breiten Bildschirmen (e674471)

- Ab 1440 px stehen Text und Öffnen-Spalte als eine zentrierte Gruppe mit Maximalbreite nebeneinander, statt dass die Ablagefläche als schmaler Streifen am rechten Rand steht.
- Die Öffnen-Spalte ist eine Karte (Rahmen, `--radius-lg`, `--shadow-1`). Die Ablagefläche ist 340 px hoch, leer mindestens 380 px. Ab 2200 px werden Spalten, Überschrift und Ablagefläche noch etwas größer.
- Unter 1440 px ist alles unverändert (Stufen 1180, 900, Handy).
- Geprüft im Browser bei 1280, 1440, 1920 und 2560 px und auf dem Handy (375 px), auch der leere Zustand. Nichts läuft waagrecht über.
- Nur CSS in `src/ui/app.css`. Beschreibung in `docs/t30-startseite-und-sprachen.md`.

**Verhaltensänderung:** nur das Aussehen ab 1440 px.

## Audit implicit-state-machines (neue Module, nicht umgebaut)

Geprüft von einer frischen Instanz, nur lesend: pendingRedactions, keyOwner/keyRouter, editorMode, sourceText/session, viewport. Ein dabei gefundener eigener Fehler aus T29.6 ist behoben: `returnTo` ließ sich nicht abbrechen (5523bad, mit Test).

**Bestätigt (beides gab es schon vor T29)**
- Text ändern: Ein zweites „Beenden“, während eine Textstelle geprüft wird, schließt ohne Rückfrage, und die Textstelle geht verloren. „closing“ wird erst nach `await beforeFinish()` gesetzt; dieselbe Lücke war vorher im Panel. Lösung: ein Zustand `finishing` vor dem ersten await, die Textstelle zählt als offen.
- Sprung aus Text ändern (Kommentar zeigen, Folieneintrag, mit Textfeld weiter): Die Rückkehr setzt die Seite noch drei Frames nach und überschreibt den Sprung. Lösung: ein ausstehendes Ziel im Viewport.

**Wahrscheinlich**
- Zwei schnelle Sprünge auf ungemessene Seiten: Der erste kann bis zu 30 Frames später noch greifen. Lösung: ein Sprung zur Zeit.
- Eine abgelehnte oder übersprungene Textstelle verschwindet beim Beenden ohne Frage.
- Die Reparatur einer Schwärzung kann in „repairing“ hängen bleiben, wenn kein neuer Seitentext kommt; bei einem Dokumentwechsel könnte sie das neue Dokument treffen.

**Fragil**
- Die Sitzung prüft nach `confirm` nicht erneut, ob sie noch zum Panel gehört.
- `edit()` während einer Prüfung kann kurz zwei Prüfungen laufen lassen.
- Ein hängender Prüf-Worker sperrt „Beenden“ ohne Zeitlimit.
- `views.main === 'sourceText'` ohne gezeigtes Panel lässt einen Werkzeug-Klick still in „leaving“ enden.
- `pendingRedactions`: `prepare` null lässt die Bestätigung ohne Meldung offen; eine Änderung während des Abdeckens lässt „repaired“ mit alten Bereichen stehen; alte Messungen werden verworfen statt abgebrochen.
- Ein gehaltener Leseplatz überlebt einen Ansichtswechsel bis zum nächsten Zoom.
- `keyRouter` aktualisiert seinen Handler per `useEffect` statt per Layout-Effekt.

**Gut gelöst**
- Phasen als Unions; „Anwenden“ nutzt die Messung genau dieses Stands und prüft den Stand vor und nach dem await.
- Die Prüf-Warteschlange arbeitet mit Lauf-Token und „stale“.
- `keyOwner` ist eine reine Entscheidung.
- `EditorMode.set()` schließt ungültige Kombinationen aus.
- Viewport-Zustände sind eigene Typen; das Warten gibt nach 30 Frames auf.

Empfehlung: zuerst das doppelte „Beenden“ (mit einem fehlschlagenden Test), danach „ein Ziel zur Zeit“ im Viewport.

## Prüfung
- Nach jedem Ticket: `npm test`, `npm run lint`, `npm run build` und `npm run qa:ci` grün.
- Stand 5523bad (Ende T29): 1800 Tests grün, Lint und Build sauber; qa:ci 69 PASS, 0 FAIL, 3 NOT_RUN (echte PDFs, in CI ausgenommen), 511 s auf 3 Workern. `npm run test:pages` grün.
- Stand e674471 (T30.1): 1800 Tests grün, Lint und Build sauber; qa:ci 69 PASS, 0 FAIL, 3 NOT_RUN, 504 s.
- Einmal unter Last schlug `export-worker-smoke` fehl: Bei einem Dokument mit 1500 Seiten blieb „Export vorbereiten“ länger als 30 s gesperrt, während drei Worker liefen. Allein lief er 3 von 3 Mal grün. Die Zeiten vor und nach T29 sind gleich (15–16 s). Im vollen Lauf auf 5523bad war er grün. Er wurde nicht durch Wiederholung grün gemacht, sondern als lastabhängig vermerkt.
- Im Browser geprüft:
  - Kommentar-Pins und Textfelder sitzen nach dem Zoomen richtig.
  - Text ändern öffnen und beenden kehrt genau zur Seitenposition zurück.
  - Folien-Panel auf und zu stellt den Zoom wieder her (128 → 92 → 128 %). Die Seite stand danach 14 px versetzt; nicht geprüft, ob das schon vor T29 so war.
  - Auf dem Handy passt die Seite in die Breite, und der Sprung aus der Folienliste zum Textfeld klappt.

## T32 Seitenobjekte (Spec `docs/t32-seitenobjekte.md`)

Ein Besitzer für jeden Druck auf ein Seitenobjekt, ein Modul für alle Aktionen, eine Regel für Auswahl und Fokus danach, ein gemeinsamer Objekt-Rahmen und eine Text-ändern-Sitzung, die alles abbricht, wenn sie endet. `src/core/redaction/*` (ADR-005) ist unverändert; kein neuer Test-Stack.

**`src/ui/App.tsx`: 1626 → 1580 Zeilen.** `SourceTextPanel.tsx`: 974 → 950, ohne abgeschaltete Hook-Regeln.

### Was wohin gewandert ist
- T32.1 `core/keyOwner.ts` `pressOwner`: wem ein Pointer-Druck gehört (Fläche, Bedienelement, Objekt, Gruppenmitglied, Papier); `core/objectDrag.ts`: die Zieh-Mechanik als Zustand `ready · pressed · dragging · carrying`. `useObjectDrag` ersetzt fünf eigene Zieh-Abläufe; alle `stopPropagation` gegen Fremd-Drücke sind weg (Portale gelten als Fläche).
- T32.2 `core/objectActions.ts` (`PageObjects`): Verschieben, Tippen, Skalieren, Löschen, Auf Seite verschieben, Duplizieren, eigene Geometrie-Änderungen, für Folie und Schwärzungsbereiche; `core/objectGeometry.ts`: Rahmen, Verschieben, Begrenzen je Art. „Darf die Seite wechseln“ steht nur dort.
- T32.3 `core/selection.ts` `selectionAfter`: was nach einer Aktion gewählt ist; App übernimmt es nur in `settle`.
- T32.4 `ui/ObjectGrips.tsx` (Ecken, Enden, Drehen), `PageObjects.reshape` (nur bei Änderung festschreiben), `ui/useTypedPreview.ts`; die Bild-Leiste ist die gemeinsame `FloatingBar`.
- T32.5 `core/focusGoal.ts` (benannte Ziele, `focusGoalOf`), `ui/focusGoal.ts` (einziger DOM-Auflöser, scrollt nie).
- T32.6 `core/sourceText/session.ts`: Seiten-Analyse, Fragment-Prüfung und Glyphensuche hinter der Worker-Seam (`SourceWorker`).

### Verhaltensänderungen (V1–V6, entschieden)
- **V1** Einzelobjekte ziehen erst ab 3 px; ein Klick mit 2 px Zittern verschiebt nichts und legt keinen Schritt an. Pfeiltasten bleiben 1 Punkt, mit Shift 10. Test: `objectDrag.test.ts`, Schritt in `page-carry-smoke`.
- **V2** Schwärzungen tragen ihre Herkunft. Aus Textauswahl oder Suche (an Text gebunden) bleiben sie auf ihrer Seite, auch beim Ziehen über den Rand; von Hand gesetzte und alte ohne Herkunft wechseln die Seite; eine Gruppe mit gebundenem Mitglied wechselt nicht. Test: `objectActions.test.ts` (Herkunft, Darf-wechseln-Tabelle), Schritt in `page-carry-smoke`.
- **V3** „Auf Seite verschieben“ für von Hand gesetzte Bereiche auch am Handy, dort neben dem Satz der Schwärzen-Leiste. Test: Handy-Schritt in `page-carry-smoke`.
- **V4** Die Bild-Leiste ist die gemeinsame FloatingBar: am Handy als Blatt über der Tab-Leiste angedockt, auf dem Desktop dem Drehgriff ausweichend (`data-bar-clear`). Test: `images-smoke`.
- **V5** Der Fokus nach einer Aktion folgt einer Regel (`focusGoalOf`), wartet, bis das Ziel gezeigt ist, und scrollt nie. Tragen und Duplizieren: das Objekt oder der Gruppenrahmen auf der Zielseite. Löschen: die Seite, auf der es stand. Schwärzung anwenden: der Ersatztext, sonst „Exportieren“. Unterschrift, Bild, Fläche setzen: das Objekt. Test: `focusGoal.test.ts`.
- **V6** Beenden von Text ändern bricht Analyse, Fragment-Prüfung und Glyphensuche ab (die Glyphensuche wurde vorher nie abgebrochen). Test: `sourceTextSession.test.ts` mit gespieltem Worker. Fragment-Prüfung und Glyphensuche beenden ihren Worker. Die Analyse einer Seite läuft im gemeinsamen Zwischenspeicher weiter, damit das nächste Öffnen sie hat; die Sitzung verwirft ihre Antwort.

### Weitere Änderungen, die man sehen kann
- Folie-Gruppen mit Textmarker oder Seitenbeschriftung wechseln die Seite nicht mehr (Spec-Regel „Gruppen: nur wenn alle Mitglieder dürfen“). Bisher wanderten die erlaubten Mitglieder, der Rest blieb.
- V3 bei 320 px: Mit gewähltem Bereich bekommt der Satz der Schwärzen-Leiste eine dritte Zeile (+9 px). Ab 360 px bleibt die Höhe gleich. `phone-chrome-smoke` prüft dort die Reihenfolge der Reihen statt fester Höhen.
- Nebenfund behoben: Das Seitenfeld von „Auf Seite verschieben“ ragte am Handy links aus dem Bild, und Griffe der Schwärzung lagen darüber.
- „Auswählen“ am Handy endet, wenn die Wahl auf eine andere Seite wandert.

### Entscheidung T32.3: Die Auswahl bleibt in App
Ihre Übergänge sind schon rein im Kern (`selection.ts` mit `selectionAfter`), und App übernimmt Ergebnisse von Aktionen nur an einer Stelle (`settle`). Die übrigen zwölf Aufrufe von `selectSingle`/`setSelection` sind Klicks, Werkzeuge und Suche. Ein eigener Store im Kern brächte App kaum Zeilen weniger, aber einen weiteren Abonnement-Weg.

### Prüfung T32
- Nach jedem Ticket `npm test`, `npm run lint`, `npm run build`, `npm run qa:ci`. Stand ed8ba2c: 1994 Tests grün, Lint und Build sauber; qa:ci 71 PASS, 0 FAIL, 3 NOT_RUN (echte PDFs), 623 s auf 3 Workern.
- `source-text-steady-smoke` fiel in den vollen Läufen auf 3d3f400 und fba1eec je einmal (Analyse kam nie an). Allein 3 von 3 und unter Last 2 von 2 grün, im Lauf auf 3e58204 grün. Ursache gefunden: Der Analyse-Worker meldet sporadisch `onerror` („Die isolierte Textanalyse ist fehlgeschlagen“), nachgestellt 1 von 37 Mal gegen den Dev-Server. Nicht durch T32 verursacht und nicht durch Wiederholen grün gemacht. Abhilfe in ad76875: Der Pool verwirft Worker, die vor ihrem Einsatz scheitern, statt ihnen eine Anfrage zu geben; warum der Worker im Dev-Server selten nicht lädt, ist offen.
- `large-document-smoke` fiel unter paralleler Last an „Esc leaves the focus on its page“ (8 von 25 Läufen mit je 5 gleichzeitig). Ursache: Nach dem zweiten Esc setzte `keepFocusOnPage` den Fokus erst im nächsten Frame; bis dahin lag er auf dem Body, und Tasten in dieser Lücke gingen verloren. Der Code stammt aus T28.1, nicht aus T32.5. Jetzt zeichnet App den Werkzeugwechsel sofort (`flushSync`) und setzt den Fokus im selben Task. Der Smoke prüft das mit einem Esc im selben Task (scheitert mit dem alten Code jedes Mal); danach 25 von 25 grün.
- Im Browser durchgeklickt (1280 und 375 px):
  - Unterschrift setzen: Sie hat den Fokus, die Leiste weicht dem Drehgriff aus.
  - 2 px Zittern verschiebt nichts, 20 px verschieben genau 20 px.
  - Mit „Auf Seite verschieben“ auf Seite 2 und per Ziehen über den oberen Rand zurück auf Seite 1, gewählt und mit Fokus.
  - Eine Gruppe aus Textfeld und Unterschrift auf Seite 3 getragen; der Fokus liegt auf dem Gruppenrahmen.
  - Ein Bereich aus der Suche bietet kein „Auf Seite verschieben“ an, ein von Hand gezogener schon, am Handy neben dem Satz, und er wandert auf Seite 2.
  - Bild am Handy: Die Leiste ist als Blatt über der Tab-Leiste angedockt.
  - Text ändern öffnen und sofort beenden schließt ohne Fehler, erneutes Öffnen zeigt die Absätze nach etwa 1 s.
  - Bild löschen: Der Fokus liegt auf der Seite, auf der es stand, die Ansicht springt nicht.
- Frischer Review gegen die Spec (`/code-review`-Art, Subagent ohne Verlauf). Behoben in ed8ba2c:
  - Ein anderes Fragment zu öffnen brach die Prüfung des geänderten ab, und die Änderung ging verloren.
  - Ein fehlgeschlagenes Lesen verwarf die Entwürfe der Seite.
  - Fokus nach Löschen und nach dem Anwenden einer Schwärzung fehlte (V5); Bild einsetzen und Textfeld einfügen liefen an der Regel vorbei.
  - Löschen beendete „Auswählen“ nicht mehr.
  - Strg/⌘+Pfeil verschob vorgemerkte Bereiche.
- Bewusst offen gelassen (Folgearbeit):
  - Das Ziehen eines Kommentar-Pins (`CommentView`, wegen `clearOfPins`) und das Drehen eines Textfelds schreiben noch selbst fest statt über `PageObjects`.
  - „Weg“ und „Passt“-Anzeigen (`way`, `fits`) bleiben im Panel; die Spec nennt kein Ziel dafür.
  - V3 und V4 sind sichtbare Änderungen und nur durch Smokes geprüft, wie die Spec es erlaubt.
