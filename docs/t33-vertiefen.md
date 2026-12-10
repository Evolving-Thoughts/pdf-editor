# T33: Seitenobjekte, Text ändern, Seitenverwaltung und Export-Freigabe vertiefen

Ausgangspunkt: Architektur-Review nach T32 auf Stand 653e2fb (PR #28), sechs Kandidaten, alle angenommen. Hier steht nur, was sich ändert und welche Entscheidungen gelten; das Wie entscheidet die Umsetzung.

## Rahmen

- **Branch:** derselbe wie bei T32, `claude/t29-t30-architektur-und-sprachen-cd495e`, also PR #28. Umgesetzt wird in einem eigenen Worktree. Nach jedem grünen Ticket pushen mit `git push origin HEAD:claude/t29-t30-architektur-und-sprachen-cd495e`.
- **Grün heißt pro Ticket:** `npm test`, Lint, Build und `qa:ci`. Die Smokes laufen mit `CHROMIUM_PATH` auf Edge (`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`), aus PowerShell gestartet.
- **Nicht hinzufügen:** jsdom, Testing Library, fast-check. Tests laufen über Vitest an den Interfaces im Kern; was im Browser passiert, prüfen die Smokes.
- **Nicht anfassen:** `src/core/redaction/*`.
- **Zustand:** Wo asynchron gespeichert wird, Worker laufen oder Flags zusammenspielen, wird der Zustand zuerst als ein ausdrücklicher Typ festgelegt (Skill `implicit-state-machines`, Präventionsmodus).
- **Wackelige Tests** nie per Wiederholung oder `sleep` grün machen. Nach drei erfolglosen Reparaturrunden stoppen und melden.
- **PR-Regeln:** nichts mergen, kein neuer PR, kein Auto-Merge.
- **Abschluss:** ein frischer `/code-review` gegen diese Spec, dazu ein T33-Abschnitt in der PR-Beschreibung und in `docs/t29-pr-notizen.md`.

## Entscheidungen

- **E1 – Stempel nach Klick:** Ein per Klick gesetzter Stempel ist danach ausgewählt und hat den Fokus, wie bei Enter. Das Werkzeug bleibt aktiv, der nächste Klick setzt den nächsten Stempel.
- **E2 – Abstand der Kommentar-Pins:** Klick und Enter rechnen den Abstand zu anderen Pins mit derselben Größe, nämlich der aktuell sichtbaren Pin-Größe.
- **E3 – Fokus nach dem Löschen eines Kommentars:** Kommentare behalten ihre Ausnahme von V5. Wird ein Kommentar per Tastatur gelöscht, geht der Fokus zum nächsten Element in der Tab-Reihenfolge. Diese Ausnahme wird ein benannter Fall in der Fokusregel (`focusGoal`) statt einer eigenen Regel in CommentView.
- **E4 – Rückgängig-Namen:** Jeder Befehl trägt einen eigenen Namen (DE und EN), zum Beispiel „Objekte löschen“, „Stil ändern“, „Markierung setzen“, „Von der Folie entfernen“. `replaceOverlays` mit dem Namen „wegradieren“ benutzt nur noch der Radierer. Ein Test oder eine Lint-Regel stellt sicher, dass UI-Code `replaceOverlays` außerhalb des Radierers nicht aufruft.

## Tickets in dieser Reihenfolge

**T33.0 – Doku:** Diese Spec nach `docs/t33-vertiefen.md` kopieren. Drei Begriffe in `CONTEXT.md` ergänzen, ohne Implementierungsdetails:
- **Setzen** (EN: place), unter Bearbeiten: ein neues Seitenobjekt mit dem aktiven Werkzeug auf einen Seitenpunkt bringen, per Klick oder per Enter.
- **Seitenverwaltung** (EN: manage pages), unter Dokument: Seiten zuschneiden, auf A4 bringen, löschen, auszugsweise speichern und einfügen.
- **Export-Freigabe** (EN: export clearance), unter Schwärzen nach Gegenprüfung: ob die Datei hinaus darf. Dazu gehört, was vor dem Export noch bestätigt werden muss.

**T33.1 – Jedes Entfernen und Umgestalten über das Aktions-Modul (Kandidat 3):**
- Diese Wege laufen künftig über `objects.remove`/`settle`:
  - Löschen in ShapeToolbar, auch bei mehreren Formen;
  - Löschen von Kommentaren, mit der Ausnahme aus E3;
  - Entfernen leerer Kommentare;
  - `removeItem` im Folien-Panel (App).
- Formen in ShapeToolbar und Gruppen in GroupSelection werden über eine gemeinsame Restyle-Aktion umgestaltet. Sie schreibt nur fest, wenn sich etwas geändert hat.
- Das Ziehen eines Kommentar-Pins und das Drehen eines Textfelds schicken eine Absicht an das Aktions-Modul, statt selbst festzuschreiben.
- Ein leeres Textfeld, das sich selbst entfernt, wird eine benannte Aktion oder eine ausdrücklich begründete Ausnahme.
- Umsetzung von E4.
- **Tests:** die Tabelle aus T32.2 um Umgestalten und Entfernen aus dem Folien-Panel erweitern, dazu der Check aus E4.

**T33.2 – Setzen als Aktion mit Folgeauswahl (Kandidat 2):**
- Eine Aktion „Setzen“ mit Werkzeug, Seitenpunkt und Einstellungen für Zeiger und Tastatur. Sie schickt einen benannten Befehl ab (Folie oder Vorgemerkte Schwärzungen) und gibt ein AfterAction zurück, das über `settle` läuft (Auswahl und Fokusziel „placed“).
- **Abgedeckte Wege:**
  - Kommentar, Textfeld, Symbol, Stempel, Stift, Schwärzung, Markierung und Form, jeweils per Klick und per Enter;
  - Bild, Einfügen, Unterschrift und Markierungen aus einer Textauswahl.
- Das Setzen beendet „Auswählen“ einheitlich, auch beim Markieren.
- E1 und E2 umsetzen.
- **Tests:** eine Vitest-Tabelle Werkzeug × Weg (Klick, Enter) → Befehlsname, AfterAction und Fokusziel. Ein Smoke-Schritt prüft, dass ein Stempel nach dem Klick ausgewählt ist.

**T33.3 – Geometrie je Objektart an einer Stelle (Kandidat 4):**
- Ein Eintrag je Art (Strich, Bild, Form, Kommentar, Textfeld, Schwärzungsbereich) mit Kasten, Verschieben auf der Seite, Tragen mit Maßstab, Größe ändern und Änderungsmenge.
- Gruppen-Verschieben und Tragen werden einmal darüber geschrieben.
- `pageCarry.ts` und die Geometrie-Hälfte von `groupEdit.ts` gehen darin auf.
- Das Aktions-Modul liefert „den Kasten dieser ids“, damit Aufrufer (`useObjectDrag`, App) nicht mehr nach Ebene verzweigen.
- Verhalten unverändert. Die vorhandenen Invarianten-Tests laufen über eine Tabelle für alle Arten.

**T33.4 – Die Prüfung eines Absatzes gehört der Text-ändern-Sitzung (Kandidat 1):**
- Die Sitzung prüft von Anfang bis Ende:
  - Absatz über seine Identität wiederfinden;
  - Schiebeplan;
  - was die Änderung berührt hat (für den Wächter gegen Bearbeitungen auf der Seite);
  - neue und verschobene Absatz-Identitäten.
- Die Sitzung beantwortet selbst, ob ein Entwurf passt und warum nicht. `leave` übernimmt keinen vom Aufrufer berechneten Grund mehr.
- Der Port schrumpft auf Lesen (inspect), Vorschau (preview) und einmal Rendern als Beweis.
- Die Absatz-Identität steht an genau einer Stelle (heute im Panel und in `session.ts:203`).
- Das Panel fragt die Sitzung und zeichnet nur noch. Die Anzeigen „Weg“ und „Passt“ dürfen im Panel bleiben, die Entscheidung darunter nicht.
- **Tests:** Vitest mit falschen inspect- und preview-Ports für den Wächter, das Neu-Zuordnen verschobener Absätze und „Absatz nicht mehr da“.

**T33.5 – Seitenverwaltung als Sitzung im Kern (Kandidat 5):**
- Ein framework-freies Objekt mit einem Zustandstyp: frei, zuschneiden, A4 vorbereiten oder Vorschau, Löschen bestätigen, Auszug prüfen oder bestätigen, einfügen, arbeitet.
- Ports für A4-Normalisierung, PDF laden, Vorprüfung und Auszug im Worker sowie Import.
- **Eine Regel für veraltete Antworten:** Hat sich das Dokument geändert, wird die Antwort verworfen. Das gilt für alle Abläufe, auch für Einfügen.
- „Gesperrt“ wird aus dem Zustand abgeleitet.
- EditorMode bekommt die laufende Seitenänderung direkt aus der Sitzung, auch für Auszug und Einfügen.
- PagesManager zeichnet und schickt Absichten.
- **Tests:** Vitest mit gefälschten Workern: veraltete Antwort wird verworfen, Abbrechen bricht ab, geänderte Version lehnt ab.

**T33.6 – Export-Freigabe als reine Entscheidung im Kern (Kandidat 6):**
- Eine Funktion im Kern nimmt Bericht, Gegenprüfung und die Menge der bestätigten Punkte und liefert die offenen Bestätigungen und ob der Export blockiert ist.
- Der ExportDialog hält nur noch eine Menge bestätigter Punkte und zeigt die offenen.
- **Tests:** Tabelle über alle Kombinationen: Prüfung fehlgeschlagen, abgelehnt, Anschnitt, Reste aus der Gegenprüfung, Textprobleme, bestätigt oder nicht.

**T33.7 – Abschluss:**
- Voller Lauf grün.
- In der Vorschau bei 1280 und 375 px durchklicken: Stempel per Klick, Pins bei kleinem Zoom per Klick und per Enter, Löschen in Formleiste und Folien-Panel, Text ändern mit Schieben, Seitenverwaltung abbrechen, Export mit offenen Bestätigungen.
- PR-Beschreibung und Notizen ergänzen, Zeilenzahl von App.tsx, PagesManager.tsx und SourceTextPanel.tsx vorher und nachher.
- Frischer `/code-review`.
