# T29 – Architektur: sechs Module vertiefen

Grundlage: Architektur-Review vom 2026-12-08 über den Stand nach PR #27 (Hot Spots der letzten 80 Commits: `src/ui/App.tsx` mit 1760 Zeilen, `PageView`, `SourceTextPanel`, Schwärzen). Auftrag des Nutzers zu den Kandidaten: „Alle“. Zu allen Rahmen- und Gestaltungsfragen: die Empfehlungen übernehmen, alles in einem PR.

Fachbegriffe stehen in `CONTEXT.md`. Entscheidungen, die nicht neu verhandelt werden: ADR-001, ADR-002, ADR-004, ADR-005, ADR-006 unter `docs/adr/`.

Wortschatz für Architektur in diesem Dokument: **module** (Modul), **interface** (was Aufrufer sehen), **deep** (kleines interface, viel Verhalten dahinter), **shallow** (interface fast so groß wie das, was dahinter steckt), **seam** (Stelle, an der man etwas austauschen kann), **adapter** (die Umsetzung an einer seam), **locality** (eine Änderung an einem Ort), **leverage** (viele Aufrufer profitieren von einem Modul).

## Ziel

Die Verdrahtung, die heute in `App.tsx` und großen Komponenten steckt und nur die Browser-Smokes prüfen, wandert in deep modules unter `src/core/`. Diese lassen sich mit Vitest über Ersatz-Zugänge testen. Die Oberfläche übersetzt danach nur noch DOM-Ereignisse in Eingaben und rendert Zustand.

Für Nutzer ändert sich fast nichts. Wo heute zwei Stellen dasselbe verschieden beantworten, wird vereinheitlicht. Jede solche Verhaltensänderung steht einzeln in der PR-Beschreibung (Abschnitt „Verhaltensänderungen“).

## Rahmen (entschieden 2026-12-08)

1. **Ein PR** von `main` aus, Branch `claude/t29-architektur`. Ein Commit-Block pro Ticket, sodass jedes Ticket einzeln reviewbar ist. Nach jedem Ticket sind `npm test`, `npm run lint`, `npm run build` und `npm run qa:ci` grün.
2. **Reihenfolge:** T29.1 (Seitentext) → T29.2 (Vorgemerkte Schwärzungen) → T29.3 (Fokus und Tastenbesitz) → T29.4 (Editor-Modus) → T29.5 (Text-ändern-Sitzung) → T29.6 (Ansicht und Leseposition) → T29.7 (Abschluss).
3. **Kein neuer Test-Stack.** Kein jsdom, keine Testing Library. Neue Module laufen ohne React und werden über Ersatz-Zugänge (gespielter Seitentext, gespielter Prüf-Worker, gespielte Maße) mit Vitest getestet. Die Browser-Smokes bleiben und müssen grün bleiben.
4. **Vereinheitlichen statt bitgenau erhalten.** Wo heute Kopien voneinander abweichen, gilt eine Regel. Jede Abweichung, die sich dadurch für Nutzer ändert, steht im PR.
5. **Ausdrücklicher Zustand.** Die Module aus T29.2, T29.4 und T29.5 bekommen je einen Zustandstyp (Union mit `kind`) statt verstreuter Flags, nach dem Skill `implicit-state-machines` (Präventionsmodus). Vorbilder im Repo: `core/exportFlow.ts`, `core/documentSession.ts`, `core/foilLift.ts`.
6. **Nicht anfassen:** die Schwärzen-Engine unter `src/core/redaction/*` mit `prepareRedaction` (ADR-005). Ihre Geometrie-Typen (`geometry.ts`, `removeGeometry.ts`) bleiben absichtlich doppelt.
7. Umgesetzt wird in einer frischen Session. Diese Spec ist ihr Auftrag.

## Tickets

### T29.0 Doku: Glossar und ADRs
- Schon erledigt mit diesem Dokument: `CONTEXT.md`, ADR-001, ADR-002, ADR-004 (nachgetragen), ADR-006 (neu). Neue Begriffe, die während der Umsetzung entstehen, kommen sofort ins Glossar, ohne Implementierungsdetails.

### T29.1 Seitentext über ein Modul lesen
**Heute:** `pdf.getSearchText` wird an acht Stellen direkt aufgerufen, nur `src/ui/usePageText.ts` cacht. `PageText` ist zweimal definiert (`src/ui/usePageText.ts`, `src/core/textCover.ts`). Fragmente, Glyphen, Fülllinien und Auswahlpolygone werden an verschiedenen Stellen abgeleitet (PageView `SnapText`, `SearchWindow`, `SourceTextPanel` `stageCache`, `TablePanel`, `OcrDialog`, `PageLabelsDialog`, `core/pdf/redactionEnv.ts`).

**Danach:**
- Ein Textcache pro Dokument unter `src/core/` liefert pro Seite den Text in den Formen, die Aufrufer brauchen. Er ist die einzige Stelle, die PDF.js nach Seitentext fragt (über einen Zugang, den Tests ersetzen).
- Er wird verworfen, wenn sich das Dokument ändert (neue Revision nach Text ändern, nach Schwärzung anwenden, nach Seitenverwaltung).
- Ein `PageText`-Typ.
- Alle acht Aufrufer gehen über den Cache.

**Tests:** Cache-Treffer, Verwerfen bei neuer Revision, gleichzeitige Anfragen für dieselbe Seite laden einmal.

### T29.2 Vorgemerkte Schwärzungen (`pendingRedactions`)
**Heute:** Vormerken, Prüfen und Anwenden sind auf rund 13 shallow modules verteilt und in `App.tsx` verdrahtet (etwa 150 Zeilen um 344–414, 1290–1384 und das JSX an `<RedactionBar>`). `replaceRedactions` ersetzt die ganze Liste. Sieben Aufrufe davon stehen in App, zwei in PageView, drei in RedactionView, umfärben, entfernen und leeren sogar als Lambdas im JSX. Der Anschnitt wird dreimal gemessen, jedes Mal mit anderem Schutz gegen veraltete Werte: `useAreaText`, `measureMarks` in `onApplyRedactions` und `coverLines` in `coverCutLines`. Der Reparatur-Ablauf ist ein eigener Zustand in App (`repair`, ein `waiting`-Effekt, `repairSentence`, Fokus auf `.redaction-primary`). Beteiligte Dateien: `ui/useRedactionRun.ts`, `ui/usePageText.ts`, `core/redactions.ts`, `redactionRun.ts`, `redactionImpact.ts`, `textRedaction.ts`, `textCover.ts`, `textHighlight.ts`, `ui/RedactionBar.tsx`, `RedactionView.tsx`, `RedactionLabels.tsx`, `PageView.tsx`.

**Danach:**
- Ein Modul unter `src/core/` besitzt die vorgemerkten Schwärzungen. Es kommt ohne Framework aus und abonniert den Store.
- **Absichten als Befehle (entschieden):** markieren (aus Textauswahl oder Rechteck), entfernen, umfärben, leeren, abdecken (Anschnitt auf ganze Wörter oder Zeilen), eine Gruppe verschieben oder in der Größe ändern. Jede Absicht ist genau ein Befehl auf dem Stapel mit eigenem Namen für Rückgängig, etwa „Schwärzung umgefärbt“ (ADR-002). `replaceRedactions` verschwindet als Aufruf aus der Oberfläche.
- **Einmal messen (entschieden):** Was unter jedem Bereich liegt (gemessen, wird geprüft, nicht lesbar, Anschnitt welcher Art), wird einmal pro Stand der vorgemerkten Schwärzungen gemessen. Der Text kommt über den Cache aus T29.1. Bar, Labels, PageView und Export lesen alle denselben Schnappschuss.
- **Anwenden während des Messens (entschieden):** „Schwärzung anwenden“ wartet auf die laufende Messung für genau diesen Stand und nutzt sie. Es misst nicht neu, und der Knopf wird nicht gesperrt.
- Trockenlauf (heute `redactionRun`), Anwenden mit Zählung der Anschnitte und Rückgängig mit Reparatur gehören zum Modul. Die Reparatur ist ein Zustand des Moduls. Welches Element den Fokus bekommt, entscheidet T29.3.
- Zustandstyp mit `kind`, etwa: bereit · wird gemessen · Trockenlauf läuft · wird angewendet · Reparatur. Unmögliche Kombinationen sind nicht darstellbar.
- `commentNoteSide` (Layout) wandert aus `redactionImpact.ts` nach `src/ui/` oder in das Viewport-Modul aus T29.6. `redactions.ts` hängt nicht mehr über `redactionImpact` an `foil.ts`.
- React liest nur den Schnappschuss und schickt Absichten.

**Tests (Vitest, gespielter Seitentext):** markieren → messen → Anschnitt erkannt → abdecken → Trockenlauf → anwenden → Rückgängig → Reparatur. Dazu: Anwenden während einer laufenden Messung nutzt deren Ergebnis, eine Änderung während der Messung verwirft das alte Ergebnis, jeder Befehl hat einen Namen. Die Smokes `redaction-smoke`, `precise-redaction-smoke` und `redaction-geometry-smoke` bleiben grün.

### T29.3 Fokus und Tastenbesitz
**Heute:**
- 11 Listener für Tastendrücke auf `window` oder `document`: App ×3, SourceTextPanel ×2, je einer in PageView, TextboxView, PagesManager, SearchWindow, TooltipLayer und focusWhenShown. Jeder prüft auf eigene Weise, ob der Tastendruck ihn betrifft.
- Die Zuordnung DOM-Element → Seitenobjekt gibt es dreimal, mit Widersprüchen: `objectFocus.OWNERS` ohne Zeichnung, `usePageSelection.ID_ATTRIBUTES` mit `data-stroke-id`, eine eigene Selektorliste in `focusTarget`. App schreibt dazu Attributnamen fest (`chooseMade(marks, 'data-redaction-id')`, `[data-shape-id="…"]`).
- Ob gerade getippt wird, steht zweimal verschieden im Code: einmal `[contenteditable]:not([contenteditable="false"])`, einmal `textarea, input, select, [contenteditable]`.
- Aus dieser Lücke kam der Pin-Fehler (8e64a40). Behoben wurde er nur lokal in CommentView.

**Danach:**
- Eine Registry der Seitenobjekte: Objekt-Id ↔ Element ↔ Fokusziel, für alle Arten (Textfeld, Bild, Form, Unterschrift, Stempel, Zeichnung, Kommentar, Schwärzungsbereich, Textmarker).
- **Eine Stelle entscheidet, wem ein Tastendruck gehört:** Eingabefeld oder editierbarer Text · Dialog oder Menü · Seitenobjekt · Seite · Leiste · Text ändern. Die übrigen Listener werden zu Einträgen dieser Stelle oder fallen weg. Die Entscheidung selbst ist eine reine Funktion im Kern und arbeitet auf einer kleinen Beschreibung des fokussierten Elements, nicht auf dem DOM.
- **Regel für Einzeltasten (entschieden):** Sie wirken überall, außer in Eingabefeldern, editierbarem Text, Dialogen und Menüs.
- **Regel für Klicks (entschieden, präzisiert am 2026-12-08: „Ziehen bleibt beim Objekt“):** Ein einfacher Klick oder Tipp ohne Ziehen auf einen Kommentar-Pin oder in den Text eines Textfelds setzt den Fokus in den Text, auch beim Klick auf den Rand des Pins. Nach einem Ziehen und beim Klick auf die Ziehfläche eines Textfelds geht der Fokus auf das Objekt wie seit T28.1: beim Pin auf den Pin, beim Textfeld auf den Griff „Textfeld verschieben“. Ein Klick auf andere Seitenobjekte setzt den Fokus auf das Objekt. `object-focus-smoke` und `comment-pin-focus-smoke` bleiben unverändert.

**Tests:** Die Tabelle „fokussiertes Element → Besitzer“ als reine Unit-Tests, auch für den Pin-Rand, Textfeld nach Esc, Menü offen und Dialog offen. Die Smokes `comment-pin-focus-smoke`, `object-focus-smoke` und `focus-smoke` bleiben grün.

### T29.4 Editor-Modus
**Heute:**
- Ob Werkzeuge gerade nutzbar sind, steht viermal im Code, jedes Mal etwas anders:
  - `resolveShortcut` prüft `toolsAvailable`.
  - `runCommand` prüft zusätzlich `lifted` und `commandDisabled`.
  - `undoToolKey` prüft zusätzlich `sourceTextOpen` und `tableOpen`.
  - `lockReason('tools')` kennt weder `busy` noch `cropActive`.
- Der Modus ist über zehn `useState`s verteilt: `tool`, `picker`, `signFlow`, `readySignature`, `stamp`, `heldSelection`, `toolHint`, `keyHold`, `recentTool`, `singleKeys`.
- In App stehen 24 Aufrufe von `setTool(`, 14 von `setPicker(` und 29 von `selectSingle(`, meist als Dreiergruppe von Hand.
- Wer Text ändern über ein Werkzeug verlässt, läuft über einen imperativen Ref (`afterSource.current.command`).
- Betroffener Code: in `App.tsx` der keydown-Handler bei 614–746, `runCommand` 759–806, `placeByKey` 855–897, der Shortcut-Effekt 910–958, Key-Hold 960–981 und `undoToolKey` 995–1003. Dazu `ui/shortcuts.ts`, `locks.ts`, `toolKeyHint.ts`, `tools.ts` und `recentTool.ts`.

**Danach:**
- Ein Modul unter `src/core/` hält den Editor-Modus als einen Zustand: aktives Werkzeug, offene Auswahl oder Signier-Ablauf, bereitgelegter Stempel oder bereitgelegte Unterschrift, Ansicht (aus `EditorViews`, `FoilLift`, Seitenverwaltung, Zuschnitt).
- Jeder Befehl hat einen Übergang, egal ob er von einem Leisten-Klick, aus „Mehr“, von einer Einzeltaste oder von Enter-zum-Setzen kommt.
- **Eine Antwort mit Grund** auf die Frage, ob Werkzeuge oder ein bestimmter Befehl gerade nutzbar sind. Sie ersetzt die vier Prüfungen und nimmt `lockReason` auf. Weicht die vereinheitlichte Antwort von einer der vier alten ab, ist das eine Verhaltensänderung für den PR.
- Die Regeln für Key-Hold, Werkzeug-Hinweis und zuletzt benutztes Werkzeug gehören zum Modul.
- Text ändern wird über einen Übergang verlassen, nicht über einen Ref. Die Rückfrage bei offenen Entwürfen stellt die Sitzung aus T29.5. Bis T29.5 steht, bleibt die heutige Rückfrage als Adapter.
- App übersetzt nur noch Ereignisse in Eingaben. Ziel sind etwa 300 Zeilen weniger in `App.tsx`. Das ist ein Richtwert, kein Abnahmekriterium.

**Tests:** „Nach Befehl X ist das Werkzeug Y und Z geschlossen“ für alle Befehle. Die Verfügbarkeit in jeder Ansicht (Folie abheben, Zuschnitt, Seitenverwaltung, beschäftigt, Text ändern, Tabelle). `tests/ui/shortcuts.test.ts` geht im Modul auf oder bleibt als Test der Tastenbelegung.

### T29.5 Text-ändern-Sitzung
**Heute:**
- Der Zustand der Sitzung liegt in `src/ui/SourceTextPanel.tsx` (1106 Zeilen, Zeilen 260–560): `draft`, `history`, `counts`, `checks`/`checksRef`, `requests` (AbortController), `glyphs`, `way`, `passed`, `fits`, `pageId`, `analysis`.
- Der Ablauf liegt auch dort: `runCheck` (469–507), `rekey`, `restore` und eine Warteschlange als Effekt mit eslint-disable (510–521).
- Die seam zu App ist imperativ und verliert Information:
  - ein Ref `SourceControls`;
  - Callbacks `onHistory`;
  - Entwürfe für die Folie als `JSON.stringify` → `JSON.parse` von FoilItems (912–917);
  - `afterSource` für den Weg zurück nach `finish()`.
- Die reinen Helfer liegen schon in `src/core/sourceText/`: `draftHistory`, `paragraphFlow`, `glyphSearch`, `paragraphLocks`, `revision`.

**Danach:**
- Ein Sitzungsobjekt unter `src/core/sourceText/` nach dem Vorbild von `DocumentSession` und `FoilLift`, mit `subscribe`.
- Es besitzt: offene Entwürfe mit ihrem Verlauf, die Prüf-Warteschlange (eine Prüfung zur Zeit, abbrechbar), Sperren und Ablehnungen, die aktuelle Seite und `finish()`, das vor dem Verwerfen offener Entwürfe fragt.
- Den Prüf-Worker spricht es über einen Zugang an, den Tests ersetzen.
- **Entwürfe bleiben außerhalb des Befehlsstapels (entschieden, ADR-006).** Erst das Übernehmen ist ein Befehl. Was „Rückgängig“ gerade meint, beantwortet die Sitzung allein. `historyStep` in App fällt weg.
- Die Folie liest die Entwürfe direkt als FoilItems, ohne JSON-Umweg.
- App spricht mit dem Sitzungsobjekt statt mit Refs. Das Panel rendert und legt aus.
- Zustandstyp mit `kind` für die Prüfung pro Absatz, etwa: unverändert · Entwurf · wird geprüft · passt · passt nicht · gesperrt.

**Tests (gespielter Worker):** tippen → Prüfung startet → neuer Tastendruck bricht die alte Prüfung ab → Ergebnis passt → übernehmen ist ein Befehl → Rückgängig nimmt erst Entwurfsschritte, dann den Befehl zurück → `rekey` nach dem Übernehmen → Verlassen mit offenem Entwurf fragt. Die sieben `source-text-*-smoke` bleiben grün.

### T29.6 Ansicht und Leseposition
**Heute:**
- Den Seitensprung haben wir rund zehnmal behoben: T25.2, T26.9, T26.13b, T26.14, T27.3 und T28.2 sowie ed1e7a5, 5f1d9d5 und 252d53a. Jedes Mal waren App, SourceTextPanel, `steadyScroll` und `useSteadyContent` zugleich betroffen.
- Mehrere Schleifen mit `requestAnimationFrame` warten, bis eine Seite eine Größe hat (`tries < 20/30`).
- Die Umrechnung von Seitenpunkt zu Bildschirm („y umdrehen, mal Zoom“) steht rund 15-mal von Hand im Code: CommentView ×5, PageView ×4, TextboxView ×3, RedactionView ×2, App ×2.
- Es gibt mindestens elf Rechteck-Typen mit vier Schreibweisen (`x/y/width/height`, `left/top/right/bottom`, `left/right/bottom/top`, `x0/y0/x1/y1`). Dazu kommen zwei Koordinatensysteme, die der Typ nicht verrät.
- Betroffener Code: `App.tsx` 1034–1188 (`widthZoom`, `readingPlace`, `zoomKeepingPlace`, `panelFit`/`fitForPanel`, `fittedPdf`, `refit`/`sourceRefit`, Rücksprung-Effekt, `onSearchJump`, `scroll(tries)` in `jumpToItem`). Dazu `ui/useSteadyContent.ts`, `core/steadyScroll.ts`, `zoomFit.ts`, `viewerState.ts`, `pageViewport.ts`, `paragraphZoom.ts`, `ui/usePageShift.ts` und `core/editorViews.ts`.

**Danach:**
- Ein Viewport-Modul unter `src/core/` besitzt die Zoom-Anpassung, das Sichern und Wiederherstellen der Leseposition, den Sprung zu einem Seitenpunkt, die Rückkehr aus anderen Ansichten und die Umrechnung zwischen Seite und Bildschirm.
- Es arbeitet gegen einen kleinen Zugang „Scroller und Seite messen“. Das Warten, bis eine Seite eine Größe hat, steckt einmal im Modul statt in Schleifen der Aufrufer.
- **Drei Rechteck-Typen (entschieden, präzisiert am 2026-12-08: „Dritter Typ“):** ein Rechteck in Seitenpunkten (y nach oben, wie im PDF), ein Rechteck in Textpunkten (Seitenpunkte mit y nach unten, so wie PDF.js den Seitentext liefert) und ein Rechteck auf dem Bildschirm (CSS-Pixel, y nach unten). Die Typen sind so gebaut, dass TypeScript eine Verwechslung meldet, zum Beispiel über ein Markenfeld. Umrechnen zwischen allen drei darf nur das Viewport-Modul, die Views fragen es. Die Rechnungen in `textRedaction`, `textHighlight` und `textCover` bleiben in Textpunkten, wie sie sind.
- Die bisherigen Typen gehen in diesen dreien auf: `Box`/`Rect` in `foil.ts`, `pageLabels.ts`, `pageViewport.ts`, `pageMargin.ts`, `barPosition.ts`, `textRedaction.ts`, `sourceText/space.ts`, `sourceText/mixedBlocks.ts` und `ui/tooltip.ts`.
- **Ausnahme:** `redaction/geometry.ts` und `redaction/removeGeometry.ts` bleiben, wie sie sind (ADR-005).
- `commentNoteSide` aus T29.2 kann hier landen.

**Tests (gespielte Maße):** Zoomen hält die Leseposition. Panel öffnen und schließen hält die Leseposition. Text ändern öffnen und beenden landet auf derselben Seite. Ein Sprung zu einem Punkt auf einer noch nicht gemessenen Seite gelingt. Umrechnung hin und zurück ergibt dasselbe. Die Smokes `source-text-steady`, `bars-layout`, `margin-notes` und `large-document` bleiben grün.

### T29.7 Abschluss
- Voller Lauf: `npm test`, `npm run lint`, `npm run build`, `npm run qa:ci` und `npm run test:pages`.
- Eine kurze Sichtprüfung im Browser (Desktop und Handy): ausfüllen, Kommentar, schwärzen mit Anschnitt und Abdecken, Text ändern, zoomen. Nichts darf anders aussehen.
- Den Skill `implicit-state-machines` einmal über die neuen Module laufen lassen. Die Funde kommen als Liste in die PR-Beschreibung, nicht gleich umbauen.
- `CONTEXT.md` auf neue Begriffe prüfen.
- Die PR-Beschreibung enthält: was wohin gewandert ist (pro Ticket), den Abschnitt „Verhaltensänderungen“ mit jeder Abweichung und warum, und die Zeilenzahl von `App.tsx` vorher und nachher.
- Hier gilt nur: nicht mergen und kein Auto-Merge.

## Grenzen

- Nichts an der Schwärzen-Engine, am Export (ADR-001) oder an Formaten ändern.
- Keine neuen Abhängigkeiten.
- Kein Umbau der Gestaltung. Klassen, Texte und Tokens bleiben, außer wo eine Verhaltensänderung es verlangt.
- Fällt bei einem Ticket auf, dass eine Entscheidung dieser Spec nicht trägt, halt an und frag, statt sie stillschweigend zu ändern.
