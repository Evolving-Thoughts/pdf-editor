# PR-Notizen T29, T30.1, T32, T33 und T34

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

## T33 Vertiefen (Spec `docs/t33-vertiefen.md`)

Fünf Stellen, an denen die UI noch selbst entschied, entscheiden jetzt Module im Kern; die UI zeichnet und schickt Absichten. Keine neuen Abhängigkeiten, kein neuer Test-Stack, `src/core/redaction/*` unberührt.

**Zeilen:** `App.tsx` 1583 → 1568, `PagesManager.tsx` 686 → 604, `SourceTextPanel.tsx` 950 → 888.

### Was wohin gewandert ist
- **T33.1 Entfernen und Umgestalten** (952bcc4): Formleiste, Kommentare, leere Kommentare und das Folien-Panel löschen über `objects.remove`/`settle`. Jeder Befehl trägt einen eigenen Rückgängig-Namen (DE und EN); `replaceOverlays` benutzt nur noch der Radierer, ein Test hält das fest. Löschen eines Kommentars per Tastatur gibt den Fokus an das nächste Tab-Element (E3, benannter Fall `tabAfter` in `focusGoal`).
- **T33.2 Setzen** (3179fa2, 2b3fe7d): `src/core/placing.ts` mit `placementAt`, `placeLabel`, `toolAfterPlacing`; `objects.placeAt`/`place` schicken einen benannten Befehl und liefern ein AfterAction über `settle`. Zeiger und Tastatur gehen über dieselbe Aktion. Ein per Klick gesetzter Stempel ist gewählt, hat den Fokus, das Werkzeug bleibt (E1). Pins halten per Klick und Enter denselben Abstand nach sichtbarer Größe (E2, `seenPin`).
- **T33.3 Geometrie je Art** (849c945): `objectGeometry.ts` hält eine Tabelle `KINDS` (Strich, Bild, Form, Kommentar, Textfeld, Schwärzung) mit Box, Verschieben, Tragen, Größe, Änderungen und Seitenwechsel. `pageCarry.ts` entfällt, `groupEdit.ts` trägt über dieselbe Tabelle. 51 Invarianten-Tests über alle Arten.
- **T33.4 Absatzprüfung** (e350288): Die Session findet den Absatz über seine Identität (`blockIdentity`, eine Stelle), plant das Nachrücken, lässt die Seite als Vorschau bauen, rendert einmal, liest bei Bearbeitungen auf der Seite das Ergebnis für die Schutzprüfung und vergibt verschobenen Absätzen ihre neue Identität. Der Port schrumpft auf `inspect`, `preview`, `render`, `glyphs`. `leave` entscheidet selbst, ob ein Entwurf passt (`draftFit`), das Panel reicht keinen Grund mehr. Tests mit echten PDFs (pdf-lib) für passt nicht, Absatz fehlt, verschobene Entwürfe, Schutzprüfung.
- **T33.5 Seitenverwaltung** (3916615): `src/core/pagesSession.ts` mit einem Zustandstyp (frei, zuschneiden, A4 vorbereiten oder Vorschau, Löschen bestätigen, Auszug prüfen/bestätigen/speichern, einfügen), Ports für A4, Vorschau, Vorprüfung, Auszug und Import und einem Bildschirm (`attach`/`detach`) wie bei der Text-Session. Eine Regel für alle Abläufe, auch Einfügen: Abgebrochenes oder Ersetztes wird still verworfen, eine Antwort nach einer Dokumentänderung lehnt ab. „Gesperrt“ und die laufende Seitenänderung kommen aus dem Zustand; `PendingPageChange` kennt jetzt auch `extract` und `insert` (neue Sperrtexte DE/EN).
- **T33.6 Export-Freigabe** (e26d728): `src/core/exportClearance.ts` nimmt Bericht, Gegenprüfung und bestätigte Punkte und liefert die offenen und ob der Export wartet. `ExportDialog` hält nur noch eine Menge bestätigter Punkte. Tabellentests über alle Kombinationen.

### Weitere Änderungen, die man sehen kann
- Escape beendet die Wahl und lässt den Fokus auf dem, was sichtbar bleibt (Kommentar-Nadel, Objekt); nur was mit der Wahl verschwindet (Griffe, Gruppenrahmen), gibt ihn an die Seite (277bafb). Ursache für das zeitweise Scheitern von `comments-touch-smoke` (1 von 3 bis 1 von 6 Läufen).
- Folien-Panel: Nach dem Entfernen eines Eintrags liegt der Fokus auf dem Entfernen-Knopf des nächsten Eintrags statt am Seitenanfang (0e0dceb).
- Seitenverwaltung: Kommentar-Nadeln in Liste und Vorschau zeigen ihre Nummern statt „0“ (17dcb8c).
- Sperrtexte für laufendes Speichern gewählter Seiten und laufendes Einfügen.

### Prüfung T33
- Nach jedem Ticket `npm test`, `npm run lint`, `npm run build`, `npm run qa:ci` (Smokes in Edge). Stand 8c06e24: 2198 Tests in 159 Dateien grün, Lint und Build sauber; qa:ci 71 PASS, 0 FAIL, 3 NOT_RUN (echte PDFs), 472 s auf 3 Workern.
- qa:ci auf 277bafb, 3916615 und 0e0dceb je 71 PASS, 0 FAIL, 3 NOT_RUN (echte PDFs).
- `comments-touch-smoke` fiel auf T33.3 in 1 von 3 Läufen an „Enter on the pin opens the note for typing“. Ursache: Escape setzte den Fokus immer auf die Seite, auch wenn die Nadel ihn behalten sollte; je nach Zeitpunkt landete er in der Textebene. Behoben in 277bafb, danach 6 von 6 grün, ohne Wiederholen oder Warten.
- Im Browser durchgeklickt (1280 und 375 px):
  - Stempel per Klick: gewählt, mit Fokus, das Werkzeug bleibt gedrückt; Pfeil rechts verschiebt um 1 pt.
  - Pins bei 25 %: ein Klick daneben überdeckt nicht; zweimal Enter gibt Pins mit gleichem Abstand; bei 375 px halten Tippen und Enter beide 32 px.
  - Folien-Panel: Entfernen lässt den Fokus auf dem nächsten Entfernen-Knopf, Enter wiederholt.
  - Formleiste löschen: Fokus auf der Seite, Strg+Z stellt wieder her.
  - Seitenverwaltung: Zuschneiden, Löschen und A4 abbrechen mit der richtigen Meldung; Export nur gesperrt, solange etwas offen ist; Textseite einfügen; Nadeln mit Nummern.
  - Text ändern mit Nachrücken: „Absätze darunter nach unten“ → Vorschau → „Geprüft · passt“.
  - Export mit nicht darstellbaren Zeichen: „Herunterladen“ bleibt gesperrt, bis bestätigt.
- Frischer Review in zwei Achsen (`/code-review`, Subagents ohne Verlauf). Behoben in 8c06e24:
  - E4 war unvollständig: Kommentartext, Textfeld-Text und -Schrift und das Anpassen von Bild oder Form liefen unter „Objekt ändern“. Jetzt verlangen `addOverlay`, `updateOverlay` und `removeOverlay` einen Namen, der Typprüfer erzwingt E4. „Neuer Kommentar daneben“ läuft über Setzen.
  - Die Absatz-Identität entstand in der Session noch an zwei weiteren Stellen; jetzt nur über `blockIdentity`/`identityAfter`.
  - Die Regel für veraltete Antworten stand sechsmal in `pagesSession.ts`; jetzt einmal (`stillValid`).
  - Einfügen ohne Seiten landete erst auf dem Stapel und meldete dann einen Fehler; jetzt abgelehnt, bevor etwas geschieht. Esc meldet sich im Ergebnis statt über eine Flagge im Panel, die bei einem Wettlauf stehen bleiben konnte. `File | null` liegt nicht mehr im Kern.
  - Die Pin-Größe folgt einem Wechsel über 640 px; das Folien-Panel zog nach einem wirkungslosen Entfernen bei der nächsten fremden Änderung den Fokus an sich.
  - `removeGroup` nimmt seinen Namen als Parameter statt ihn von außen zu überschreiben; Alias-Namen im Panel entfernt; Meldungen der Seitenverwaltung aus einer Tabelle.
- Begründet nicht geändert:
  - Der Stift fehlt in der Tabelle Werkzeug × Enter, weil er keinen Weg per Enter hat; sein gezeichneter Strich hat einen eigenen Test („Zeichnen“, nichts gewählt).
  - Die Tests der Absatzprüfung nutzen die echten `inspect`/`preview` auf kleinen pdf-lib-PDFs statt erfundener Antworten: so prüfen sie, dass Session und Worker dieselbe Identität und dasselbe Nachrücken sehen (der Review nannte genau diese mögliche Abweichung). Die Session-Tests mit gespieltem Worker bleiben daneben.
  - Der offene Einfügen-Dialog bleibt React-Zustand: Er hält nur Eingaben (Quelle, Text, Datei, Stelle); laufend und veraltet entscheidet die Session.
  - Schwärzen aus einer Textauswahl (`redactSelection`) bleibt beim eigenen Weg; die Spec nennt „Markierungen aus einer Textauswahl“ (Textmarker), und das Schwärzen aus einer Auswahl hat seine Regeln aus T31.1.
  - Die Fokusregel des Folien-Panels bleibt im Panel: Die Liste ist kein Seitenobjekt, `focusGoal` kennt nur Seite, Objekt und Tab-Nachbar.
  - `<P extends PreviewDocument>` in der Seiten-Session bleibt, damit der Kern PDF.js nicht kennt; die Casts in `objectActions` und die fehlende Art-Marke an `Redaction` sind älter als T33.
- Offen:
  - Das Projekt hat noch keinen `verify`-Skill; die Klickliste oben ist seine Vorlage.
  - Sichtbare Folge von T33.2 und E3, durch Smokes gedeckt: Gezeichnete Formen, Textmarker und Bereiche bekommen nach dem Setzen den Fokus; ein per Zeiger gelöschter Kommentar gibt ihn an die Seite.

## T34 Dokument wechseln (Spec `docs/t34-dokumentwechsel.md`)

**`src/ui/App.tsx`: 1568 → 1545 Zeilen.** Commits: c8c35be (T34.0), 8c93858 (T34.1), 7e9b789 (T34.2), 6e285a5 (T34.3), f7c8cc4 (T34.4), 7e84078 und c18b50a (T34.5).

### Was wohin gewandert ist
- **T34.1 Dokument wechseln** (8c93858): `src/core/documentSwitch.ts` mit `LeaveGuard` und dem Signal „neues Dokument übernommen“ (`onDocument`, `generation`). `DocumentSession` fragt alle Halter vor Datei öffnen, Ablegen, Öffnen aus „Zuletzt bearbeitet“ und Löschen des gezeigten PDFs; eine spätere Öffnung gewinnt. Text ändern, Werkzeug-Modus, Anheben und die Werte pro Dokument (`useDocumentState`/`useDocumentRef`: Textstil, Quelle, Schwärzungsfarbe, Seite, Ablage, Sperr-Hinweis, Formular- und Signatur-Info) setzen sich am Signal selbst zurück. `resetView` entfällt.
- **T34.2 Speichern auf dem Gerät** (7e9b789): `src/core/persistence/deviceSave.ts` hält Liste, automatisches und manuelles Speichern (`ManualSave` als Typ) und Probleme; `useDraftPersistence` entfällt, `useDeviceSave` ist die Hülle.
- **T34.3 Fläche je Objektart** (6e285a5): `KINDS[*].area` und `areaOf` in `objectGeometry.ts`, auch gedreht. Sperre (`lockArea` = Fläche + `LOCK_MARGIN`), Seitenzahlen und Suche fragen sie; `shownArea` und `overlayBox` entfallen. Die Suche misst Textfelder weiter mit der Schrift (Port `measureLine`), der Grund steht im Testnamen.
- **T34.4 Suche als Sitzung** (f7c8cc4): `src/core/searchSession.ts` mit Index als Zustandstyp (none/loading/ready/failed), Begriff, ganzen Wörtern, Treffern, aktivem Treffer, Sprungregel und offenem Schwärzen. `SearchWindow` zeichnet nur, `searchResult` in App entfällt. Eine Regel „Suche öffnen“: Text ändern wird erst verlassen.

### Verhaltensänderungen (E1–E4, entschieden)
- E1: Datei öffnen während Text ändern mit offenen Entwürfen fragt „Verwerfen“/„Abbrechen“; Abbrechen lässt alles, wie es war. Löschen des gezeigten PDFs setzt alles pro Dokument zurück.
- E2: „Zuletzt bearbeitet“ / „Recent PDFs“ statt „Entwürfe“ in UI, Hilfe, Tests und Smokes.
- E3: gedrehte Formen, Striche und Kommentar-Nadeln sperren Seitenzahlen über ihre Fläche.
- E4: Tippen außerhalb des Dokuments (z. B. in der Suche) lässt „Gespeichert“ stehen; Umschalten von „Nur ganze Wörter“ springt immer zum ersten Treffer.

### Prüfung T34
- Stand c18b50a: 2253 Tests in 162 Dateien grün, Lint und Build sauber; qa:ci 72 PASS, 0 FAIL, 3 NOT_RUN (echte PDFs), 557 s auf 3 Workern.
- qa:ci auf 7e84078: 72 PASS, 0 FAIL, 3 NOT_RUN (echte PDFs), 538 s auf 3 Workern. Der erste Lauf (vor 7e84078) hatte 1 FAIL in `preflight-smoke`: Er tippte nach dem Doppelklick, bevor das Textfeld den Fokus hatte; einzeln und unter Last je 3 von 3 grün. Jetzt wartet der Smoke auf den Fokus statt auf Zeit.
- Durchgeklickt bei 1280 px (EN) und 375 px (DE): Datei öffnen während Text ändern (Abbrechen behält, Verwerfen öffnet), gezeigtes PDF aus „Zuletzt bearbeitet“ löschen und ein neues öffnen (Werkzeug zurückgesetzt), Tippen in der Suche („Gespeichert“ bleibt), „Nur ganze Wörter“ umschalten (Sprung zum ersten Treffer). Nur bei 1280 px: Strg+S beim Tippen (getippter Text gespeichert, Fokus bleibt) und gedrehte Form (89°) auf der Seitenzahl. Keine Konsolenfehler.
- Frischer Review in zwei Achsen (`/code-review`, Subagents ohne Verlauf). Behoben in c18b50a:
  - Abbrechen konnte Text-ändern-Entwürfe verlieren: Text ändern leerte sich beim Ja, bevor das Speichern gefragt war; scheiterte das und brach die Person ab, waren die Entwürfe weg. Jetzt leert erst das Signal; Test mit zwei Haltern, der zweite sagt Nein. Dasselbe behebt den Verlust bei einem gescheiterten Öffnen.
  - Die Suche indexierte bei jedem Öffnen des Fensters neu; die Textquelle wird jetzt je PDF gemerkt.
  - Der Hinweis „unterschriebenes Dokument“ konnte nach einem Wechsel für das neue PDF erscheinen; er zählt nur noch für die Generation, für die er geprüft wurde.
- Begründet nicht geändert:
  - Der Sicherheitsrand der Sperre ändert nicht, welche Absätze sperren: Die T28.4-Toleranz zählt bewusst ab der Fläche, damit die bestehenden Prüfungen gleich bleiben. Der Rand wirkt auf den Abstand neuer Zeilen und ist als `LOCK_MARGIN` benannt, wie die Spec verlangt. Leere Textfelder sperren nichts mehr (keine Fläche), gedrehte sperren ihre geschätzte gedrehte Box statt eines Kreises.
  - Die Suche fragt für Textfelder `textPoint`/`estimatedLineWidth` aus der Geometrie, misst aber die Breite mit der Schrift; nur so liegt ein Treffer auf seinen Buchstaben (Testname in `foilSearch.test.ts`).
  - PageView bekommt Treffer als Props aus `search.state`; einen Spiegel in App gibt es nicht mehr.
  - `useDeviceSave` nimmt die Frage beim ersten Rendern: `askConfirm` ist stabil und `t` liest die aktuelle Sprache. Ein Ref im Initialisierer verbietet die Lint-Regel `react-hooks/refs`.
  - Namen mit „draft“ in `deviceSave.ts`/`useDeviceSave.ts` folgen den bestehenden Persistenz-Typen (`DraftRecord`, `DraftSaver`); eine Umbenennung des Speicherformats gehört nicht zu T34.
  - Abmelden der Kern-Objekte (`EditorMode`, `FoilLift`, `SearchSession`, `SourceTextSession`) beim Abbau: Sie leben so lange wie die App; doppelte Instanzen gibt es nur im StrictMode der Entwicklung.
- Nachgezogen in 5b15637 (vorher offen). Stand danach: 2256 Tests in 162 Dateien grün, Lint und Build sauber; qa:ci 72 PASS, 0 FAIL, 3 NOT_RUN (echte PDFs), 454 s auf 3 Workern.
  - Eine Frage zur Zeit: Ist die Frage „Darf das Dokument verlassen werden?“ offen, wartet eine neue Wahl auf dieselbe Antwort, statt erneut zu fragen; die spätere Wahl ersetzt die frühere. Eine Frage aus anderem Grund (Löschen) wartet, bis die offene beantwortet ist. Tests: „two quick choices: one question only…“, angepasst „a newer opening wins over one still asking…“.
  - Scheitert ein Halter beim Fragen (nicht „Nein“), wirft die Sitzung `LeaveFailedError`; das gezeigte Dokument bleibt, die Meldung lautet „Das offene Dokument konnte nicht sicher verlassen werden. Der bisherige Stand bleibt geöffnet.“ statt die neue Datei zu beschuldigen, auch beim Öffnen aus „Zuletzt bearbeitet“. Tests an DocumentSession und openFailure.
- Nachgeklickt (5b15637), damit jede Breite beide Sprachen hat:
  - 375 px DE: gedrehte Form (90°) auf der Seitenzahl → „Überdeckt vorhandene Inhalte auf Seite 1“; Strg+S beim Tippen: Fokus bleibt im Textfeld, der gespeicherte Datensatz enthält den getippten Text.
  - 375 px EN: Tippen in der Suche lässt „Saved · 14:27“ stehen; „Whole words only“ von 3/3 (Seite 3) aus springt zum ersten Treffer 1/9; Text ändern + Datei öffnen: zweite Wahl während der Frage zeigt keine zweite Frage, Cancel behält „Neu ☺“, Discard öffnet formular.pdf mit leerer Folie; aktives PDF aus „Recent PDFs“ entfernen → Startseite mit Meldung, neues PDF ohne gewähltes Werkzeug.
  - 1280 px DE: gedrehte Form auf der Seitenzahl, Strg+S beim Tippen, Suche („Gespeichert“ bleibt, Sprung von 3/3 zu 1/9), Text ändern + Datei öffnen (eine Frage, Abbrechen behält, Verwerfen öffnet), aktives PDF entfernen und neues öffnen (Werkzeug zurückgesetzt). Keine Konsolenfehler aus diesen Läufen.

## T35 Funde aus dem Release-Check (Spec `docs/t35-release-fixes.md`)

### Tickets
- **T35.1 Eine geänderte Textstelle gehört zur offenen Arbeit** (002f3cb): Die Prüfung einer Textstelle hat einen ausdrücklichen Zustand mit ihrer Kennung (`FragmentCheck` mit `id`). Beenden setzt `finishing` vor dem ersten Warten (ein zweites Beenden oder Esc tut nichts), wartet auf eine laufende Prüfung und zählt die Textstelle im Feld als offene Arbeit. Ein Klick auf eine andere Textstelle bricht die Prüfung der verlassenen nicht mehr ab (C1–C3). Die Frage heißt jetzt „Eine geänderte Textstelle …“.
- **T35.2 Seitenaufbau und Reparatur an das Dokument binden** (74bb5b2): `PageView` = `shown | building | failed` ersetzt `pageBusy`. Scheitert der Aufbau, steht eine Meldung mit „Erneut versuchen“ da, und nur Rückgängig/Wiederholen bleiben frei (auch Strg+Z/Strg+Y). Ein nie angezeigter Seitenstand wird nicht gespeichert, damit „Zuletzt bearbeitet“ den letzten öffnenbaren Stand behält. Die Reparatur aus dem Export gehört zur Dokument-Generation; ein Dokumentwechsel oder ein gescheiterter Aufbau beendet sie (C4, C5). Testhaken `window.__failPageBuilds` nur im Dev-Server, neuer Smoke `page-rebuild-smoke`.
- **T35.3 Kleine schwache Stellen** (c83cecf): Der Export-Worker endet sauber, wenn ein Auftrag nicht kopiert werden kann. „Vorbereiten“ und „Herunterladen“ starten auch über Enter nicht an der Prüfung vorbei (`mayStart`). Ein Bild, dessen Seite verschwunden ist oder dessen Werkzeug inzwischen gesperrt ist, wird nicht gesetzt. Ein anderer Sprung beendet eine laufende Rückkehr (L3).
- **T35.4 Unumkehrbare Aktionen und PRODUCT.md** (3a94054): `docs/unumkehrbare-aktionen.md` (Export, Löschen aus „Zuletzt bearbeitet“, unverschlüsselte Daten im Browser, Schwärzen, Merge nach `main`), `CLAUDE.md` im Repo mit den Befehlen, PRODUCT.md korrigiert (Englisch gibt es seit T30, „Zuletzt bearbeitet“).
- Nachgezogen: preflight-smoke wartet, bis der Export-Dialog geschlossen ist (2e9e417); die Meldung zum gescheiterten Aufbau nennt nie den rohen Fehlertext (9a8c6b7, beim Durchklicken gefunden).

### Review (frisch, `/code-review high` über e65edce..HEAD), behoben in 4c3834e
- Ein erneuter Aufbau, den Rückgängig überholt, zeigte danach seine veralteten Seiten: Nur der Aufbau des Seitenstands im Speicher zählt jetzt.
- Eine Rückkehr, die ein anderer Sprung beendet, blieb als offen gemerkt und startete später von selbst wieder; jetzt gilt sie als erledigt.
- Die Ablehnung einer Textstelle stand auch unter einer anderen Textstelle und blieb beim Seitenwechsel stehen; beim Beenden zählt nur die Textstelle, die noch im Feld steht.
- Ein Dokumentwechsel während des kurzen Seitenaufbaus verlor die letzte Seitenänderung; er wartet jetzt auf die Seiten und speichert dann.
- Prüfung: volles `npm run qa` mit echten PDFs auf 9a8c6b7: 76 PASS, 0 FAIL, 0 NOT_RUN (674 s auf 3 Workern). qa:ci auf 2e9e417: 73 PASS, 0 FAIL, 3 NOT_RUN. Nach den Review-Fixes: 2282 Tests in 162 Dateien grün, Lint und Typecheck sauber, betroffene Smokes einzeln grün; qa:ci auf 4c3834e: 73 PASS, 0 FAIL, 3 NOT_RUN (551 s).
- Bewusst so: Bei gescheitertem Aufbau bleibt die Seitenfläche leer (wie schon während des Aufbaus), damit keine veralteten Seiten bearbeitbar wirken.

### Nachgezogen: die offenen Punkte aus dem T35-Bericht
- **Smoke-Schritte für die Sperren aus T35.3** (c5a4635): `redaction-smoke`: Solange ein angeschnittenes Wort auf eine Entscheidung wartet, startet weder Enter im Dateinamen noch ein direktes Absenden des Formulars (`requestSubmit`) den Export. Enter allein schickt der Browser bei gesperrtem Absende-Knopf ohnehin nicht ab; die Sperre in `prepare` fängt jedes andere Absenden. `foil-smoke`: Ein Bild, das bei abgehobener Folie ankommt, wird nicht gesetzt, die Sperre wird gesagt (inzwischen ersetzt, siehe unten). Beide Schritte sind mit vorübergehend entfernter Sperre rot, mit Sperre grün. Das Bild auf einer verschwundenen Seite deckt weiter der Kern-Test zu `place` ab.
- **Speicherzeile bei gescheitertem Seitenaufbau** (9c78d29): Der Speicher-Halter merkt sich `heldForPages`, sobald er wegen gescheiterter Seiten nicht speichert, auch beim manuellen Speichern. Die Fußzeile sagt dann „Nicht gespeichert – die Seiten müssen erst neu aufgebaut werden.“ (EN: „Not saved – the pages have to be rebuilt first.“) mit „Erneut versuchen“, das die Seiten neu aufbaut; danach wird gespeichert und die Zeile verschwindet. Ein nur laufender Aufbau wird nicht gemeldet. Vitest am Speicher-Halter und an `saveStatus`, Schritt in `page-rebuild-smoke`.
- Prüfung: 2285 Tests in 162 Dateien grün, Lint und Build sauber. Volles `npm run qa` mit echten PDFs auf 9c78d29 (enthält alle Smokes aus qa:ci): 76 PASS, 0 FAIL, 0 NOT_RUN (473 s auf 3 Workern).
- **Bild bei abgehobener Folie legt die Folie wieder auf** (eaa7ec8, Vorgabe des Nutzers): Statt mit einer Meldung zu scheitern, legt ein Bild, das bei abgehobener Folie ankommt (Bildauswahl oder Hineinziehen), die Folie über den Lift wieder auf („Folie wieder auflegen“) und wird gesetzt, ausgewählt und fokussiert wie sonst. Andere Sperren (Seitenaufbau läuft oder ist gescheitert) bleiben. Die Entscheidung trifft `imageArrival` in `editorMode.ts` (Vitest). `foil-smoke` prüft jetzt: Folie liegt wieder auf, Bild steht ausgewählt mit Fokus, keine Meldung, und Rückgängig nimmt das Bild weg und lässt die Folie aufgelegt. Ohne das Auflegen ist der Schritt rot (gegengeprüft). Einfügen aus der Zwischenablage gibt es für Bilder im Code nicht; es gibt nur die Bildauswahl und das Hineinziehen.
- Prüfung nach eaa7ec8: 2289 Tests in 162 Dateien grün, Lint und Build sauber; qa:ci 73 PASS, 0 FAIL, 3 NOT_RUN (echte PDFs, 522 s auf 3 Workern).

## T36 Einfügen per Strg+V, Kopieren und Ausschneiden (Spec `docs/t36-uebergabe/t36-einfuegen.md` im Worktree der Critique-Session)

- **Was geht** (c38a2c4, Nachträge in e93fe48): Strg+V fügt in dieser Reihenfolge ein: kopierte Objekte aus der App, sonst Dateien (Bilder auf die Seite, gleicher Weg wie Bildauswahl und Hineinziehen; PDF-Dateien als Seiten), sonst Text als neue Textbox (Zeilenumbrüche bleiben, Stil einer neuen Textbox, Zeilen auf die Seitenbreite umbrochen). Sonst nichts und eine kurze Ansage. Eingefügtes ist ausgewählt und hat den Fokus; ein Schritt „Einfügen“. Strg+C kopiert gewählte Folienobjekte, Strg+X ist ein Schritt „Ausschneiden“. Vorgemerkte Schwärzungsbereiche bleiben außen vor, wie beim Duplizieren.
- **Einfügestelle** (Nachtrag des Nutzers): unter dem Mauszeiger, wenn er über einer Seite steht; sonst die gewählte Stelle (letzter Klick auf freies Papier, Seite und Dokument noch dieselben); sonst die Mitte des sichtbaren Teils der sichtbaren Seite. Das Eingefügte sitzt mit seiner Mitte dort (mehrere Objekte: Mitte der Gruppe, Lage untereinander bleibt), auf die Seite geschoben; eine zu große Gruppe wird verkleinert wie beim Verschieben auf eine andere Seite. Wiederholtes Einfügen an genau dieselbe Stelle rückt jeweils 12 pt nach rechts unten. Kernfunktionen `pasteSpot`, `PasteSteps`, `pastedObjects` in `src/core/clipboard.ts`. Einen vorhandenen Begriff für „gewählte Stelle“ gab es nicht (`Picking` ist die Mehrfachauswahl, `KeyHold` die wartenden Buchstaben nach einem Klick); neu in CONTEXT.md als *Einfügestelle* mit *gewählter Stelle*.
- **PDF einfügen** (Nachtrag des Nutzers): Eine PDF-Datei in der Zwischenablage bringt ihre Seiten über `PagesSession.insert({ kind: 'file' })`, kein zweiter Importweg, ein Rückgängig-Schritt, gleiche Meldungen. Ziel: hinter die Seite der Einfügestelle; bei offener Seitenverwaltung hinter die dort gewählte Seite (`pdfGap`). Danach wird die erste neue Seite gezeigt und „… Seite(n) eingefügt.“ angesagt. Sperren wie bei „Seiten einfügen“ (Seitenaufbau, vorgemerkte Schwärzung); eine abgehobene Folie wird wieder aufgelegt. **Weg:** `insert` braucht eine angehängte Ansicht (`PagesScreen`). Die `PagesSession` gehört jetzt der App statt der Seitenverwaltung: Ist die Verwaltung offen, hängt sie sich an wie bisher; ist sie zu, hängt die App eine eigene Ansicht an, die Meldungen in die Ansage- und Fehlerzeile schreibt und die laufende Änderung wie die Verwaltung meldet. Die Worte zu den Ergebnissen (`saidOf`) und die Worker (`pagesPorts`) liegen dafür in `src/ui/pagesFlow.ts`. Mehrere Dateien gehen der Reihe nach (dieselbe Warteschlange wie Bilder); jede scheiternde nennt ihren Namen, die anderen kommen trotzdem.
- **Aktualität:** Beim Kopieren legt das `copy`-Ereignis eine Kennung in die Zwischenablage (eigener Typ `application/x-pdf-editor-objects`, dazu dieselbe Kennung als Attribut im HTML, falls ein Browser eigene Typen verwirft) und die Wörter von Textfeldern und Notizen als Klartext für andere Programme. Eingefügt werden App-Objekte nur, wenn genau diese Kennung drin ist; was danach anderswo kopiert wurde, gewinnt. Die Objekte liegen nur im Speicher des Tabs (`ObjectClipboard`), auch über einen Dokumentwechsel.
- **Wo die App nicht eingreift:** Eingabe- und Formularfelder, Kommentarfelder, Suche, Dialoge und Menüs, Text ändern, Tabellenansicht; markierter Text auf der Seite bleibt Text kopieren, solange kein Objekt den Fokus hat. Wem ein Zwischenablage-Ereignis gehört, entscheidet wie bei Tasten das Element mit dem Fokus. Im Textfeld eines gewählten Textfelds kopiert Strg+C ohne Markierung weiter das ganze Feld (wie bisher).
- **Sperren:** `imageArrival` ist jetzt `objectArrival` (`src/core/editorMode.ts`) und gilt für alles Ankommende: abgehobene Folie wird wieder aufgelegt, laufender oder gescheiterter Seitenaufbau, offene Seitenverwaltung und ein Dokument ohne Seiten sagen ihren Grund; ohne Seite zum Setzen (kein Dokument, beschäftigt, Text ändern, Tabellenansicht) bleibt Strg+V beim Browser. Strg+X löscht nur, wo Entf löschen darf, sonst Grund oder nichts.
- **Zustand beim Bild** (Präventionsmodus): `ImageWay` in `src/core/images/arrivals.ts` legt fest, was zwischen Tastendruck und Setzen geschehen kann. Bilder und PDFs kommen der Reihe nach (`InOrder`), zwei schnelle werden beide gesetzt, das letzte bleibt gewählt; ein kaputtes hält das nächste nicht auf. Nach dem Lesen wird mit dem Stand dieses Moments entschieden (`imageLanding`): anderes Dokument, keine Seite zu sehen oder Seite weg → still verworfen, inzwischen gesperrt → Grund, Folie inzwischen abgehoben → wieder aufgelegt.
- **Review** (frische Instanz über c38a2c4), behoben in e93fe48: Strg+X löschte auch bei offener Seitenverwaltung oder während Export/Schwärzen; Strg+V in Tabellenansicht und ein Bild nach dem Öffnen von Text ändern landeten auf unsichtbaren Seiten; Besitzer des Ereignisses kam vom Ziel statt vom Fokus; die Folie wurde aufgelegt, bevor feststand, dass nichts eingefügt wird; Textmarker in einer gemischten Gruppe fielen ohne Ansage weg; riesige Texte konnten an `Math.max(...)` scheitern; Sperrgrund kam nach „nicht einfügbar“; der Smoke prüfte zu wenig (jetzt auch Ausschneiden füllt die Zwischenablage, markierter Seitentext, PDF, Seitenverwaltung).
- **Abweichungen von der Spec, bitte ansehen:**
  - Bild und Text zugleich: Kommt mit dem Bild auch Klartext (Word, Excel und andere Office-Programme legen beim Kopieren von Text ein Bild davon dazu), gewinnt der Text, außer das HTML enthält selbst ein `<img>` (Bild aus dem Browser kopiert) oder eine PDF-Datei ist dabei. Nach der Spec-Reihenfolge würde ein kopierter Absatz aus Word als Bild eingefügt.
  - Textmarker gehören zu dem Text unter ihnen und werden nicht eingefügt, auch nicht auf derselben Seite (an die Einfügestelle verschoben würden sie nichts mehr markieren); die Ansage sagt es. Seitenbeschriftungen werden zu normalem Text, wie beim Duplizieren.
  - Die offene Seitenverwaltung sperrt jetzt auch Bildauswahl und Hineinziehen mit Grund (vorher wurde das Bild still auf eine unsichtbare Seite gesetzt), weil es dieselbe Entscheidung ist.
  - Eine einzelne Datei anderen Typs gibt die kurze Ansage; unter mehreren Dateien nennt sie ihren Namen in der Fehlerzeile.
- Das alte Strg+C/V nur für Textfelder (per Tastendruck, je Dokument) ist ersetzt; `pastedTextbox` ist entfallen. Tastenkürzel-Liste: Strg+C, Strg+X und Strg+V mit neuen Namen.
- **Tests:** `tests/core/clipboard.test.ts` (24 Fälle: Inhaltstyp und Dateiarten, Kennung alt und neu, Einfügestelle Zeiger, gewählte Stelle und Mitte, Versatz bei Wiederholung, PDF-Einfügestelle, Mitte der Gruppe und Klemmen, Textmarker und Seitenbeschriftungen, Umbruch, Bild-Reihenfolge und Entscheidung nach dem Lesen, Ausschneiden und Einfügen als je ein Rückgängig-Schritt), `objectArrival` in `editorMode.test.ts`. Smoke `clipboard-smoke` (in qa:ci) mit `ClipboardEvent` und eigener `DataTransfer`: Mitte, Zeiger und gewählte Stelle (mit Versatz), Objekte auf eine andere Seite, das Neuere gewinnt, Strg+X füllt die Zwischenablage und Rückgängig, unbrauchbarer Inhalt, PDF mit Rückgängig und Sprung zur neuen Seite, PDF bei offener Seitenverwaltung, echte Tasten, markierter Seitentext, abgehobene Folie, Kommentarfeld. Gegenprobe: ohne den Handler rot. `textbox-tools-comments-smoke` prüft Strg+C und Strg+V mit echten Tasten nach der neuen Einfügestelle. Smokes berühren die Zwischenablage des Systems nicht (der Headless-Browser hat eine eigene).
- **Durchgeklickt** im Browser (Entwurf mit 3 Seiten, auf c38a2c4): Text, Kopie auf Seite 2, Bild, Ausschneiden und Rückgängig, abgehobene Folie, Suchfeld und Menü behalten das normale Einfügen. Die Taste Strg+V lässt sich im Browser-Bereich des Werkzeugs nicht auslösen; echte Tasten deckt der Smoke ab.
- **Nebenbei behoben** (d882fbc, vorher schon da): Ein Doppelklick auf eine noch nicht gewählte Textbox konnte unter Last den Fokus an den Griff verlieren, weil der vom ersten Klick vorgemerkte Griff-Fokus erst nach dem Doppelklick gesetzt wurde. `preflight-smoke` scheiterte daran im vollen qa; der Doppelklick löscht die Vormerkung jetzt.
- **Prüfung auf d882fbc:** Vitest 2313/2313, Lint 0, Build ok, `npm run qa` mit echten PDFs 77 PASS, 0 FAIL.
- **Prüfung nach dem Nachzug (29f72a2):** Vitest 2318/2318, Lint 0, Build ok, `npm run qa` mit echten PDFs 78 PASS, 0 FAIL (mit `clipboard-webkit-smoke`).
- **CI** (6a2f899): `npx playwright install --with-deps chromium webkit` scheiterte auf `ubuntu-latest` (inzwischen Ubuntu 26.04): Die Paketliste von Playwright 1.64 für WebKit gibt es dort nicht. `mvp-qa` läuft darum fest auf `ubuntu-24.04`, der WebKit-Lauf bleibt in der CI. Der Deploy-Workflow installiert nur Chromium und ist davon nicht betroffen; er bleibt auf `ubuntu-latest`.
- **Review-Fund zum Nachzug, behoben in 07f00df:** Ein Bild, das während einer Schwärzung wartete, wurde danach still verworfen. `onImportImage` erkannte das Dokument am PDF.js-Handle (`session.pdf === handle`), und `applyWithView` tauscht beim Schwärzen die Ansicht desselben Dokuments; ebenso `refreshPages` nach einem eingefügten PDF. Jetzt zählt nur die Epoche (`watch.sameDocument()`), wie schon beim PDF-Weg; eine verschwundene Seite fängt `pageThere` ab. Dazu kam ein zweiter Teil desselben Fehlers: Bei Strg+V mit [PDF, PNG] traf das Bild danach auf „Seiten werden aufgebaut“. Ankommendes wartet darum jetzt auch auf einen laufenden Seitenaufbau (`working` = `!session.free`); scheitert er, wird der Grund gesagt. Weitere Stellen mit `session.pdf ===` als Dokumentprüfung gibt es nicht; die übrigen Vergleiche mit dem Handle (Vorschau, Gesten, Render-Fehler und Text-Zwischenspeicher in `PageView`) gehören zur Ansicht und sind so richtig, der Viewport erkennt ein neues Dokument an der `draftId`. Smoke-Schritt 14 (Bild wartet während „Schwärzen anwenden“; der PDF.js-Worker wird dafür per Init-Skript angehalten) und 15 ([PDF, PNG] in einem Strg+V, beide kommen an), Vitest für Seitenaufbau und Epoche. Gegenproben: ohne Epochen-Fix scheitert 14, ohne Warten auf den Seitenaufbau 15.
- **Prüfung auf 07f00df:** Vitest 2319/2319, Lint 0, Build ok, `npm run qa` mit echten PDFs 78 PASS, 0 FAIL.
- **Safari / WebKit** (Nachzug, b455cfd): Playwright 1.64 erwartet WebKit 2370; installiert sind 2359 und 2388, beide WebKit 27.2 wie 2370 und von Playwright 1.64 steuerbar (`webkitPath()` in `browser-helper.mjs` nimmt `WEBKIT_PATH`, sonst Playwrights eigenen Build, sonst den neuesten installierten). Ergebnis mit echten Tasten in WebKit unter Windows: Strg+C, Strg+X und Strg+V lösen `copy`, `cut` und `paste` auch auf nicht bearbeitbaren Elementen aus, Strg+V vorher `beforepaste`. Safari auf dem Mac bietet Kopieren, Ausschneiden und Einfügen außerhalb von Textfeldern dagegen nur an, wenn die Seite es in `beforecopy`/`beforecut`/`beforepaste` per `preventDefault` annimmt. Das tut die App jetzt, genau dort, wo sie das folgende Ereignis selbst übernimmt (gleiche Prüfungen wie beim Ereignis). Gewählt statt eines Tastendruck-Fallbacks mit `navigator.clipboard.read()` (fragt in Safari mit einer Einfügen-Schaltfläche nach, braucht Berechtigung) und statt eines unsichtbaren Fangziels (nimmt Objekten den Fokus, stört Screenreader). Chromium schickt diese Ereignisse nur fürs Kontextmenü; dort ändert sich nichts. `clipboard-smoke` läuft zusätzlich in WebKit (`SMOKE_BROWSER=webkit`, Schritt `clipboard-webkit-smoke`, etwa 6 s, in qa und qa:ci; der CI-Workflow installiert dafür WebKit). Der Hin- und Rückweg mit echten Tasten bleibt dort weg: Der Windows-Build von WebKit verliert alles, was in die Zwischenablage geschrieben wird (auch auf einer leeren Seite ohne App), und schreibt in die Zwischenablage des Systems. Stattdessen prüft der WebKit-Lauf, dass echtes Strg+V `beforepaste` (von der App angenommen) und `paste` auslöst. **Ungeprüft:** echtes Safari auf Mac und iPhone, Cmd-Tasten, das Menü „Bearbeiten“, Einfügen per Tippen-und-Halten auf dem iPhone und ob Safari die eigene Kennung und das HTML beim Einfügen behält.
- **Bild oder PDF während Export oder Schwärzen** (Nachzug, 29f72a2): wird nicht mehr still verworfen. `ImageWay` hat den Zustand `held`; `imageLanding` und neu `pdfLanding` antworten `held`, solange ein Export oder eine Schwärzung läuft. `whenLanded` wartet dann auf `DocumentSession.whenFree()` (kein Export, keine Schwärzung und kein Seitenaufbau danach, denn Schwärzen baut die Seiten neu auf) und entscheidet mit dem Stand dieses Moments neu: gleiches Dokument und Seite da → setzen, Dokument gewechselt → still verwerfen, andere Sperre (z. B. Seitenaufbau gescheitert) → Grund. Das Warten liegt im `InOrder`-Auftrag, alles dahinter wartet in seiner Reihenfolge mit. Eingefügte PDFs prüfen dabei jetzt auch, ob ihr Dokument noch dasselbe ist. Vitest für Halten, Ende gut, Ende mit Sperre, Dokumentwechsel, Reihenfolge, PDF und `whenFree`; Smoke-Schritt 13 hält das Lesen eines Bildes und den Export-Worker per Init-Skript an (ohne `sleep`), lässt das Bild während des Exports fertig werden und erwartet es erst nach dem Export auf der Seite. Gegenprobe: ohne das Warten rot.
