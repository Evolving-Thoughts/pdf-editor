# T32: Seitenobjekte vertiefen

Grundlage ist das Architektur-Review vom 2026-12-09 über den Stand von PR #28 (Commit a37a085). Der Nutzer hat zu allen sechs Kandidaten entschieden: alles angehen. Die Empfehlungen zu den Rahmenfragen gelten, mit den Antworten unten.

Fachbegriffe stehen in `CONTEXT.md`, neu sind *Textmarker*, *Gruppe*, *Auf Seite verschieben*, *An Text gebunden* und *Von Hand gesetzt*. Nicht neu verhandelt werden ADR-001, ADR-002, ADR-004, ADR-005 und ADR-006. T29 (`docs/t29-architektur.md`) ist umgesetzt, seine sechs Module werden weitergenutzt und nicht neu geschnitten.

Architektur-Wortschatz wie in T29: **module**, **interface**, **deep**, **shallow**, **seam**, **adapter**, **locality**, **leverage**.

## Warum

T29 hat Tasten, Modus, Schwärzungen, Text ändern und Viewport vertieft. Die Reibung sitzt jetzt bei den Seitenobjekten:

- **Wer einen Druck bekommt**, entscheiden mindestens sechs Stellen, jede auf ihre Art. Die Fehler 8e64a40 (Pin) und a37a085 (Leiste startet Ziehen) haben dieselbe Ursache.
- **Es gibt zwei Zieh-Mechaniken** mit leicht verschiedenen Regeln: `useOverlayGesture` für ein Objekt und eine eigene in `usePageSelection` für Gruppen und Zeichnungen.
- **„Was ein Objekt kann“** wird je Objektart und Ebene an fünf Stellen neu verzweigt.
- Die **Objekt-Ansichten** kopieren Griffe und Leiste.
- **App setzt den Fokus** über CSS-Selektoren.
- Im **Text-ändern-Panel** stecken noch zwei asynchrone Abläufe.

## Rahmen (entschieden 2026-12-09)

1. **Ort:** derselbe Branch wie PR #28, `claude/t29-t30-architektur-und-sprachen-cd495e`.
   - Die Umsetzung läuft in einer eigenen Session und Worktree, abgezweigt von diesem Branch.
   - Nach jedem grünen Ticket: `git push origin HEAD:claude/t29-t30-architektur-und-sprachen-cd495e`.
   - Nicht mergen, kein Auto-Merge.
2. **Ein Commit-Block pro Ticket.** Nach jedem Ticket sind `npm test`, `npm run lint`, `npm run build` und `npm run qa:ci` grün.
   - Browser für die Smokes, falls Playwrights Chromium nicht startet: `CHROMIUM_PATH="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"`.
3. **Reihenfolge:** T32.0 → T32.1 → T32.2 → T32.3 → T32.4 → T32.5 → T32.6 → T32.7. T32.2 baut auf der gemeinsamen Zieh-Mechanik aus T32.1 auf, T32.3 und T32.4 auf den Aktionen aus T32.2.
4. **Kein neuer Test-Stack.** Kein jsdom, keine Testing Library, auch kein fast-check.
   - Entscheidungen werden reine Tabellen oder Funktionen im Kern und mit Vitest getestet, wie `keyOwner`/`clickFocus` aus T29.3.
   - Invarianten (Hin und zurück ergibt dasselbe, zweimal wie einmal) werden als Schleifen über erzeugte Fälle getestet.
   - Die Browser-Smokes bleiben grün. Neue Smoke-Schritte kommen nur für sichtbare Änderungen dazu.
5. **Sichtbare Angleichungen sind erlaubt**, aber jede ist unten als **Verhaltensänderung** benannt und hat einen eigenen Test. Sonst bleibt das Verhalten gleich. Die PR-Beschreibung bekommt dafür einen eigenen Abschnitt.
6. **Ausdrücklicher Zustand** für die gemeinsame Zieh-Mechanik (T32.1) und die Abläufe in der Text-ändern-Sitzung (T32.6): ein Zustandstyp mit `kind` statt verstreuter Flags und Refs, nach dem Skill `implicit-state-machines` (Präventionsmodus).
7. **Nicht anfassen:**
   - die Schwärzen-Engine unter `src/core/redaction/*` (ADR-005);
   - `keyOwner`/`clickFocus`: werden erweitert, nicht ersetzt.
8. Am Ende prüft eine frische Instanz per `/code-review` gegen diese Spec.

## Verhaltensänderungen (alle entschieden)

- **V1 Schwelle für einzelne Objekte:** Ein einzelnes Objekt bewegt sich wie eine Gruppe erst ab 3 px Bewegung. Ein Klick ohne echte Bewegung verschiebt nichts und legt keinen Rückgängig-Schritt an. Die Pfeiltasten verschieben weiter um 1 Punkt, mit Shift um 10.
- **V2 Schwärzungen aus Text bleiben auf ihrer Seite:**
  - Ein Schwärzungsbereich merkt sich seine Herkunft:
    - *an Text gebunden*: aus „Auswahl schwärzen“ oder aus einem Suchtreffer;
    - *von Hand gesetzt*: mit dem Werkzeug Schwärzen gezogen, eingerastet oder frei.
  - An Text gebundene Bereiche lassen sich auf der Seite verschieben und in der Größe ändern, aber nicht auf eine andere Seite verschieben, wie der Textmarker. Kein Knopf „Auf Seite verschieben“, kein Wechsel beim Ziehen über den Seitenrand, kein Alt+Bild↓.
  - Bereiche ohne gespeicherte Herkunft (alte Entwürfe) gelten als von Hand gesetzt.
  - Eine Gruppe mit mindestens einem gebundenen Mitglied wechselt die Seite nicht.
- **V3 Schwärzungen wie andere Objekte:** Von Hand gesetzte Bereiche bekommen „Auf Seite verschieben“ auch am Handy (heute `!phone` in `RedactionBar`). Gemischte Gruppen aus Folie und Schwärzungsbereichen gibt es weiter nicht.
- **V4 Bild-Leiste:** Die Leiste eines Bildes ist die gemeinsame schwebende Leiste.
  - Am Handy ist sie angedockt wie bei Textfeldern.
  - Sie weicht dem Drehgriff aus (`data-bar-clear`).
- **V5 Fokus nach Aktionen:** Nach jeder Aktion (tragen, löschen, gruppieren, Schwärzung anwenden, Unterschrift setzen) landet der Fokus nach derselben Regel. Das Ziel ist sichtbar, und die Seite springt nicht (kein Seitensprung).
- **V6 Text ändern abbrechen:** Beenden von Text ändern bricht alle laufenden Arbeiten ab: Seiten-Analyse, Fragment-Prüfung, Suche nach Schriftzeichen. Späte Antworten werden verworfen.

## Tickets

### T32.0 Doku
- Diese Spec nach `docs/t32-seitenobjekte.md` übernehmen.
- Das ergänzte Glossar nach `CONTEXT.md` übernehmen. Es enthält die fünf neuen Begriffe.
- Neue Begriffe, die während der Umsetzung entstehen, kommen sofort ins Glossar, ohne Implementierungsdetails.

### T32.1 Druck auf ein Seitenobjekt: ein Besitzer, eine Zieh-Mechanik
**Heute:**
- `PageView.onPagePointerDown` (≈ Z. 316–346) prüft mit einer eigenen Klassenliste `'.textbox, .image-overlay, .shape-overlay, .native-widget, .redaction-overlay, .comment-pin, .selection-actions'`. Daneben steht die Registry `PAGE_OBJECTS` aus T29.3.
- `usePageSelection` filtert Bedienelemente selbst (`closest('button, input, textarea, select')`).
- Jede Ansicht hat eigene Wächter, `besideSeenPin` sogar zweimal.
- Portal-Drücke werden an drei Stellen von Hand gestoppt: `FloatingBar` (a37a085), `ImageOptions`, `NativeFormLayer`.
- Die zwei Zieh-Mechaniken unterscheiden sich:
  - Der Scroll-Ausgleich hat entgegengesetzte Vorzeichen.
  - `DRAG_START_PX` gilt nur für Gruppen.
  - Die Abbruchregeln sind verschieden. `TextboxView` übergibt `active: true` immer.
  - Pointer-Capture steht doppelt.
  - `pageCarry?.carry(…)` steht doppelt (`useOverlayGesture` Z. 59, `usePageSelection` Z. 222).

**Danach:**
- **Wem ein Druck gehört**, entscheidet eine reine Funktion im Kern, eine Erweiterung von `keyOwner`/`clickFocus`. Mögliche Besitzer: Bedienelement, Seitenobjekt, Gruppenmitglied, Papier, Portal-Fläche (Leiste, Popover, Formularfeld).
  - Sie liest die Objektart über `PAGE_OBJECTS`. Die Klassenliste in PageView verschwindet.
  - Portal-Flächen sind eine Regel, keine Handarbeit mehr pro Leiste. Die drei `stopPropagation`-Stellen werden zu dieser Regel.
- **Eine Zieh-Mechanik** für ein Objekt wie für eine Gruppe, mit einem Zustandstyp, etwa: bereit · gedrückt (unter Schwelle) · zieht · trägt über Seitenrand.
  - Sie besitzt die Schwelle (V1), den Scroll-Ausgleich, Pointer-Capture, die Abbruchregeln (Stand des Dokuments, Zoom, Werkzeug) und das Ablegen auf einer anderen Seite.
  - Die Ansichten sagen nur, was das Ziehen verändert. Verschieben selbst ruft die Aktionen aus T32.2.
  - Griffe für Ecken, Drehen und Endpunkte laufen über dieselbe Mechanik.
- `useOverlayGesture` und der Zieh-Teil von `usePageSelection` gehen darin auf. Das Aufziehen eines Auswahlrahmens auf dem Papier bleibt in `usePageSelection`.

**Tests:**
- Tabellentest des Druck-Besitzes über alle Objektarten, Werkzeuge, Portal-Flächen und den Pin-Sonderfall `besideSeenPin`.
- Zustandsübergänge der Zieh-Mechanik: Schwelle, Abbruch bei Zoom oder Dokumentstand, Ablegen auf Seite n.
- Die Smokes `object-focus-smoke`, `shapes-smoke`, `images-smoke`, `page-carry-smoke` und `comments-touch-smoke` bleiben grün.
- Neuer Smoke-Schritt zu V1: Ein Klick mit 2 px Bewegung verschiebt eine Unterschrift nicht, Rückgängig bleibt leer.

### T32.2 Was ein Seitenobjekt kann: Aktionen je Art und Ebene
**Heute:**
- „Verschiebe um dx/dy“ wird dreimal nach Art verzweigt: `nudgeCommand` in `core/overlayGesture.ts`, `groupEdit.ts` Z. 31–35, `pageCarry.ts` Z. 58–70.
- Der Rahmen eines Objekts hat zwei weitere Weichen: `pageCarry.carryBox`, `groupEdit` Z. 68.
- Die Gabel Folie/Schwärzung steht bei jedem Aufrufer: App-carry (≈ 413), Gruppe löschen (≈ 747), Gruppe schieben (≈ 756), Einzel löschen (≈ 767), Ablegen in `usePageSelection` (≈ 223).
- Entf wird doppelt behandelt, in App und in `RedactionView.key`.
- „Textmarker wandert nicht“ steht zweimal: `canCarry` in pageCarry Z. 14, ShapeView Z. 86.

**Danach:**
- Ein Modul im Kern mit je einem Einstieg pro Aktion für eine Liste von IDs: verschieben, anstupsen, skalieren, löschen, auf Seite verschieben.
  - Es kennt die Geometrie jeder Art an einer Stelle: Rahmen, Verschieben, Begrenzen auf die Seite.
  - Es leitet intern an den Befehlsstapel (Folie) oder an `PendingRedactions` (Schwärzungsbereiche) weiter.
  - Jede Aktion bleibt genau ein Befehl mit Namen (ADR-002).
- **Ob ein Objekt die Seite wechseln darf**, steht nur hier:
  - Textmarker: nein.
  - Seitenbeschriftungen: nein.
  - An Text gebundene Schwärzungsbereiche: nein (V2).
  - Gruppen: nur wenn alle Mitglieder dürfen.
- **Herkunft von Schwärzungsbereichen (V2):**
  - `PendingRedactions.markText` setzt „an Text gebunden“, ebenso der Weg aus dem Suchfenster.
  - Das Werkzeug Schwärzen setzt „von Hand gesetzt“.
  - Fehlende Herkunft heißt von Hand gesetzt.
  - Die Herkunft wird im Entwurf gespeichert.
  - Rückgängig, Wiederholen und das Verschieben auf der Seite erhalten sie.
- Der Keydown in App (Pfeile, Entf, Alt+Bild↓/↑, Gruppe) und `RedactionView.key` schicken nur noch Absichten. Entf wird an einer Stelle behandelt.
- `PageMoveButton` fragt das Modul, ob die Auswahl die Seite wechseln darf. Am Handy erscheint der Knopf auch für Schwärzungsbereiche (V3).

**Tests:**
- Tabelle Art × Aktion × Ebene mit erwarteter Wirkung und Befehlsname.
- Darf-wechseln-Tabelle mit Gruppen aus gemischten Mitgliedern.
- Herkunft: aus Text gebunden, von Hand frei, alte Entwürfe ohne Herkunft frei, Herkunft übersteht Rückgängig und Wiederholen.
- Invariante als Schleife über erzeugte Fälle: auf Seite verschieben, dann Rückgängig, ergibt denselben Zustand. Das Objekt bleibt immer ganz auf der Seite.
- Neue Smoke-Schritte in `page-carry-smoke`:
  - Ein aus Text geschwärzter Bereich bietet kein „Auf Seite verschieben“ und bleibt beim Ziehen über den Rand auf seiner Seite.
  - Ein von Hand gesetzter Bereich wechselt die Seite, auch in Handy-Größe.

### T32.3 Auswahl nach Aktionen
**Heute:** `selection`, `selectSingle` und `picking` liegen in App, mit 17 Aufrufen von `selectSingle(`/`setSelection(`. Tragen, Löschen und Gruppen-Code setzen die Auswahl jeweils von Hand.

**Danach:** Jede Aktion aus T32.2 gibt zurück, was danach gewählt ist. App übernimmt das an einer Stelle. Ob die Auswahl ganz in den Kern wandert, entscheidet die Umsetzung danach, wie viel App dadurch verliert. Die Entscheidung kommt als Notiz in die PR-Beschreibung.

**Tests:** Auswahl nach jeder Aktion in der Tabelle aus T32.2: nach Löschen nichts, nach Tragen dieselben IDs auf der neuen Seite, nach Gruppieren die Gruppe.

### T32.4 Objekt-Rahmen mit Griffen und Leiste
**Heute:**
- `ImageView` und `ShapeView` sind fast Kopien:
  - dasselbe `commit` mit `JSON.stringify(before) !== JSON.stringify(next)`, auch in `ShapeToolbar`;
  - derselbe `onPointerDown`;
  - vier Eckgriffe mit `arrowStep`, ein Drehgriff mit `arrowTurn`.
- `ImageOptions` baut die schwebende Leiste mit eigenem Portal, ResizeObserver und eigener Platzierung nach.
- `CommentView` und `TextboxView` haben dasselbe Effekt-Paar `store.typed.set`/`clear`.

**Danach:**
- Ein Rahmen für ein gewähltes Seitenobjekt übernimmt Griffe (Ecken, Drehen, Endpunkte), „nur bei Änderung festschreiben“, die schwebende Leiste und die Tipp-Vorschau.
- Die Ansichten liefern Inhalt und Geometrie-Funktionen.
- `ImageOptions` nutzt `FloatingBar` (V4).

**Tests:**
- Die Smokes `images-smoke`, `image-rotation-smoke`, `shapes-smoke` und `phone-chrome-smoke` bleiben grün.
- Neuer Smoke-Schritt zu V4: Ein Bild am Handy hat eine angedockte Leiste, und auf dem Desktop überdeckt die Leiste den Drehgriff nicht.

### T32.5 Fokus nach einer Aktion
**Heute:**
- App setzt den Fokus über CSS-Selektoren: 15 `.focus(` und 23 `requestAnimationFrame`/`focusWhenShown`.
- Beispiele: `'.group-frame:not([hidden])'` dreimal, `'.redaction-primary'`, `'.toolbar [data-command="sign"]'` zweimal, `'.lift-banner:not(.signature-ready) button'`, `'.export-button'` im JSX.
- T29.2 hatte festgehalten, dass T29.3 das Fokusziel entscheidet. T29.3 hat aber nur den Tastenbesitz geliefert.

**Danach:**
- Benannte Fokusziele: Seitenobjekt (IDs), Gruppenrahmen, Werkzeug-Befehl, Schwärzen-Hauptknopf, Export, Seite.
- Eine reine Zuordnung „Ergebnis einer Aktion → Fokusziel“ im Kern.
- Ein dünner DOM-Teil löst das Ziel über die Registry auf und wartet, bis es sichtbar ist, ohne zu scrollen (V5).
- In App stehen keine CSS-Selektoren für Fokus mehr.

**Tests:**
- Zuordnungstabelle Ergebnis → Ziel.
- Die Smokes `object-focus-smoke`, `keyboard-place-smoke`, `large-document-smoke` und `redaction-smoke` bleiben grün.

### T32.6 Rest der Text-ändern-Sitzung
**Heute:** `SourceTextPanel.tsx` hat 974 Zeilen. Dort stecken noch:
- die Seiten-Analyse mit eigenem `AbortController` (`analysisRequest`);
- die Fragment-Prüfung mit `fragmentRun`-Zähler und `fragmentRequest`;
- die Suche nach Schriftzeichen, deren `AbortController` nie gespeichert wird;
- `way` und `fits`.

Dazu kommen 35 `useState`/`useRef` und vier abgeschaltete `react-hooks/exhaustive-deps`.

**Danach:**
- Analyse, Fragment-Prüfung und Suche nach Schriftzeichen werden Zustände der Text-ändern-Sitzung (`core/sourceText/session.ts`), hinter der vorhandenen Worker-seam.
- Beenden bricht alle ab (V6).
- Das Panel ist Darstellung und schickt Absichten, ohne abgeschaltete Hook-Regeln.
- ADR-006 gilt weiter: Entwürfe bleiben außerhalb des Befehlsstapels.

**Tests (gespielter Worker):**
- Überholte Antworten werden verworfen.
- Beenden während Analyse, Prüfung und Suche bricht alle drei ab.
- Eine neue Seite während der Analyse verwirft die alte.
- Die Smokes `source-text-*` bleiben grün.

### T32.7 Abschluss
- Voller Lauf grün: `npm test`, `npm run lint`, `npm run build`, `npm run qa:ci`.
- In der Vorschau die Abläufe durchklicken:
  - Unterschrift ziehen, auch über eine Seite;
  - Gruppe tragen;
  - Schwärzung aus Text gegen von Hand;
  - Bild am Handy;
  - Text ändern beenden während einer Analyse.
- `docs/t29-pr-notizen.md` um T32 ergänzen.
- Die PR-Beschreibung von #28 bekommt:
  - einen Abschnitt T32 mit V1–V6;
  - die Entscheidung aus T32.3;
  - die Zeilenzahl von `App.tsx` vorher und nachher.
- Frische Instanz: `/code-review` gegen diese Spec. Funde beheben oder begründet ablehnen.
