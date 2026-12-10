# T34: Dokument wechseln, Speichern auf dem Gerät, Fläche eines Seitenobjekts, Suche

Ausgangspunkt ist die dritte Architektur-Review auf Stand 200ccd4 (PR #28, nach T33). Umgesetzt werden die Kandidaten 1 bis 4. Diese Spec legt fest, was sich ändert und welche Entscheidungen gelten. Wie es umgesetzt wird, entscheidet die Umsetzung.

## Rahmen

- **Branch:** derselbe wie bei T32 und T33, `claude/t29-t30-architektur-und-sprachen-cd495e` (PR #28). Gearbeitet wird in einem eigenen Worktree.
- **Push:** nach jedem grünen Ticket mit `git push origin HEAD:claude/t29-t30-architektur-und-sprachen-cd495e`.
- **Grün heißt pro Ticket:** `npm test`, Lint, Build und `qa:ci`. Die Smokes starten aus PowerShell mit `CHROMIUM_PATH="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"`.
- **verify-Skill:** Liegt er schon im Branch, gilt er. Sonst liegt er in PR #29, Branch `claude/verify-skill`, `.claude/skills/verify/`. Dort nur lesen, nicht in diesen Branch übernehmen.
- **Keine neuen Testbibliotheken:** kein jsdom, keine Testing Library, kein fast-check.
- **Nicht anfassen:** `src/core/redaction/*`.
- **Zustand:** Asynchrones Speichern und Abläufe mit mehreren Flags bekommen zuerst einen ausdrücklichen Zustandstyp (Skill `implicit-state-machines`, Präventionsmodus).
- **Wackelige Tests:** nie mit Wiederholungen oder `sleep` grün machen. Nach drei erfolglosen Reparaturrunden stoppen und melden.
- **PR:** nichts mergen, keinen neuen PR anlegen, kein Auto-Merge.
- **Abschluss:** ein frischer `/code-review` gegen diese Spec und ein Abschnitt T34 in der PR-Beschreibung und in `docs/t29-pr-notizen.md`.

## Entscheidungen

- **E1 – Dokument wechseln mit offenen Entwürfen:**
  - Gilt für: andere Datei öffnen (Menü, Startseite, Drag-and-drop) und ein zuletzt bearbeitetes PDF öffnen, während in Text ändern Entwürfe offen sind.
  - Es erscheint dieselbe Frage wie beim Beenden von Text ändern, mit den Antworten Verwerfen und Abbrechen.
  - Abbrechen lässt alles, wie es war. Die gewählte Datei wird nicht geöffnet.
  - Löschen eines zuletzt bearbeiteten PDFs setzt Werkzeug, bereitgelegte Unterschrift und die übrigen Einstellungen pro Dokument genauso zurück wie das Öffnen eines neuen Dokuments.
- **E2 – Begriff:** In der Oberfläche heißen automatisch im Browser gespeicherte Dokumente künftig „Zuletzt bearbeitet“ (EN: „Recent PDFs“), nicht mehr „Entwürfe“.
  - Beispiele: „Zuletzt bearbeitete PDFs“, „Jetzt speichern“, „Wird gespeichert …“, „Aus Zuletzt bearbeitet entfernen“, „Diese Liste liegt nur in diesem Browser.“
  - Die genauen Texte wählt die Umsetzung passend zum bestehenden Ton.
  - „Entwurf“ bleibt die noch nicht übernommene Änderung in Text ändern.
  - Alle Stellen in `src/i18n/de/*` und `src/i18n/en/*` umstellen, ebenso Hilfe, Smokes und Tests, die nach diesen Texten suchen.
- **E3 – Fläche eines Seitenobjekts:**
  - Sperre, Seitenzahlen/Kopf- und Fußzeile und Suche fragen eine gemeinsame Fläche je Objektart, mit Drehung.
  - Die Sperre in Text ändern behält einen eigenen, ausdrücklich benannten Sicherheitsrand.
  - Hinweise zu Überschneidungen mit Seitenzahlen, Kopf- und Fußzeile dürfen danach öfter erscheinen, auch für gedrehte Formen und Bilder, Kommentar-Pins und Zeichnungen.
- **E4 – Zwei kleine Fixe:**
  - Tippen außerhalb des Dokuments, zum Beispiel in der Suche oder in einer Checkbox im Fuß, lässt „Gespeichert“ stehen.
  - Umschalten von „Nur ganze Wörter“ springt immer zum neuen ersten Treffer, auch wenn vorher schon Treffer 1 aktiv war.

## Tickets in dieser Reihenfolge

**T34.0 – Doku:**
- Diese Spec nach `docs/t34-dokumentwechsel.md` kopieren.
- In `CONTEXT.md` ergänzen, ohne Implementierungsdetails:
  - **Zuletzt bearbeitet** (EN: recent PDFs), unter Dokument: die automatisch in diesem Browser gespeicherten PDFs mit ihrem Bearbeitungsstand. _Avoid_: Entwurf.
  - **Dokument wechseln** (EN: switch document), unter Dokument: ein anderes PDF öffnen oder das gezeigte schließen. Vorher wird gefragt, ob ungesicherte Arbeit verloren gehen darf. Danach beginnt alles, was zu einem Dokument gehört, neu.
- Beim Begriff **Entwurf** ergänzen: _Avoid_ für gespeicherte PDFs, siehe Zuletzt bearbeitet.

**T34.1 – Dokument wechseln (Kandidat 1):**
- **Zuerst nachweisen:** einen Smoke-Schritt schreiben, der in Text ändern einen Entwurf anlegt und dann über das Menü eine andere Datei öffnet. Er muss vor dem Fix rot sein; das in den Notizen festhalten.
- **Ein Schritt „darf das Dokument verlassen werden?“** in `DocumentSession`:
  - Alle, die ungesicherte Arbeit halten, beantworten ihn: die Text-ändern-Sitzung über ihre Frage beim Beenden und das fehlgeschlagene Speichern über die bestehende Frage.
  - Ihn nutzen: Datei öffnen, Drop, zuletzt bearbeitetes PDF öffnen, Löschen des gezeigten Dokuments.
- **Ein Signal „neues Dokument übernommen“:**
  - Alle Halter von Zustand pro Dokument setzen sich daran zurück: Editor-Modus, Lift, Werkzeug-Einstellungen, Ablage, Sperr-Hinweis, Formular-Info, Signatur-Info.
  - App zählt sie nicht mehr einzeln auf.
  - Die verstreuten `key={activeDraftId}` und Identitätsprüfungen nur ersetzen, wo das Signal sie überflüssig macht.
- E1 umsetzen.
- **Tests:**
  - Vitest an `DocumentSession` mit einer gefälschten Text-ändern-Sitzung: Öffnen mit offenen Entwürfen fragt, Abbrechen behält das Dokument, Verwerfen öffnet und die Sitzung ist leer, Löschen und dann Öffnen setzt das Werkzeug zurück.
  - Der Smoke-Schritt von oben ist danach grün.

**T34.2 – Speichern auf dem Gerät (Kandidat 2):**
- Ein framework-freier Halter neben `DraftSaver`. Er besitzt:
  - die Liste „Zuletzt bearbeitet“;
  - den Status für automatisches und manuelles Speichern;
  - „jetzt speichern“.
- Ob noch getippter, nicht übernommener Text da ist, fragt er bei `TypedText` und kann ihn übernehmen. Er rät es nicht mehr aus blur und Root-`onChange`.
- Strg+S speichert auch gerade getippten Text, ohne Umweg über blur und Fokus.
- Er hängt sich an das Signal aus T34.1.
- E2 und den ersten Fix aus E4 umsetzen.
- **Tests** in Vitest mit dem gefälschten `open()` aus den `draftSaver`-Tests:
  - Strg+S beim Tippen speichert den getippten Text.
  - Ein Speichern, das nach einem Dokumentwechsel fertig wird, wird ignoriert.
  - Tippen in der Suche lässt „Gespeichert“ stehen.

**T34.3 – Fläche eines Seitenobjekts (Kandidat 3):**
- Die Tabelle je Art aus T33.3 (`objectGeometry.ts`, KINDS) bekommt eine Fläche je Art, mit Drehung.
- Sperre (`paragraphLocks.ts`), Seitenzahlen/Kopf- und Fußzeile (`pageLabels.ts`) und Suche (`SearchWindow.tsx`) fragen sie.
- Der Sicherheitsrand der Sperre ist ein benannter Parameter.
- `shownArea` und `overlayBox` in `pageLabels` gehen darin auf.
- Die Canvas-Messung in der Suche nur dann behalten, wenn sie nachweislich nötig ist. Den Grund in einem Testnamen festhalten.
- E3 umsetzen.
- **Tests:** die Invarianten-Tabelle um Flächen erweitern. Dazu: „eine gedrehte Form blockiert eine Seitenzahl“, „ein Pin blockiert eine Seitenzahl“, „die Sperre ist mindestens so groß wie die Fläche“.

**T34.4 – Suche als Sitzung (Kandidat 4):**
- Eine framework-freie Such-Sitzung. Sie hält:
  - Index, mit Seitentext als Port;
  - Suchbegriff und „Nur ganze Wörter“;
  - Treffer und aktiven Treffer;
  - die Entscheidung, wohin gesprungen wird;
  - was noch zum Schwärzen offen ist.
- SearchWindow zeichnet nur, PageView liest die Treffer aus der Sitzung. Der Spiegel `searchResult` in App fällt weg.
- Eine einzige Regel „Suche öffnen“, die Text ändern vorher verlässt. Heute steht sie an drei Stellen in App.
- Den zweiten Fix aus E4 umsetzen.
- **Tests** in Vitest:
  - Sprungregel, auch beim Umschalten von „Nur ganze Wörter“;
  - Begrenzen des aktiven Treffers;
  - Dokument ändert sich während des Indexierens;
  - „alle Treffer schon markiert“.

**T34.5 – Abschluss:**
- Voller Lauf grün.
- Bei 1280 und 375 px durchklicken:
  - Datei öffnen während Text ändern, einmal Abbrechen und einmal Verwerfen;
  - zuletzt bearbeitetes PDF löschen, dann ein neues öffnen;
  - Strg+S beim Tippen;
  - in der Suche tippen, „Gespeichert“ bleibt;
  - gedrehte Form auf eine Seitenzahl legen;
  - „Nur ganze Wörter“ umschalten.
- Neue Texte auf Deutsch und Englisch ansehen.
- PR-Beschreibung und Notizen ergänzen, mit der Zeilenzahl von App.tsx vorher und nachher.
- Frischer `/code-review`.
