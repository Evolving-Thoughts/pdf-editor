# Unumkehrbare Aktionen

Was hier steht, lässt sich in der App nicht mit „Rückgängig“ zurücknehmen: Es verlässt das Gerät, löscht Daten oder liegt dauerhaft im Browser. Jede Aktion nennt ihre Absicherung.

**Regel:** Eine Änderung an einer dieser Aktionen, an ihrer Absicherung oder an dieser Liste bekommt einen Test (Vitest oder Smoke) und den Blick des Nutzers, bevor sie live geht. Live heißt hier: Merge nach `main` (Punkt 5). Eine neue unumkehrbare Aktion kommt mit ihrer Absicherung in diese Liste.

## 1. Export einer geschwärzten PDF

Die Datei verlässt den Browser. Was unter einem Bereich übrig bleibt, ist danach öffentlich.

- **Gegenprüfung:** Sie prüft die fertige Datei unabhängig. Bleibt unter einem Bereich etwas übrig, wird nicht angewendet (ADR-005, `src/core/redaction/`).
- **Export-Freigabe:** Erst nach der Gegenprüfung darf die Datei hinaus. Rückfall aufs Bild, Anschnitt und Reste muss man vorher bestätigen (`src/core/exportClearance.ts`). Der Export-Dialog fragt das selbst, nicht nur über gesperrte Knöpfe (`mayStart`, T35.3).
- **Tests:** `tests/core/exportClearance.test.ts`, `redactionVerify`, `redactionLeftovers`, `redactionRemove*`, `redactionFont*`, `redaction-export`, `redactionApply`, `pendingRedactions` (auch: eine Reparatur schreibt nie in ein anderes Dokument, T35.2). Smokes: `redaction-smoke`, `precise-redaction-smoke`, `redaction-geometry-smoke`.

## 2. Export mit Passwort

Wer das Passwort vergisst, kommt an die exportierte Datei nicht mehr heran. Die App merkt sich das Passwort nicht.

- **Dialog:** Das Passwort wird zweimal eingegeben, ein leeres oder abweichendes lehnt der Dialog ab. Nach dem Herunterladen wird es aus dem Dialog gelöscht.
- **Tests:** `tests/core/exportJob.test.ts` („encryption carries the password only in the job itself“, „the worker side encrypts“), `unlockPdf.test.ts`. Smoke: `compression-smoke` öffnet die verschlüsselte Datei mit dem Passwort wieder.

## 3. Löschen aus „Zuletzt bearbeitet“ und Löschen der gemerkten Unterschrift

Beides löscht die Daten im Browser endgültig.

- **Dialog:** Beide fragen vorher nach, mit Name und Details des PDFs bzw. „Unterschrift löschen“. Löschen des gerade offenen PDFs fragt zusätzlich wie jeder Dokumentwechsel (T34.1).
- **Tests:** `tests/core/documentSession.test.ts` (Löschen fragt wie jeder Wechsel, ein gescheitertes Löschen behält das PDF), `tests/core/signatureMemory.test.ts` („a refused delete keeps the signature“). Smokes: `smoke` (Löschen aus der Liste mit Bestätigung), `signature-smoke` („Gespeicherte Unterschrift löschen …“).

## 4. Gespeicherte PDFs und gemerkte Unterschrift liegen unverschlüsselt im Browser

„Zuletzt bearbeitet“ speichert jedes geöffnete PDF mit seinem Bearbeitungsstand automatisch in IndexedDB, auch ein passwortgeschütztes Original nach dem Entsperren. Wer Zugang zu diesem Browserprofil hat, kann es lesen. Die Unterschrift wird nur mit Häkchen gemerkt.

- **Hinweis:** Die Liste sagt „Diese Liste liegt nur in diesem Browser.“, PRODUCT.md nennt beides unverschlüsselt.
- **Regel für Änderungen:** Was zusätzlich dauerhaft gespeichert wird (andere Daten, länger, an anderem Ort), gehört hierher und braucht den Blick des Nutzers.
- Ein Seitenstand, der nie angezeigt wurde, wird nicht gespeichert, damit der Eintrag sich wieder öffnen lässt (T35.2, `tests/core/persistence/deviceSave.test.ts`).

## 5. Merge nach `main` veröffentlicht sofort

`.github/workflows/deploy-pages.yml` baut bei jedem Push auf `main` und stellt die App auf GitHub Pages online. Es gibt keine Vorschaustufe dazwischen.

- **Absicherung:** Nur der Nutzer mergt; Sessions mergen nicht und schalten kein Auto-Merge ein. Vor dem Merge laufen `npm test`, Lint, Build und `npm run qa:ci`, vor einem Release das volle `npm run qa` mit echten PDFs. Der Workflow prüft die gebaute Seite mit `npm run test:pages`.
