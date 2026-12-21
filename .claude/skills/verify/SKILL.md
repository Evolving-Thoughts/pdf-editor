---
name: verify
description: Prüft eine Änderung am pdf-editor so, dass „fertig“ belegt statt behauptet ist – Unit-Tests, Lint, Build, die Browser-Smokes (`npm run qa:ci` oder einzelne `e2e/*.spec.mjs`) und Durchklicken der App bei 1280 und 375 px mit eigenen Test-PDFs. Verwende diesen Skill vor jedem Commit und jedem PR im pdf-editor, wenn jemand „prüfen“, „verifizieren“, „testen“, „qa“, „smoke“, „durchklicken“ oder „läuft das?“ sagt, wenn ein Smoke fehlschlägt das Playwright-Chromium nicht startet („spawn UNKNOWN“) oder WebKit fehlt, und wenn die App für einen Screenshot oder eine Vorführung gestartet werden soll – auch wenn das Wort „verify“ nicht fällt.
---

# Verify: pdf-editor prüfen

Die App ist clientseitig (React, TypeScript, Vite, PDF.js, pdf-lib). Was ein Nutzer sieht, entsteht im Browser; Unit-Tests allein zeigen nicht, dass Fokus, Leisten, Export und Handy-Layout stimmen. Deshalb hat eine Prüfung drei Stufen. Lege vor dem Start fest, welche Abläufe die Änderung berührt, damit am Ende klar ist, was „fertig“ heißt.

| Stufe | Wann | Dauer |
|---|---|---|
| 1. `npm test`, `npm run lint`, `npm run build` | immer | ~1 min (Tests ~30 s, Lint ~25 s, Build ~10 s) |
| 2. Smokes: einzelne passende, vor Commit/PR `npm run qa:ci` | immer | einzeln ~1 min, alle ~8–11 min |
| 3. Durchklicken bei 1280 und 375 px | jede sichtbare Änderung | 10–30 min |

## Vorbereitung (einmal pro Arbeitskopie)

```powershell
npm ci
node scripts/make-fixtures.mjs
node .claude/skills/verify/scripts/make-verify-pdfs.mjs
```

- `make-fixtures.mjs` schreibt `tests/fixtures/zweiseitig.pdf` und `zwei-teilmengen.pdf`. Einige Smokes laden `zweiseitig.pdf` von dort; `qa:ci` erzeugt sie neu, und vor jedem `playwright test` legt `e2e/global-setup.mjs` sie an, wenn eine fehlt.
- `make-verify-pdfs.mjs` schreibt die PDFs zum Durchklicken nach `qa-artifacts/verify/`: `mietvertrag-3-seiten.pdf` (drei Seiten Vertragstext mit Namen und IBAN, zwei Absätze knapp untereinander für „Nachrücken“) und `formular.pdf` (Textfeld `name` und Kontrollkästchen `newsletter`) und `bild.png` (160 × 80 px, für „Bild einfügen“).
- Die übrigen Smokes bauen ihre PDFs selbst im Speicher mit pdf-lib (`PDFDocument.create()` am Anfang des Skripts). Wer einen Fehler mit genau diesem PDF nachstellen will, kopiert diesen Block.
- Beide Ordner sind in `.gitignore`; nichts davon wird committet.

## Stufe 1: Tests, Lint, Build

```powershell
npm test
npm run lint
npm run build
```

Alle drei müssen sauber sein. Typecheck allein: `npx tsc -b`. Die Befehle stehen auch in `CLAUDE.md`.

## Stufe 2: Smokes

Die Smokes sind Specs unter Playwright Test (`e2e/*.spec.mjs`), die gegen den Dev-Server oder die Build-Vorschau klicken; beide startet `playwright.config.ts` selbst. Auf Windows startet das Playwright-Chromium nicht („spawn UNKNOWN“ oder „Permission denied“). Nimm Edge, das immer da ist:

```powershell
$env:CHROMIUM_PATH = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
npm run qa:ci
```

- `qa:ci` führt in dieser Reihenfolge aus: Runner-Selbsttest, Fixtures, `npm test`, `lint` + `build`, dann `playwright test` (Projekte `dev`, `build`, `webkit`; Dev-Server und Vorschau auf dem Portpaar der Arbeitskopie aus `e2e/ports.mjs`) und zuletzt `export-worker` allein (Projekt `solo`). Ergebnis in der letzten Zeile: `QA total … s: N PASS, 0 FAIL, 2 NOT_RUN`. Die zwei NOT_RUN (echte PDFs: `real-fixture-hashes`, `mvp-real`) sind in `qa:ci` gewollt.
- Screenshots und Exporte je Test liegen unter `qa-artifacts/<spec>/`, die Übersicht in `qa-artifacts/results.json`, die Ausgabe in `qa-artifacts/playwright-results.log`. Bei einem FAIL zuerst die Fehlermeldung, dann den Trace lesen: `npx playwright show-trace qa-artifacts/test-results/<test>/trace.zip`.
- Jede Arbeitskopie hat ihr eigenes Portpaar (`node -e "import('./e2e/ports.mjs').then(m=>console.log(m.smokePorts()))"` zeigt es). Zwei `qa:ci` in derselben Arbeitskopie stören sich weiter („port … is already used“); `$env:QA_PORT` gibt dem zweiten ein anderes Paar.
- Während `qa:ci` läuft, keine Dateien unter `src/` ändern: Vite lädt sonst neu, und Smokes scheitern ohne Fehler im Code. Wer parallel weiterarbeiten will, lässt `qa:ci` in einer zweiten Arbeitskopie mit eigenem `npm ci` laufen (kein Junction auf `node_modules`, das bricht Vitest-Pfade zu `@fontsource`).
- Läuft es lange im Vordergrund, im Hintergrund starten und auf die Meldung warten, nicht pollen.

**WebKit:** `qa` und `qa:ci` enthalten das Projekt `webkit`: `clipboard.spec.mjs` noch einmal in Playwrights WebKit (`browserName === 'webkit'`, 6–30 s). `webkitPath()` in `e2e/browser-paths.mjs` nimmt `WEBKIT_PATH`, sonst Playwrights eigenen Build, sonst den neuesten unter `%LOCALAPPDATA%\ms-playwright\webkit-*`. Fehlt WebKit ganz, scheitert dieser Test beim Start des Browsers; dann `npx playwright install webkit` oder `$env:WEBKIT_PATH` auf eine vorhandene `Playwright.exe` setzen, nicht den Schritt als erledigt melden. Playwright-WebKit unter Windows ist nicht Safari: Es löst Kopieren und Einfügen anders aus als Safari auf Mac oder iPhone, und sein Windows-Build verliert, was in die Zwischenablage geschrieben wird. Echtes Safari bleibt darum im Bericht „nicht geprüft“.

**Eine einzelne Spec** laufen lassen (Playwright startet die Server; für das Projekt `build` vorher `npm run build`):

```powershell
$env:CHROMIUM_PATH = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
npx playwright test e2e/comments-touch.spec.mjs
```

Gegen einen eigenen Server (Stufe 3) mit `$env:SMOKE_URL = "http://127.0.0.1:5181"`. Jeder Test schreibt nach `qa-artifacts/<spec>/`. Welche Spec zu welchem Bereich gehört, verrät meist der Name (`pages-*`, `source-text-*`, `redaction-*`, `comment*`, `phone-*`, `touch-targets`); die volle Liste zeigt `npx playwright test --list`.

**Wackelige Smokes** nie mit Wiederholen oder Warten grün machen. Einen Smoke, der einmal scheitert, allein 3× laufen lassen und unter Last (`$env:QA_WORKERS = "5"`); die Ursache suchen und in den PR-Notizen festhalten. Wackelt ein Fokus („Feld hat keinen Fokus“), den Ablauf aufzeichnen statt zu raten: ein Init-Skript, das `pointerdown`, `click`, `dblclick`, `focusin` und `focusout` mit `document.activeElement` mitschreibt und bei `HTMLElement.prototype.focus` den Stack festhält, zeigt, wer den Fokus nimmt. So fand T37 die Fokus-Anfrage nach einem geschlossenen Dialog, die einem Doppelklick zuvorkam. Einen Smoke, der so ein Rennen sicher nachstellt, baut man mit angehaltenen Frames, Workern oder Reacts Scheduler statt mit Wartezeit (Vorbild: `e2e/focus-request.spec.mjs`, `e2e/open-early.spec.mjs`, Schritte 13–14 in `e2e/clipboard.spec.mjs`). Setzt ein Smoke den Fokus per Skript (`.focus()`), ist das keine Taste einer Person: erst warten, bis der Fokus der App angekommen ist. Bleibt ein Smoke nach dem Öffnen auf dem Startbildschirm, wurde die Datei vor Reacts Effekten gewählt; seit T37 überlebt das Öffnen den Strict-Mode-Neuaufbau im Dev-Server. Bekannt: Der Textanalyse-Worker meldet im Dev-Server selten `onerror` (Log-Zeile „worker failure: …“); der Pool verwirft ihn, das ist kein FAIL.

## Stufe 3: Starten und durchklicken

**Starten:** `.claude/launch.json` enthält die Konfiguration `pdf-editor` (`npm run dev` auf `127.0.0.1:5181`, fester Port). In der Claude-App mit `preview_start` und `name: "pdf-editor"` starten; die Browser-Pane öffnet `http://127.0.0.1:5181`. Ohne die App: `npm run dev -- --host 127.0.0.1 --port 5181 --strictPort`. `predev` kopiert vorher die PDF.js- und OCR-Dateien nach `public/`.

**Eine PDF oder ein Bild in der Browser-Pane laden:** Die Pane hat keinen Datei-Dialog, den man bedienen kann. Vite liefert aber jede Datei der Arbeitskopie aus. Nach jedem Neuladen diese Helfer einmal per `javascript_tool` anlegen:

```js
window.__load = async (path, accept) => {
  const bytes = await (await fetch(path)).arrayBuffer()
  const name = path.split('/').pop()
  const type = name.endsWith('.png') ? 'image/png' : 'application/pdf'
  const input = document.querySelector(`input[accept="${accept}"]`)
  const transfer = new DataTransfer()
  transfer.items.add(new File([bytes], name, { type }))
  input.files = transfer.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
}
window.__focus = () => { const a = document.activeElement; return [a.tagName, a.className, a.getAttribute('aria-label')] }
window.__clip = async (type, { text, files = [], keep } = {}) => {
  const data = keep ?? new DataTransfer()
  if (text) data.setData('text/plain', text)
  for (const path of files) {
    const bytes = await (await fetch(path)).arrayBuffer(), name = path.split('/').pop()
    data.items.add(new File([bytes], name, { type: name.endsWith('.png') ? 'image/png' : 'application/pdf' }))
  }
  const event = new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true })
  ;(document.activeElement ?? document.body).dispatchEvent(event)
  window.__lastClip = data
  return { taken: event.defaultPrevented, types: [...data.types] }
}
window.__dl = () => [...document.querySelectorAll('button')].filter(b => /herunterladen/i.test(b.textContent)).map(b => [b.textContent.trim(), b.disabled || b.getAttribute('aria-disabled') === 'true'])
```

- PDF: `await __load('/qa-artifacts/verify/mietvertrag-3-seiten.pdf', 'application/pdf')`
- Bild (nachdem das Werkzeug „Bild“ gewählt ist): `await __load('/qa-artifacts/verify/bild.png', 'image/png,image/jpeg')`
- Fokus prüfen: `__focus()`. Download-Knopf gesperrt? `__dl()`. Am Handy ist der Export-Knopf bei offener Seitenverwaltung nur `aria-disabled`, nicht `disabled`; beim Prüfen beides ansehen.
- Zwischenablage: Echte Tasten Strg+C/X/V lösen in der Pane nichts aus; echte Tasten prüft `e2e/clipboard.spec.mjs`. Stattdessen `__clip` an das Element mit Fokus schicken: `await __clip('paste', { text: '…' })`, `{ files: ['/qa-artifacts/verify/bild.png'] }` oder `formular.pdf`. Kopieren: `await __clip('copy')`, dann `await __clip('paste', { keep: __lastClip })`. `taken: true` heißt, die App hat es übernommen; in einem Eingabefeld muss es `false` sein (der Browser fügt bei einem künstlichen Ereignis nichts ein, das ist kein Fund).
- Positionen ablesen statt schätzen: `style.left`/`style.top` eines Objekts vor und nach dem Ziehen vergleichen, `getBoundingClientRect()` für Abstände (Pins, Leisten).

Das ist nur das Laden der Testdaten und das Ablesen; bedient wird mit Klicks und Tasten wie von einem Menschen.

**Klicken in der Pane:** Die Screenshot-Koordinaten sind skaliert (1280 px Fenster → 800 px Bild, Faktor 1,6; 375 px → 563 px, Faktor 1,5). Daneben klicken ist der häufigste Fehler. Knöpfe daher über `find` suchen und per `ref` klicken. Für Stellen auf der Seite die Position per `getBoundingClientRect()` holen und durch den Faktor teilen. Ziehen mit `left_click_drag` in Bild-Koordinaten.

**Herunterladen nicht in der Pane:** Ein Download legt eine Datei auf dem Rechner ab und braucht die ausdrückliche Zustimmung des Nutzers. Ohne sie im Export-Dialog nur die Zustände prüfen (Dateiname, Hinweise, Knopf gesperrt oder frei) und abbrechen; den Inhalt der exportierten Datei prüfen die Smokes (`e2e/acroform.spec.mjs`, `e2e/export-worker.spec.mjs`, `e2e/textbox-export-position.spec.mjs`).

**Breiten:** 1280 px über `resize_window` mit `width: 1280, height: 800`; Handy über `preset: "mobile"` (375 × 812, Touch) und danach neu laden. Am Ende `preset: "desktop"` und den Server mit `preview_stop` beenden. Die App spricht die Sprache des Browsers. Die Smokes erzwingen Deutsch, die Pane startet oft auf Englisch: dann zuerst oben auf „Deutsch“ klicken, sonst passen die Begriffe der Klickliste nicht.

**Was durchgeklickt wird:** steht in [references/durchklicken.md](references/durchklicken.md). Den Kernablauf immer, dazu die Abschnitte, deren Bereich die Änderung berührt, bei beiden Breiten. Nach jedem Ablauf Screenshot und Konsole auf Fehler prüfen (`read_console_messages` mit `onlyErrors: true`). Bekannt, kein neuer Fund: React meldet in der Seitenverwaltung „<button> cannot contain a nested <button>“ (Kommentar-Nadeln in den Miniaturen).

## Bericht

Am Ende zeigen statt behaupten, etwa so:

```
Stufe 1: npm test 2319/2319 grün (163 Dateien), lint sauber, build sauber
Stufe 2: qa:ci 77 PASS, 0 FAIL, 3 NOT_RUN (echte PDFs; 80 Schritte inkl. clipboard im Projekt webkit), 459 s auf 3 Workern
Stufe 3: durchgeklickt bei 1280 und 375 px: Kernablauf, Seitenobjekte, Export (Screenshots: …)
Funde: … / keine
Nicht geprüft: … (z. B. echtes Safari auf Mac/iPhone, Acrobat, echte PDFs)
```

Echte PDFs (`npm run qa` ohne `--synthetic-only`, braucht `npm run fixtures:real`) und die Anzeige der Exporte in Acrobat oder macOS Vorschau prüft dieser Skill nicht; das gehört bei Bedarf als „nicht geprüft“ in den Bericht.

## Unumkehrbares

Berührt die Änderung etwas aus `docs/unumkehrbare-aktionen.md` (Export, Löschen aus „Zuletzt bearbeitet“, unverschlüsselt Gespeichertes, Schwärzen, Merge nach `main`), im Bericht den Test nennen, der es abdeckt, und den Nutzer ausdrücklich draufschauen lassen. Nicht nach `main` mergen: Das veröffentlicht sofort auf GitHub Pages.

## Wenn etwas hakt

Hakt ein Schritt dieses Skills selbst (Befehl geändert, Port belegt, Begriff in der Oberfläche umbenannt), den Skill verbessern statt drumherum zu arbeiten. Ein Ablauf, der einmal von Hand geprüft ist, wird als Smoke festgehalten, damit er nicht still kaputtgeht.
