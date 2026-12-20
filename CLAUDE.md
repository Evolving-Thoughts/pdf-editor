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
npm run qa:ci          # Tests, Lint, Build und alle Smokes (~8 min)
npm run qa             # dazu echte PDFs (vorher npm run fixtures:real)
```

Smokes brauchen unter Windows Edge: `$env:CHROMIUM_PATH = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"`. Einzelner Smoke gegen den Dev-Server: `$env:SMOKE_URL = "http://127.0.0.1:5181"; node scripts/<name>-smoke.mjs`. Prüfen und Durchklicken: Skill `verify`. `npm run qa:ci` schickt Smokes gegen den Build, nur die mit Dev-Testhaken, `/src`- oder `/node_modules`-Pfaden oder `page.route` gegen den Dev-Server. `$env:SMOKE_COVERAGE = "1"` schreibt je Smoke die abgedeckten Zeilen nach `<Artefakte>/coverage/` (nur Chromium).

## Was man nicht aus dem Code liest

- Begriffe: `CONTEXT.md`. Entscheidungen: `docs/adr/` (Kern ohne Framework, Befehlsstapel, Schwärzen entfernt Inhalte, Entwürfe außerhalb des Stapels).
- **Unumkehrbare Aktionen** (Export, Löschen, unverschlüsselte Daten im Browser, Merge nach `main`): `docs/unumkehrbare-aktionen.md`. Änderungen daran brauchen einen Test und den Blick des Nutzers.
- Ein Merge nach `main` veröffentlicht sofort auf GitHub Pages. Nicht mergen.
- `src/core/redaction/*` nur mit ausdrücklichem Auftrag ändern.
- Testhaken nur im Dev-Server: `window.__failPageBuilds = n` lässt die nächsten n PDF-Ladevorgänge scheitern, also Seitenaufbauten, aber auch das Öffnen (`src/ui/devHooks.ts`). Erst nach dem Öffnen setzen.
