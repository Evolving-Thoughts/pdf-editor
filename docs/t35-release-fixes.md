# T35: Funde aus dem Release-Check vor dem Merge beheben

Grundlage ist der Release-Check auf Stand e65edce (PR #28). Der volle QA-Lauf mit echten PDFs war grün: 75 PASS, 0 FAIL, 0 NOT_RUN. Die Zustands-Prüfung (Skill `implicit-state-machines`) hat die Funde unten ergeben. Zeilennummern beziehen sich auf e65edce.

## Rahmen

- **Branch:** derselbe wie zuvor, `claude/t29-t30-architektur-und-sprachen-cd495e` (PR #28). Pro grünem Ticket pushen mit `git push origin HEAD:claude/t29-t30-architektur-und-sprachen-cd495e`.
- **Grün heißt:** `npm test`, Lint, Build und `qa:ci` laufen durch. Vor dem Abschluss einmal das volle `npm run qa` mit echten PDFs. Die drei PDFs kopierst du aus `C:\Users\evolving-thoughts\projects\pdf-editor\.claude\worktrees\t21-redesign-620588\tests\fixtures\real\` nach `tests/fixtures/real/` und prüfst sie mit `node scripts/fetch-real-fixtures.mjs --verify-only`, nicht herunterladen.
- **Smokes:** aus PowerShell mit `CHROMIUM_PATH="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"`.
- **Test zuerst:** Jeder Fund bekommt zuerst einen Test, der rot ist, dann den Fix.
- **Nicht anfassen:** `src/core/redaction/*`.
- **Keine neuen Testbibliotheken.**
- **Wackelige Tests:** nie durch Wiederholen oder `sleep` grün machen. Nach drei erfolglosen Reparaturrunden stoppen und melden.
- **Mergen:** nichts mergen, kein neuer PR, kein Auto-Merge.
- **Abschluss:** frischer `/code-review` und ein Abschnitt T35 in der PR-Beschreibung und in `docs/t29-pr-notizen.md`.

## T35.1: Textstück (Fragment) in Text ändern gehört zur offenen Arbeit

Gilt für C1, C2, C3, L1, L2 und L4.

- **C1 (hoch):** Wer im Textfeld eines Fragments tippt und dann „Beenden“ klickt, verliert die Korrektur ohne Rückfrage.
  - Ablauf: Der Blur startet `checkFragment` (`SourceTextPanel.tsx:843`), und das Fragment wird zu `checking` (`session.ts:235`).
  - `beforeFinish` wartet nur bei `editing` (`SourceTextPanel.tsx:507`).
  - `askToEnd` (`session.ts:440-448`) wartet nur auf Absatz-Prüfungen (`checking()`, `:467`) und zählt nur `drafts` als offen.
  - `stopWork()` bricht die Fragment-Prüfung ab. Der `catch` schluckt das ohne Meldung (`:251`).
  - Dasselbe passiert bei einem Werkzeugklick, einem Sprung aus der Folienliste oder einem Dokumentwechsel.
  - Der Test `tests/core/sourceTextSession.test.ts:432-445` („V6 … aborts all three“) erwartet heute genau den Verlust. Er muss geändert werden.
- **C2:** Ein abgelehntes Fragment (`failed`) verschwindet bei „Beenden“ ebenfalls ohne Rückfrage.
- **C3:** Fragment A ändern, dann B anklicken (A wird geprüft), dann C anklicken: `editFragment` (`session.ts:221-225`) bricht die Prüfung von A ab.
- **L1:** `read()` setzt das Fragment auf `editing`, ohne eine laufende Prüfung abzubrechen oder den Lauf zu zählen (`session.ts:201`). Ein Seitenwechsel versteckt die laufende Prüfung so, dass die nächste Aktion sie abbricht.
- **L2:** Eine veraltete Fragment-Prüfung endet mit einem bloßen `return` (`session.ts:247`). Es gibt keinen `failed`-Zustand und keine neue Einreihung, und das Fragment kann auf `checking` hängen bleiben.
- **L4:** Zweimal „Beenden“: `closing` wird erst nach `await beforeFinish()` gesetzt (`:441-442`), einen Zustand `finishing` gibt es nicht. Esc hat keine Sperre.
- **Gewünscht:**
  - Ein geändertes, gerade geprüftes oder abgelehntes Fragment zählt bei „Beenden“ und beim Dokumentwechsel (`mayLeave`) als offene Arbeit. Es wird abgewartet oder abgefragt, genauso wie Entwürfe.
  - Eine Fragment-Prüfung gehört zu ihrem Fragment. Abbrechen darf sie nur eine Änderung an genau diesem Fragment.
  - Ein Zustand `finishing` wird vor dem ersten `await` gesetzt.
  - Eine veraltete Prüfung wird wie bei den Absätzen neu eingereiht oder sichtbar gemeldet.

## T35.2: Seitenaufbau und Reparatur an das Dokument binden

Gilt für C4 und C5.

- **C4:**
  - Jede Seitenänderung, etwa Einfügen, Löschen, Zuschneiden, A4, Rückgängig oder Reparatur, startet `session.refreshPages` (`App.tsx:452-454`, `documentSession.ts:147-150`, `:301-313`).
  - Scheitert das, bleibt `renderedPages` alt. `lockReason` meldet zuerst `pageBusy` für alles, auch für den Verlauf (`locks.ts:37`). Der Tastatur-Handler bricht ab (`App.tsx:676`). Rückgängig, der einzige Ausweg, ist damit gesperrt.
  - Das automatische Speichern sichert trotzdem den Stand, der nie angezeigt wurde. `openDraft` ruft dasselbe `previewDocument` auf (`documentSession.ts:256`), der Eintrag in „Zuletzt bearbeitet“ öffnet dann eventuell nie wieder.
- **C5:**
  - Ablauf: `pending.repair()` (`pendingRedactions.ts:296-304`) setzt `repairing` und ruft `store.undo()` auf. `repairing` endet nur in `tryRepair` (`:344-352`), und das nur bei einer neuen Textquelle.
  - `PendingRedactions` hört nicht auf `session.onDocument`.
  - Wer nach der Reparatur über das Dateimenü ein anderes PDF öffnet (dort gibt es keine Sperre, `App.tsx:1194`), bekommt die Bereiche von A auf B abgedeckt: ein Schritt im Verlauf von B, dazu die Meldung von A.
  - Nach einem gescheiterten Seitenaufbau bleibt A dauerhaft auf `repairing`, und `confirm` lehnt alles ab (`:255`).
  - Auch `confirming` überlebt einen Dokumentwechsel.
- **Gewünscht:**
  - Der Seitenaufbau bekommt einen ausdrücklichen Zustand: läuft, gescheitert mit „Erneut versuchen“, angezeigt.
  - Ein gescheiterter Aufbau sperrt Rückgängig nie, oder er macht die Seitenänderung rückgängig.
  - Das automatische Speichern sichert keinen Seitenstand, der nie angezeigt wurde, oder `openDraft` fällt auf die letzten guten Seiten zurück. Die Umsetzung entscheidet und begründet.
  - `PendingRedactions` setzt sich bei `onDocument` und bei einem gescheiterten Aufbau zurück. Das Reparaturziel trägt eine Dokument-Generation, `tryRepair` prüft sie.
- **Tests:**
  - Wirft `refreshPages`, bleibt Rückgängig verfügbar.
  - Ein Dokumentwechsel während `repairing` schreibt nichts in den neuen Store.

## T35.3: Kleine schwache Stellen, wo es billig ist

- `ExportDialog.prepare()`/`onSubmit` prüfen `checkPending` selbst (`ExportDialog.tsx:171-197`, `:247-251`), nicht nur über gesperrte Knöpfe.
- `runJob` (`src/core/pdf/exportJob.ts:55-77`): try/catch um `postMessage`, damit Timer, Listener und Worker bei einem Clone-Fehler aufgeräumt werden.
- Ein eingefügtes Bild prüft vor dem Setzen, ob die Seite noch existiert und keine Sperre gilt (`App.tsx:644-652`).
- L3: `viewport.returnTo` wird abgebrochen, sobald ein anderer Sprung kommt (`viewport.ts:328-337`, `App.tsx:1022-1026`, `:1048`).

## T35.4: Dokumentation

- Neue Datei `docs/unumkehrbare-aktionen.md`. Zu jeder Aktion stehen dort die Absicherung (Test oder Dialog) und die Regel, dass Änderungen daran einen Test und den Blick des Nutzers brauchen:
  1. Export einer geschwärzten PDF (Gegenprüfung, Export-Freigabe, Schwärzungs-Tests).
  2. Export mit Passwort.
  3. Löschen aus „Zuletzt bearbeitet“ und Löschen der gemerkten Unterschrift (jeweils mit Bestätigung).
  4. Gespeicherte PDFs und gemerkte Unterschrift liegen unverschlüsselt im Browser.
  5. Merge nach `main` veröffentlicht sofort auf GitHub Pages.
- In der CLAUDE.md des Repos auf diese Datei verweisen.
- `PRODUCT.md` korrigieren: Englisch gibt es seit T30, die Hinweise „nur Deutsch“ und „Offen: Englisch“ entfallen.
- In `PRODUCT.md` „Entwürfe“ zu „Zuletzt bearbeitet“ ändern, wo gespeicherte PDFs gemeint sind (Begriff aus T34).

## T35.5: Abschluss

- Volles `npm run qa` mit echten PDFs ist grün.
- Die Abläufe C1 bis C5 im Browser bei 1280 und 375 px durchklicken. Einen gescheiterten Seitenaufbau, falls nötig, über einen Testhaken nachstellen.
- PR-Beschreibung und Notizen ergänzen.
- Frischer `/code-review`.
