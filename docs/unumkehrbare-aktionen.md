# Unumkehrbare Aktionen

Was hier steht, lässt sich in der App nicht mit „Rückgängig“ zurücknehmen: Es verlässt das Gerät, löscht Daten oder liegt dauerhaft im Browser. Jede Aktion nennt ihre Absicherung.

**Regel:** Eine Änderung an einer dieser Aktionen, an ihrer Absicherung oder an dieser Liste bekommt einen Test (Vitest oder Smoke) und den Blick des Nutzers, bevor sie live geht. Live heißt hier: Merge nach `main` (Punkt 5). Eine neue unumkehrbare Aktion kommt mit ihrer Absicherung in diese Liste.

## 1. Export einer geschwärzten PDF

Die Datei verlässt den Browser. Was unter einem Bereich übrig bleibt, ist danach öffentlich.

- **Gegenprüfung:** Sie prüft die fertige Datei unabhängig. Bleibt unter einem Bereich etwas übrig, wird nicht angewendet (ADR-005, `src/core/redaction/`).
- **Export-Freigabe:** Erst nach der Gegenprüfung darf die Datei hinaus. Rückfall aufs Bild, Anschnitt und Reste muss man vorher bestätigen (`src/core/exportClearance.ts`). Der Export-Dialog fragt das selbst, nicht nur über gesperrte Knöpfe (`mayStart`, T35.3).
- **Tests:** `tests/core/exportClearance.test.ts`, `redactionVerify`, `redactionLeftovers`, `redactionRemove*`, `redactionFont*`, `redaction-export`, `redactionApply`, `pendingRedactions` (auch: eine Reparatur schreibt nie in ein anderes Dokument, T35.2). `initials` (T39.12: von „Mustermann“ bleibt im Export nur „M“, die gewollte Grenze ist kein Anschnitt, gezogene Bereiche mitten im Wort warnen weiter). Smokes: `redaction-smoke`, `precise-redaction-smoke`, `redaction-geometry-smoke`, `sensitive-redaction-smoke`.

## 1a. Teilen statt Herunterladen (T39.7)

Die Datei geht über das Teilen-Menü des Browsers direkt an eine andere App (Mail, Messenger, Cloud). Was diese App damit tut, liegt nicht mehr bei uns.

- **Absicherung:** Teilen hat keinen eigenen Weg an der Export-Freigabe vorbei: Herunterladen, Teilen und Enter fragen dasselbe Tor (`requestStart` in `src/core/exportFlow.ts`), die Arbeit beginnt hinter derselben Sperre (`exportGate` in `src/core/exportClearance.ts`: vorgemerkte Schwärzungen, geänderter Stand), verschlüsselt wird wie beim Herunterladen (`deliverExport`, `src/core/exportDelivery.ts`). Vorgemerkte Schwärzungen sperren „Exportieren“ ohnehin. Ein geschlossenes Teilen-Menü ist kein Fehler; die Datei bleibt im Dialog bereit.
- **Tests:** `tests/core/exportDelivery.test.ts` („every way gets the same answer from the one gate“, „pending redactions never get out by sharing“, „a share encrypts exactly like a download“, „closing the share sheet is no failure“). Smoke: `share-smoke` (nachgebildetes `navigator.share`: Schwärzungen sperren, offener Prüfpunkt und fehlendes Passwort halten auf, geteilt wird der verschlüsselte Export).

## 1b. Formulare reduzieren und Angaben zur Datei entfernen (T39.9)

Die exportierte Datei hat danach keine ausfüllbaren Felder bzw. keine Angaben zur Datei mehr. Das Original und „Zuletzt bearbeitet“ bleiben, wie sie sind; der Export lässt sich ohne die Schalter wiederholen.

- **Absicherung:** Beide Schalter sind beim Öffnen des Dialogs aus und gelten für jede Ausgabe dieses Exports (auch verkleinert, geteilt, verschlüsselt), weil sie vor jedem Größenschritt laufen (`src/core/pdf/exportCleanup.ts`, `runExport`). Die Prüfung vor dem Export nennt beides und was bleibt (`src/core/exportChoices.ts`). Versteckte Felder hinterlassen nichts auf der Seite.
- **Tests:** `tests/core/exportCleanup.test.ts` („the exported file has no fields after reducing, and the values are visible page content“, „a hidden field leaves no trace on the page“, „none of the removed information is left in the exported file“, „the check names both choices“).

## 1c. Seiten als Bilder (T39.11)

Die Seiten verlassen den Browser als PNG oder JPG (mehrere als ZIP). Was auf einem Bild steht, lässt sich nicht mehr nachträglich entfernen, nur übermalen.

- **Absicherung:** Die Bilder entstehen aus der Export-PDF, nach derselben Freigabe wie der PDF-Export (`requestStart`, `exportGate`, Prüfpunkte); vorgemerkte Schwärzungen sperren „Exportieren“, und `pageImagesOf` (`src/core/pageImages.ts`) lehnt sie selbst noch einmal ab, bevor exportiert oder gerendert wird. Ohne Folie fehlen nur die Seitenobjekte; angewendete Schwärzungen sind Seiteninhalt und bleiben.
- **Tests:** `tests/core/pageImages.test.ts` („pending redactions are never exported as a mere box over readable text“, „all pages: one picture per page in a ZIP …“, „with or without the foil …“). Smoke: `page-images-smoke` (Schwärzung sperrt, angewendete Schwärzung schwarz im Bild, ZIP mit PNG in Seitengröße, einzelne Seite als JPG).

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

## 6. Export einer PDF mit geändertem Text

Die Datei verlässt den Browser, und der alte Text ist danach nicht mehr in ihr. Eine Seite, deren Text mit „Text ändern“ korrigiert wurde, wird beim Export in ihre Ursprungsdatei zurückgesetzt (`transplantRevisions`, `src/core/pdf/revisedContent.ts`): Ihr Inhaltsstrom und ihre Ressourcen kommen aus der Korrektur, der alte Inhaltsstrom wird aus der Datei entfernt, sobald keine andere Seite ihn mehr zeigt. Formular, Feldwerte, Gliederung und Tags bleiben die der Ursprungsdatei. Auch wenn keine Seite umgebaut wurde, wird die Datei deshalb neu gespeichert statt unverändert weitergegeben.

- **Absicherung:** Entfernt wird nur, was vom Trailer aus nicht mehr erreichbar ist; Inhalte, die eine andere Seite teilt (gemeinsames `/Contents`-Array oder gemeinsamer Stream), bleiben. Kommt dieselbe Ursprungsseite im Export auch in einem anderen Stand vor (ungeänderte Kopie), bleibt die Korrektur eine eigene Datei und beide Stände bleiben erhalten. Die Ursprungsquelle einer korrigierten eingefügten PDF wird im Entwurf mitgespeichert (`revisionOf`), damit der Export sie nach dem Neuladen noch findet.
- **Tests:** `tests/core/sourceTextForms.test.ts` („a corrected page keeps the document as it was: new text in, old text out, no second copy“, „when pages are rebuilt (order changed) the corrected page still shares its form with the rest“, „after a correction the fields keep the values entered before it, in the editor and in the export“, „a corrected page that is also kept uncorrected as a copy keeps both states“), `tests/core/revisedContent.test.ts` („a correction keeps the content another page shares with it (array|stream), in the kept tree / when pages are rebuilt“), `tests/core/persistence/drafts.test.ts` („the source corrected pages stem from survives saving, even when no page shows it any more (T38)“).
