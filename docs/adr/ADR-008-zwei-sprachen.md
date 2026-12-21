# ADR-008: Deutsch und Englisch, Deutsch ist die Referenz

Status: angenommen (2026-12-08, T30). Übernommen aus den Ticket-Dokus T30, die danach entfernt wurden.

Die Oberfläche spricht Deutsch und Englisch. Deutsch ist die Referenz: Die Smokes prüfen über tausend deutsche Texte, darum bleibt jeder deutsche Text Zeichen für Zeichen, und Englisch muss genau dieselben Schlüssel haben. Die Schwärzen-Engine (`src/core/redaction/*`, ADR-005) bleibt unangetastet und liefert weiter deutsche Sätze; übersetzt wird außerhalb, über den bekannten deutschen Satz. So muss die Engine für eine Übersetzung nie geändert werden.


## Sprachwahl

- `src/i18n/locale.ts`: `startLocale` nimmt die gespeicherte Wahl (`localStorage` `pdf-editor.locale`), sonst die Sprache des Browsers: `de*` ist Deutsch, alles andere Englisch.
- `src/ui/useLocale.ts`: `startLanguage()` läuft einmal in `main.tsx` vor dem ersten Rendern und setzt `<html lang>`, Titel und Beschreibung. `chooseLanguage()` ist der Umschalter (`LanguageSwitch`: Kopfleiste der Startseite und Kopf der Hilfe).
- Bis `startLanguage()` läuft, ist die Sprache Deutsch. Unit-Tests lesen darum ohne Zutun Deutsch.
- `App` ruft `useLocale()`. Beim Umschalten zeichnet die ganze Oberfläche neu. Kein Text darf darum in einer Konstante auf Modulebene, in `useState` oder in einem `useMemo`/`useCallback` ohne passende Abhängigkeit stehen bleiben.

## Wörterbuch

- `src/i18n/de/*.ts` ist die Referenz, `src/i18n/en/*.ts` hat genau dieselben Schlüssel. Jede englische Datei ist mit `typeof` der deutschen typisiert, so meldet TypeScript fehlende und überzählige Schlüssel. `tests/core/i18n.test.ts` prüft das zur Laufzeit noch einmal.
- Ein Text ist ein String oder eine Funktion für Texte mit Werten: `pages: (count: number) => …`. Mehrzahl, Satzbau und Anführungszeichen („…“ im Deutschen, “…” im Englischen) entscheidet die Funktion der Sprache.
- Die Oberfläche liest `t` aus `src/i18n`: `t.start.title`, `t.common.pages(3)`. `t` liest bei jedem Zugriff die aktuelle Sprache. Konstante Tabellen (etwa `TASKS` in `tools.ts`) bekommen Getter: `get label() { return t.tools.text.label }`.
- Datum und Zahl: `intlLocale(getLocale())` (`de-DE` oder `en-GB`).

## Texte aus dem Kern (ADR-004)

- Der Kern liefert keine fertigen Sätze, sondern `Msg`: einen Schlüssel aus `t.core` mit seinen Werten, gebaut mit `msg('lock.noPages')` oder `msg('pages.deleted', count)`. Die Oberfläche sagt ihn mit `say(m)`.
- Die Schlüssel stehen in `src/i18n/de/core/<bereich>.ts` mit einem Präfix je Bereich (`lock.…`, `sourceText.…`, `export.…`, `pages.…`, `objects.…`, `app.…`). Jeder Teil steht in `coreParts`; ein Test prüft, dass kein Schlüssel einen anderen verdeckt.
- Texte ohne Werte sind jedes Mal dasselbe Objekt, `===` vergleicht sie also. Texte mit Werten vergleicht man über `say(…)`.
- Eine Oberfläche, die gemischt Sätze aus dem Kern und eigene zeigt, nimmt `Text` (`string | Msg`) und `sayText`.
- Wirft der Kern einen Fehler, den Nutzer lesen, ist es ein `MessageError` mit `msg`. Seine `message` ist der deutsche Satz, für Logs und Tests.

## Die Schwärzen-Engine

`src/core/redaction/*` bleibt unverändert und liefert weiter deutsche Sätze. `src/i18n/engine.ts` übersetzt sie beim Anzeigen über den bekannten deutschen Satz (mit Platzhaltern für Werte). `tests/core/engineSentences.test.ts` liest die Engine-Quellen und meldet jeden Satz ohne Übersetzung.

## Regeln beim Übersetzen

- Der deutsche Text bleibt Zeichen für Zeichen, wie er war. Die Smokes prüfen ihn.
- Englisch kurz und ruhig wie im Deutschen, mit den Begriffen aus `CONTEXT.md` (dort steht zu jedem Begriff die englische Entsprechung).
- Tastenkürzel heißen im Englischen Ctrl statt Strg. Die Einzeltasten (T, U, K, E …) bleiben gleich.
- Smokes laufen als deutscher Browser (`playwright.config.ts` setzt `locale: 'de-DE'`). `e2e/en.spec.mjs` prüft die englische Oberfläche.
