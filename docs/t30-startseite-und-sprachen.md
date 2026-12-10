# T30: Startseite auf breiten Bildschirmen, Deutsch und Englisch

Stand 2026-12-08. Wunsch des Nutzers, umgesetzt nach T29 auf demselben Zweig.

## T30.1 Startseite auf breiten Bildschirmen

**Warum:** Auf breiten Bildschirmen (ab etwa 1440 px) standen die Ablagefläche „PDF hierher ziehen“ und „Zuletzt bearbeitet“ als schmaler Streifen am rechten Rand, weit weg vom Text. In der Mitte blieb eine große leere Fläche.

**Was:**
- Ab 1440 px stehen beide Spalten als eine zentrierte Gruppe mit Maximalbreite nebeneinander (Text bis 720 px, Öffnen-Spalte 520–600 px).
- Die Öffnen-Spalte wird eine Karte mit Rahmen, `--radius-lg` und `--shadow-1`.
- Die Ablagefläche wird höher (340 px, leer mindestens 380 px).
- Ab 2200 px werden Spalten, Überschrift und Ablagefläche noch etwas größer.
- Unter 1440 px (1180, 900, Handy) bleibt alles wie vorher.

**Fertig, wenn:** Screenshots bei 1280, 1440, 1920 und 2560 px und auf dem Handy zeigen: Bei 1280 px und auf dem Handy sieht es aus wie vorher, ab 1440 px stehen die Inhalte zentriert beieinander, und nichts läuft waagrecht über.

## T30.2 Deutsch und Englisch für die ganze App

**Warum:** Die App soll auch für Menschen nutzbar sein, die kein Deutsch lesen.

**Entscheidungen:**
- Die erste Sprache kommt aus dem Browser: `de*` ergibt Deutsch, alles andere Englisch.
- Ein Umschalter DE/EN in der Kopfzeile oder Hilfe speichert die Wahl in localStorage. `<html lang>` folgt der Sprache.
- Keine neue Abhängigkeit. Ein typisiertes Wörterbuch hat Deutsch als Referenz, und TypeScript meldet fehlende Schlüssel.
- Texte aus Kernmodulen (Rückgängig-Namen, Sperrgründe, Prüfmeldungen, Dialogtexte) werden Schlüssel mit Parametern (ADR-004). Der Kern liefert keine fertigen Sätze.
- Exportname: EN `-redacted`/`-edited`, DE `-geschwärzt`/`-bearbeitet`.
- Übersetzt werden auch Hilfe, Tooltips, Ansagen für Bildschirmleser, Fehler, Startseite sowie Titel und Beschreibung in `index.html`.
- Englisch kurz und ruhig, mit denselben Begriffen wie in CONTEXT.md. Dort steht zu jedem Begriff die englische Entsprechung.

**Tests:**
- Ein Test prüft, dass DE und EN dieselben Schlüssel haben.
- Ein Smoke schaltet auf EN und prüft Startseite, Leiste und einen Dialog.
- Die bestehenden Smokes bleiben deutsch.

### Bestandsaufnahme (Stand e674471)

Gezählt sind Zeichenketten und JSX-Texte mit Umlauten oder typischen deutschen Wörtern. Das ist eine Schätzung, mit wenigen Fehltreffern und ohne reine Ein-Wort-Texte ohne Umlaut.

- **App:** etwa 1335 Texte in 139 Dateien.
  - `src/ui`: 636
  - `src/core/redaction`: 270
  - `src/core/sourceText`: 186
  - übriger Kern: 138
  - `src/core/pdf`: 74
  - tables, images, ocr und persistence: 31
- **Größte Dateien:**

  | Texte | Datei |
  |---:|---|
  | 96 | `core/sourceText/mixedPdf.ts` |
  | 67 | `ui/PagesManager.tsx` |
  | 56 | `ui/ExportDialog.tsx` |
  | 55 | `ui/App.tsx` |
  | 41 | `ui/SourceTextPanel.tsx` |
  | 32 | `core/redactionImpact.ts` |
  | 30 | `ui/tools.ts` |
  | 28 | `core/sourceText/paragraphLocks.ts` |
  | 28 | `ui/RedactionBar.tsx` |
  | 23 | `core/redaction/fontCheckPrograms.ts` |
  | 23 | `core/redaction/fontCleanCff.ts` |
  | 21 | `core/foil.ts` |
  | 19 | `core/pdf/preflight.ts` |
  | 19 | `ui/StartPage.tsx` |
  | 18 | `ui/SearchWindow.tsx` |

- **Weitere Stellen:**
  - Die Hilfe steht in `src/ui/helpContent.ts`, `HelpPanel.tsx` und `HelpFigure.tsx`.
  - Der Exportname kommt aus `src/core/exportName.ts`, mit Endung und Erkennung `-geschwärzt`/`-bearbeitet`.
  - `index.html` hat `lang="de"` und den Titel „PDF-Editor“.
- **Smokes:** 70 Skripte unter `scripts/` prüfen über 1100 deutsche Texte, zum Beispiel über `getByRole({ name: … })` und Meldungstexte. Die meisten stehen in `redaction-smoke`, `smoke`, `phone-chrome-smoke`, `toolbar-smoke`, `multi-select-smoke`, `drawing-smoke`, `browser-helper`, `help-smoke`, `focus-smoke`, `search-import-smoke`, `pages-smoke` und `status-language-smoke`. Sie bleiben deutsch. Dafür muss die Sprache in Playwright fest auf Deutsch stehen, zum Beispiel über `locale: 'de-DE'` im Browser-Kontext in `browser-helper.mjs` oder einen Schalter in localStorage. Sonst kippt jeder Smoke, sobald der Browser Englisch meldet.

### Zu entscheiden, bevor T30.2 anfängt

- **Konflikt mit T29:** T29 hat festgelegt, dass die Schwärzen-Engine (`src/core/redaction/*`) unangetastet bleibt. Dort liegen aber etwa 270 deutsche Texte, viele davon Gründe, die der Nutzer zu sehen bekommt, zum Beispiel „Eine ToUnicode-CMap ist beschädigt.“. Vorschlag: Die Engine liefert weiter ihre Texte, und eine Zuordnung außerhalb der Engine (in `plainProblem.ts` oder im Wörterbuch) übersetzt sie über Schlüssel aus dem bekannten deutschen Satz. So bleibt die Engine, wie sie ist. Der Nutzer entscheidet.

### Vorgeschlagene zwei Schritte

1. **Gerüst und sichtbare Hülle:**
   - typisiertes Wörterbuch (DE als Referenz, EN mit gleichen Schlüsseln)
   - Sprachwahl aus dem Browser, Umschalter, localStorage, `<html lang>`
   - `index.html`, Exportname, Startseite, Leiste und ein Dialog
   - Test auf gleiche Schlüssel, EN-Smoke, Sprache in den bestehenden Smokes fest auf Deutsch
2. **Der Rest:**
   - übrige Oberfläche, Hilfe, Tooltips, Ansagen und Fehler
   - Kerntexte als Schlüssel mit Parametern (ADR-004), Modul für Modul: sourceText, preflight, redactionImpact, foil, tables und so weiter
   - die Engine-Gründe nach der Entscheidung oben
   - englische Begriffe in CONTEXT.md
