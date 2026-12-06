# T10 — redaction (precise since T26.4, page raster as fallback)

The chosen UI is a redaction tool with a compact action bar. Areas are pending,
not secure, until the user confirms application. Move and four-corner resize are
undoable. White areas create empty **ordinary** textboxes using approximate
PDF.js font family, size, baseline and rotation; no original text is copied into
those boxes. Normal formatting, editing and later PDF text export still apply.

## Precise path (T26.4)

Since T26.4 the confirmation runs a dry run first (`prepareRedaction` in
`src/core/pdf/redactDocument.ts`, state `RedactionRun` in `src/core/redactionRun.ts`):

1. Worker job `redact-compose` (`composeRedaction`): additions that draw into an
   area (measured with the verifier's paint counter on the addition alone) are
   drawn into the page and removed as additions; all others stay editable (R25).
   `removeUnderAreas` then removes text, image pixels, paths and annotations under
   the areas and plans each page `precise` or `raster` with a reason. Overlapping
   areas of one fill paint one union bar; a black and a white area that overlap
   are refused.
2. Main thread, pdf.js: canaries are read under the areas (text that also stands
   outside them is no canary); fallback pages are rendered at 300 dpi as before.
3. Worker job `redact-finish` (`finishRedaction`): fallback pages are written as
   images, the whole file is composed securely, `cleanFonts` empties every glyph
   the file no longer shows (a font that cannot be cleaned stops everything:
   `FontCleanError`, the dialog names font and pages; NeedAppearances fields with
   an embedded font count as such), then `verifyRedaction` runs over the file.
4. pdf.js reads the finished pages again: no text element may reach into an area.
   A page with findings falls back to its image once (`verification-failed`);
   findings after that, or on a page already an image, apply nothing.

Every page then comes from the one new source, because the fonts are cleaned
across the file. Redacted pages keep `redaction: { as, reason, areas, frame }`.
The result is published only while the document is still at the version the
dry run started from; any change lets it expire and the dry run starts again.
The dialog says one sentence for the precise pages and one per fallback reason
(`FALLBACK_SENTENCES`, `redactionPlanLines`). The export check runs the verifier
again on the pages as they are now (`checkAppliedRedactions`, without additions,
only where the page frame still equals the stored one) and names fallback pages
with „Seite n wurde zum Bild“. The panel lists redacted pages as „Genau
geschwärzt“ or „Als Bild geschwärzt“.

The page-raster path below stays the fallback for every page the remover cannot
handle exactly.

## Export boundary

- Render the current affected page, including native values and existing overlays,
  at 300 dpi. Apply outward-rounded opaque masks to the canvas, then encode PNG.
- Write those pixels into a fresh image-only PDF source. Do not copy the affected
  original page's content streams, annotations, widgets or metadata.
- On a fallback page its fields and the additions that reach into an area become
  pixels; since T26.4 other additions stay editable. Other pages retain vector content and visible native
  fields; replacement text is still real text.
- Secure composition prunes unused resources, document/auxiliary metadata,
  navigation/actions and nonvisual form values. It rejects unresolved resources,
  unsupported content syntax (including inline-image parsing), omitted-page
  references and original image/form objects shared with retained pages.
- Preflight the full composition before publishing the atomic undoable change.
  A page above 32 million raster pixels fails rather than silently reducing DPI.
- Keep secure export enabled across extraction, deletion, A4 conversion, save and
  reload, including when the last rasterized page was deleted.

This is **page-scoped**, not an automatic search for every occurrence of private
information. Contents on unredacted pages remain, including other occurrences of
private data. The user must inspect the exported document. Original files,
IndexedDB drafts and local undo history remain confidential and may retain the
original data. Only the checked export should be shared. This implementation has
regression tests and a same-agent code review, not an independent security audit
or a guarantee for arbitrary malformed PDFs. Unsupported structures fail closed.

## Checks

```sh
npm test
npm run lint
npm run build
SMOKE_URL=http://localhost:5220 node scripts/redaction-smoke.mjs
SMOKE_URL=http://localhost:5220 node scripts/redaction-geometry-smoke.mjs
SMOKE_URL=http://localhost:5220 node scripts/precise-redaction-smoke.mjs
```

`redaction-smoke`, `redaction-geometry-smoke` and `compression-smoke` keep the image path: a white
full-page shading under each marked page (`scripts/fixtures/fallback-shading.mjs`)
sends it there. `precise-redaction-smoke` covers R1, R8, R13 (JPEG), R15 and R27:
dialog sentences, apply, export, the exported file read with pdf.js, search after.

The real Chromium checks inspect exports independently with PDF.js and pdf-lib:
text extraction, opaque mask pixels, vector content and native fields on the
other page; normal replacement textbox, all corner grips, moving/cancel, grouped
undo, durable drafts, confirmation and mobile light/dark layout. Literal geometry
checks cover 0/90/180/270 rotation, nonzero crop origin and UserUnit 2, including
replacement text baseline/size/rotation. Core tests exercise unused nested
resources, omitted-page links, nonvisual fields, font metadata, shared images,
subset export and the persisted secure-mode flag.
