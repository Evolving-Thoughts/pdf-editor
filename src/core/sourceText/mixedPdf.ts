/** „Text ändern“ in the original PDF: the page adapter's entry points. Original operators, resources and tags are
 * preserved; only supported text-show operands are replaced. Unknown painting fails the selected page, never an
 * unrelated page. This is not a general PDF interpreter. The steps live in their own modules: readDocument,
 * structureLocks and readContent read, analysis rebuilds paragraphs, eligibility decides what is offered,
 * blockPlan plans, writeContent writes and verifyEdit proves the result. */
export { analyze } from './analysis'
export { inspectPageSource } from './inspectPage'
export { previewPageSource } from './pageEdit'
export { previewBlock } from './blockEdit'
export { findGlyphSources } from './glyphSources'
export { textString } from './contentState'
export { fail } from './refusal'
export { MAX_KEEP_OUT } from './checkedBounds'
export type { PageBounds } from './checkedBounds'
export type { EditWay } from './blockPlan'
