# T16 — bounded original-text corrections (DE/EN)

Base: `origin/main` at `efccee4215164444de248e2d1a119b79484fb5e3`.
Branch: `feat/t16-source-text-corrections`.

## User workflow (inline editor)

Open **Textkorrektur** (accessible name: **Originaltext korrigieren**). The page
is rendered with PDF.js; every proved paragraph has a solid outline, text that
can only be corrected as a single fragment a dashed one, and unproved text is
dimmed (click for the reason).

- **Click into a paragraph** and the caret lands at the click point; a mouse
  drag inside one paragraph opens it with that range selected; Tab + Enter opens
  it with the caret at the end. The original lines are masked with the page
  background sampled from the canvas, and the live layout is drawn **in place**
  with the font's own glyph outlines (SVG paths from the embedded program; a
  CSS family with the exact PDF advances for unembedded standard fonts).
- A hidden textarea carries typing, IME, clipboard and undo of the browser;
  caret and selection are drawn on the page. Arrow keys, Shift selection,
  Home/End and Up/Down follow the visual lines. Enter inserts no hard break,
  Ctrl/Cmd+Enter and Esc leave the paragraph (and check it).
- The **fit display** updates on every keystroke: `Passt · 3 → 4 Zeilen`, or a
  concrete reason (no free space below, page/clip edge, neighbour content, text
  under a link/highlight would move, a character missing from the original font —
  drawn as a red placeholder — or an unsupported character). Lines that do not
  fit are cut off at a dashed amber edge: faded and hatched over a page-coloured
  cover, never printed over the next paragraph (T22.3).
- **Several paragraphs at once:** clicking another paragraph leaves the
  current one (checked when it fits). Open drafts stay drawn in place with a
  green outline and a label beside them („Offen · …“, „Geändert · wird geprüft …“;
  click to continue). The foil panel lists them as their own group „Offen · nicht
  im Export“ with a button to discard one; **Alle Änderungen verwerfen** drops all.
  No discard prompt appears when switching paragraphs.
- **Editor frame (T22.3):** Text ändern runs in the normal editor frame: the page
  rail (pages with open changes marked „offen“) and the bar's zoom; the page is
  rendered at the editor's zoom in a scroller with the same padding as `.pages`,
  so „Breite“ and the phone fit work alike. One heading „Text ändern“, one
  sentence, „Mehr dazu“ for the rest. The panel still shows one page at a time
  with its own preview rendering and worker candidate; the frame talks to it
  through `SourceControls` (finish, showPage, openDraft, discard). Esc leaves the
  paragraph (it is checked), a second Esc ends Text ändern like the finish button.
  Strg+F, the search button, a tool or the bar button end it the same way
  (checks first, asks before dropping open changes). The export dialog names open
  changes as not exported.
- **Automatic check (T21.7):** leaving a paragraph (Esc, another paragraph, a
  page switch, a draft from the list, „Text ändern beenden“) checks a change
  that fits in a copy of the real PDF (`previewPageSources`, one paragraph),
  renders the result page and applies it as one undoable command
  (`sourceRevisions`). The paragraph shows „Geprüft · passt“, the foil lists
  „Originaltext geändert“. Checks run one at a time in the order paragraphs were
  left; each carries a run token and the text it checked, and a result for older
  text, another run or changed page bytes is never applied (`paragraphFlow.ts`).
  A change that does not fit, or that the worker refuses, stays an open draft
  with its reason (list and foil: „offen“). Closing with open drafts asks with
  the app's own dialog. Drafts are keyed by page id + paragraph identity
  (original text + first-line origin), so they survive changes of other
  paragraphs on the page.
- **Room and ways out:** an open paragraph shows „Noch etwa N Zeilen Platz · ca.
  M Zeichen“ (`textRoom.ts`). A text that does not fit gets the core sentence
  and the ways out: **Etwas enger setzen** (character spacing, at most 5 %,
  preview first, `tighten.ts`), **Absätze darunter nachrücken** (only with room
  at the bottom of this page; preview of what moves, `pushDown.ts`), **Als
  Textfeld darüberlegen** (textbox plus a page-coloured cover in one command; the
  old text stays underneath, `coverBox.ts`) and **Kürzer formulieren**. A chosen
  way travels with the check (`EditWay` in `mixedPdf.ts`); the worker verifies
  it. A page that cannot be changed says why and offers the text tool instead.
- **Edits lock paragraphs, not pages (T23.2):** a paragraph or fragment that an
  edit or a pending redaction touches cannot be opened; it shows a lock and,
  on click, the reason with the text tool as a way out (`paragraphLocks.ts`).
  Edits are obstacles for the room below other paragraphs and for pushing
  them down; `sourceRevisions` gets the touched area (old and new paragraph
  from the analysis of the result, moved paragraphs) and refuses if an edit
  lies on it. The page rail and the bar button name locks before the mode.
- **Missing characters (T21.8):** a character the paragraph's font subset
  lacks is looked for in other subsets of the same typeface in the page's
  source PDF: same name without the six-letter subset tag and identical
  outlines and widths of every shared glyph (`sameFont.ts`). Only resources
  whose declared name matches are read (at most 48), per document cached in
  the worker; nothing is searched when a document opens. The inline editor asks
  the worker (`findGlyphSources`, search state `glyphSearch.ts`) and draws the
  lent glyph from its outline; the check finds the same subset on its own and
  adds it to this page only, as an extra font resource (copy of the page's
  resources). The re-analysis proves the new show like any other. Not found:
  the honest reason, and a plain stand-in the font has as a one-click
  suggestion (ß → ss, „“ → ", – → -, `substitute.ts`); no stand-in, no button.
  Pages from another inserted PDF are a different source and are not searched.
- **Undo before checking:** typing is grouped per word (new step at a space, a
  pause > 1 s or a paragraph switch; `draftHistory.ts`). The toolbar
  **Rückgängig/Wiederholen** and Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z step through the
  unchecked drafts first (including discarding); the document history is used
  again once nothing is pending. Steps of an applied paragraph are dropped from
  the draft history (`compactHistory`).

The live layout runs the same code as the worker (`layoutEdit` in
`mixedBlocks.ts`, free-space rules in `space.ts`) on a serialized block model
(`editModel.ts`), so the display and the check agree: on 284 edits across the
local corpus (Chrome, Ghostscript, LibreOffice, ReportLab, a Spring/HTML-renderer
book PDF, a Thymeleaf course PDF) the fit display and the worker decided
identically in every case. Only the worker's verified candidate can be applied.

Fragments without a proved paragraph (and PDFs handled only by the older
single-stream adapter) keep the side-panel textarea; a multi-line paragraph of
that older adapter still needs its explicit reflow confirmation.

**Opening page:** the text correction and the page manager open at the page
shown in the normal view; leaving them returns the normal view to the page last
shown there. While the correction is open its toolbar button reads **Zur
Dokumentbearbeitung**.

**Pages and speed:** the left panel shows page thumbnails (as in the page
manager, lazily rendered; a horizontal strip on narrow screens) below the
controls instead of a page dropdown. Pages render offscreen and the canvas is
swapped in; rendered pages (LRU 5), PDF.js document handles per buffer (LRU 6)
and successful analyses per buffer/page are cached, neighbour pages are
pre-rendered and pre-analyzed, and up to two idle workers are kept warm. On the
supplied Thymeleaf course PDF a page switch dropped from ~1–1.25 s to 5–50 ms
(dev server; ~10 ms in the production build); the analysis no longer clones the
paragraph model once per run (~2 MB less per page of the Spring book).

Apply changes only the selected page's source revision; copies of that page,
page geometry and unrelated state stay as before. Revisions persist through the
IndexedDB source store and normal export. Checking, comparing, cancelling and
rejections never modify the document or draft.

## Supported producers and content

- **Word** (fragment per word group, clipped BT/ET, absolute Tm), **LibreOffice**
  (tagged, one MCID per line; the structure element joins the lines), **Chrome /
  Skia**, **Ghostscript** (CFF), **ReportLab** (Type1, TrueType, justified text),
  **HTML renderers** such as the Spring book PDF (scaled page matrix, one Tj per
  character, pixel line grid, ActualText for ligatures and no-break spaces).
- Fonts: standard 14 WinAnsi, embedded TrueType/CIDFontType2 (Identity-H),
  one-byte TrueType, Type1 (PFB/PFA programs) and CFF/CIDFontType0C. Glyph
  widths, codes and Unicode mappings are proved from the program and ToUnicode;
  new characters are only taken from codes the subset actually contains.
- Layout: uniform scaling via CTM/Tm, justified text (natural spacing, then
  re-justified), soft hyphens and line-end word hyphens, first-line indent,
  contour wrap beside images (per-line left edges), TJ kerning of unchanged
  pairs, Tc/Tw, colour, ExtGState transparency, shadings, inline images,
  annotations and unsigned forms on the page.
- Deliberately locked (kept as obstacles, not editable): optional content
  (layers), soft masks, non-rectangular clips, text render modes other than
  fill, patterns, multi-code ActualText spans.
- Out of scope: scans/OCR, Type3, rotated/vertical text, complex scripts, text
  inside Form XObjects, signed or XFA PDFs, symbolic TrueType without Unicode
  meaning, characters outside the embedded subset.

## Guarantees

- Following paragraphs, images, graphics and annotations never move or change:
  after emission the page is re-analyzed and every non-member show (text, font,
  fill, position, advance) and every obstacle must be identical. Only exception:
  „Absätze darunter nachrücken“, chosen by the user after a preview. The
  following paragraphs of the column then move down by the same distance, on this
  page only; the worker checks each moved paragraph glyph for glyph (same text,
  lines and x positions, baselines exactly lower by the shift), and anything
  that cannot move between them refuses.
- Extra lines are only added into proved free space below the block with the
  contextual gap `max(3, min(original gap, leading / 2))` pt, inside MediaBox,
  CropBox, the original clip and any background box (with its margin).
- Existing lines keep origin and baseline; text under a link, highlight or
  underline keeps its exact position (otherwise the edit is refused).
- No shrinking or substitute fonts (a subset of the SAME typeface, proved by
  identical shared outlines, is not a substitute); edits are atomic. Only exception:
  „Etwas enger setzen“ (character spacing at most 5 % of the mean glyph width,
  after a preview and a click).

## Reconstructed source blocks

`mixedBlocks.ts` rebuilds a paragraph from its glyphs in page space. Fragments
join when they share font size, structure element / marked content, paint,
clip, CTM, text-matrix linear part and graphics state, with no painted content
or annotation between their lines; same-baseline fragments must be contiguous
within 0.12 × size (the residual becomes that pair's kern). Lines join with the
block leading (tolerance `max(0.05, 0.06 × size)`); a line end without a space
becomes a virtual space, a hyphen between lowercase letters a soft hyphen.
Greedy rewrapping must reproduce every original break, otherwise the block
splits (a two-line block whose first line stands alone becomes a heading).

On edit, glyphs are diffed; new characters take the style of the text they
replace. Wrapping restarts one line above the first change; unchanged following
lines keep their original glyphs. The block is emitted at its first member
(`Tm` per line, style runs, TJ kerning, ActualText spans re-emitted); every other
member show is replaced by an invisible show of the same advance and the text
state is restored, so operators between members keep their effect.

## Architecture and safety boundaries

- `encoding.ts`: immutable validated one-/two-byte original-font codec.
- `contentTokens.ts`, `streams.ts`: bounded lexer (literal/hex/inline images)
  and bounded Flate/LZW/ASCII filters.
- `fontReader.ts`, `fontTables.ts`, `type1.ts`, `sourceFonts.ts`: font program
  parsing (TrueType/CFF/Type1), widths, glyph boxes, outlines and CMap proofs.
- `mixedPdf.ts`: page interpreter, block offer, `previewBlock` emission and
  post-verification; `mixedBatch.ts`: several paragraphs of one page in one
  candidate (`previewPageSources`); `space.ts`: shared free-space rules.
- `mixedBlocks.ts`: block building, `layoutEdit`, `emitBlock`.
- `editModel.ts`: serializable block/font model for the UI (`liveFont`,
  `liveBlock`, `modelSpace`); `inlineLayout.ts`: caret stops, hit tests,
  selection rectangles, placeholders and the fit status.
- `InlineSourceEditor.tsx`: in-page editor (mask, SVG glyphs, caret, hidden
  textarea); `SourceTextSelection.tsx`: outlines and native selection;
  `SourceTextPanel.tsx`: analysis/check/apply flow and the fit display.
- `directSelection.ts`: fragment selection. `sourceTypes.ts`: shared types.
- `sourceText.worker.ts` / `client.ts`: one worker per job (up to two warm idle
  workers are reused; abort/timeout terminates), a 30-second deadline and a
  per-buffer analysis cache. `draftHistory.ts`: unchecked draft history;
  `sourcePdfCache.ts`: PDF.js handle cache. `revision.ts`: page source replacement as one command.

Bounds: input 16 MiB/200 pages; content streams 512 KiB compressed/decoded and
2 MiB decoded content per selected mixed page (legacy: total); 4096 legacy /
10,000 mixed source runs; 32 mixed fonts / 131,072 total mapped glyphs; 50,000 lexer tokens per stream;
4096 input characters/256 planned lines; font program 4 MiB; CMap 256 KiB;
CID/GID/width tables limited to 65,536 entries. Parser/font errors, stale revision
(SHA-256 + run ID + expected text), document/page/input changes, worker failure,
preview render failure and overflow prevent apply. Reopen and verify recognized
text/geometry before returning a candidate. Independent PDF.js extraction and
actual exported PDF roundtrips are covered by tests, not merely internal plans.

This is NOT secure redaction: originals remain in local undo/draft history and
this feature does not promise to purge matching words from metadata or archives.
It never just covers the old text with an overlay. No PDF/user text is sent to a
server; workers process local copied buffers.

## Validation

- 343 unit/integration tests, among them `tests/core/sourceReflow.test.ts`
  (model ↔ PDF layout agreement, HTML-renderer pages, ActualText NBSP, soft
  hyphens, links, obstacles, caret geometry, fit status) and
  `tests/core/mixedBlocks.test.ts` (Word-like fragments, batched multi-paragraph checks), `tests/core/draftHistory.test.ts`
  (draft undo/redo grouping) and a regression test for zero-width
  space-only font subsets (Word): characters whose glyph slots all have width 0
  are no longer insertable, so the same family's fallback subset is used
  (previously appending after a space drew overlapping glyphs).
- Browser smokes (all in `npm run qa:ci`): `source-text-smoke.mjs` (click/drag
  into the inline editor, caret keys, fit display, check, compare, apply, export,
  undo/redo, save/reopen, rejection, document switch, desktop/mobile, embedded
  subset outlines), `source-text-mixed-smoke.mjs` (tagged TJ source; optional
  local `SOURCE_TEXT_PDF`/`SOURCE_TEXT_FIND`/`SOURCE_TEXT_REPLACE`),
  `source-text-selection-smoke.mjs` (native drag, CropBox origin, zoom,
  two paragraphs checked together, toolbar/keyboard undo/redo of drafts, page
  thumbnails, drafts on two pages checked and exported together, keyboard/mobile, unproved text, stale candidate) and
  `source-text-blocks-smoke.mjs` (Word-like block, click-to-caret, gapless
  shortening).
- Supplied documents and their fonts are tested locally only and are NOT in the
  repository.

This is NOT secure redaction: originals remain in local undo/draft history. No
PDF or user text leaves the device; workers process local copies.
