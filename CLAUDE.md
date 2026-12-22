# pdf-editor

PDFs im Browser ausfüllen, unterschreiben, kommentieren, schwärzen und ihren Text ändern, lokal auf dem Gerät. React, TypeScript, Vite, PDF.js, pdf-lib.

## Befehle

```powershell
npm ci                 # Installieren
npm test               # Vitest, ~30 s
npx vitest run tests/core/<datei>.test.ts   # gezielt
npx tsc -b             # Typecheck
npm run lint
npm run build
npm run dev -- --host 127.0.0.1 --port 5181 --strictPort
npm run qa:ci          # Tests, Lint, Build und alle Smokes (~13 min)
npm run qa:ci -- --smokes redaction,export   # nur Build und die Specs mit diesen Wörtern im Dateinamen
npm run qa             # dazu echte PDFs (vorher npm run fixtures:real)
npx playwright test e2e/<name>.spec.mjs --project=dev   # eine Spec (build: vorher npm run build)
npx playwright test e2e/draft-one-tab.spec.mjs --project=firefox   # Tab-Sperre in Firefox (vorher npx playwright install firefox; nicht in qa)
npx playwright show-trace qa-artifacts/test-results/<test>/trace.zip   # Trace eines fehlgeschlagenen Tests (lokal nur mit $env:QA_TRACE = "1", in der CI immer)
```

Die Smokes sind Specs unter Playwright Test (`e2e/*.spec.mjs`, `playwright.config.ts`, Fixture `launchBrowser` in `e2e/smoke-fixtures.mjs`). Unter Windows nehmen sie Edge, wenn es am Standardort liegt; sonst `$env:CHROMIUM_PATH` setzen. Playwright startet selbst den Dev-Server und die Vorschau von `dist/`, auf einem Portpaar, das jede Arbeitskopie aus ihrem Ordner bekommt (`e2e/ports.mjs`, 20000–39999; `$env:QA_PORT` setzt es von Hand), so dass parallele Läufe in verschiedenen Worktrees sich nicht stören; `$env:SMOKE_URL` schickt stattdessen alle Projekte an einen eigenen Server. Projekte: `build` für die Specs ohne Marker, `dev` für die mit `// qa: dev-server` in der ersten Zeile (Pflicht, sobald eine Spec Dev-Testhaken, `/src`- oder `/node_modules`-Pfade oder `page.route` nutzt; sonst bricht die Konfiguration ab), `webkit` (clipboard, draft-one-tab und group-webkit noch einmal in WebKit), `firefox` (draft-one-tab, nur auf Abruf), `solo` (export-worker, `qa` lässt es allein laufen). Fehlende PDFs unter `tests/fixtures/` legt `e2e/global-setup.mjs` an. Jeder Test schreibt nach `qa-artifacts/<spec>/` (`SMOKE_ARTIFACT_DIR`). `$env:SMOKE_COVERAGE = "1"` schreibt dort die abgedeckten Zeilen und die getroffenen CSS-Selektoren nach `coverage/` (nur Chromium; nie getroffene: `node scripts/css-usage.mjs`). Prüfen und Durchklicken: Skill `verify`. `npm run test:pages` prüft den Build für GitHub Pages (`playwright.pages.config.ts`).

## Was man nicht aus dem Code liest

- Begriffe: `CONTEXT.md`. Entscheidungen: `docs/adr/` (Kern ohne Framework, Befehlsstapel, Schwärzen entfernt Inhalte, Entwürfe außerhalb des Stapels, nur verschlüsselt im Browser, Deutsch als Referenz der Sprachen, entschiedenes Verhalten). Noch offen: `docs/offene-punkte.md`.
- **Unumkehrbare Aktionen** (Export, Löschen, unverschlüsselte Daten im Browser, Merge nach `main`): `docs/unumkehrbare-aktionen.md`. Änderungen daran brauchen einen Test und den Blick des Nutzers.
- Ein Merge nach `main` veröffentlicht sofort auf GitHub Pages. Nicht mergen.
- `src/core/redaction/*` nur mit ausdrücklichem Auftrag ändern.
- Testhaken nur im Dev-Server: `window.__throwIn = ({ main, overlays }) => boolean` lässt die Anzeige beim Zeichnen werfen, solange es `true` ergibt (Seite nach einem Darstellungsfehler, `e2e/display-error.spec.mjs`). `window.__failPageBuilds = n` lässt die nächsten n PDF-Ladevorgänge scheitern, also Seitenaufbauten, aber auch das Öffnen (`src/ui/devHooks.ts`). Erst nach dem Öffnen setzen.
