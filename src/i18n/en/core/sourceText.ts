import type { sourceTextCore as De, Said } from '../../de/core/sourceText'
import type { EditAreaKind, EditName } from '../../../core/sourceText/paragraphLocks'
import type { RefusalReason } from '../../../core/sourceText/revision'

const word = (inner: Said): string => {
  if (typeof inner === 'string') return inner
  const entry = (sourceTextCore as Record<string, unknown>)[inner.key]
  return typeof entry === 'function' ? entry(...inner.args) : typeof entry === 'string' ? entry : inner.key
}
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const NAMES: Record<EditAreaKind, [string, string, string]> = {
  comment: ['comment', 'a comment', 'comments'],
  field: ['form field', 'a form field', 'form fields'],
  textbox: ['text box', 'a text box', 'text boxes'],
  symbol: ['symbol', 'a symbol', 'symbols'],
  label: ['page label', 'a page label', 'page labels'],
  ink: ['drawing', 'a drawing', 'drawings'],
  signature: ['signature', 'a signature', 'signatures'],
  shape: ['shape', 'a shape', 'shapes'],
  marker: ['highlight', 'a highlight', 'highlights'],
  image: ['image', 'an image', 'images'],
  stamp: ['stamp', 'a stamp', 'stamps'],
  redaction: ['redaction', 'a redaction', 'redactions'],
}
const NAMED_BY_TEXT: Partial<Record<EditAreaKind, string>> = { field: 'the form field', textbox: 'the text box', label: 'the page label', image: 'the image', stamp: 'the stamp' }
const listed = (parts: string[]) => parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]
const short = (edit: EditName) => edit.kind === 'comment' ? `comment #${edit.number}` : NAMES[edit.kind][0]
function inSentence(edit: EditName): string {
  if (edit.kind === 'comment') return edit.excerpt ? `comment #${edit.number} “${edit.excerpt}”` : `comment #${edit.number}`
  if (edit.kind === 'redaction') return 'a pending redaction'
  const article = NAMED_BY_TEXT[edit.kind]
  return article && edit.excerpt ? `${article} “${edit.excerpt}”` : NAMES[edit.kind][1]
}
function named(edits: readonly EditName[]): string {
  if (edits.length <= 2) return listed(edits.map(inSentence))
  const kinds = new Set(edits.map(edit => edit.kind))
  if (kinds.size > 1) return `${edits.length} additions`
  const [kind] = kinds
  const numbers = kind === 'comment' ? ` (${listed(edits.map(edit => `#${edit.number}`))})` : ''
  return `${edits.length} ${NAMES[kind][2]}${numbers}`
}
const onlyRedactions = (edits: readonly EditName[]) => edits.every(edit => edit.kind === 'redaction')
const kindsOf = (edits: readonly EditName[]) => new Set(edits.map(edit => edit.kind))

const BECAUSE: Record<RefusalReason, string> = {
  missing: 'it no longer exists',
  form: 'it belongs to an XFA form',
  redacted: 'it was redacted as an image',
}

export const sourceTextCore: typeof De = {
  'sourceText.unchanged': reason => `${word(reason)} Nothing was changed.`,

  'sourceText.worker.timeout': 'The text analysis took too long and was stopped.',
  'sourceText.worker.crashed': 'The isolated text analysis failed.',
  'sourceText.worker.unreadable': 'The answer of the text analysis could not be read.',
  'sourceText.worker.notStarted': 'The text analysis could not be started.',
  'sourceText.worker.failed': 'The text correction failed.',
  'sourceText.worker.badSearch': 'Invalid search request.',
  'sourceText.worker.badRequest': 'Invalid correction request.',

  'sourceText.pdf.textStructure': 'Unsupported or damaged PDF text structure.',
  'sourceText.pdf.streamLimit': 'A PDF stream exceeds the safe size limits.',
  'sourceText.pdf.streamEncoding': 'Unsupported PDF stream encoding.',
  'sourceText.pdf.resourceName': 'A PDF resource name is invalid.',
  'sourceText.pdf.numberRange': 'A PDF number lies outside the supported limits.',
  'sourceText.pdf.widthUnproved': 'The width of an original character is not proved.',
  'sourceText.pdf.tooLarge': 'The PDF exceeds the size limit of 16 MiB.',
  'sourceText.pdf.encrypted': 'Encrypted or signed PDFs cannot be rewritten as original text.',
  'sourceText.pdf.signedOrXfa': 'Signed PDFs or XFA forms cannot be rewritten as original text.',
  'sourceText.pdf.formTooLarge': 'The form is too large to rule out signatures safely.',
  'sourceText.pdf.signed': 'Signed PDFs cannot be rewritten as original text.',
  'sourceText.pdf.noPage': 'The chosen page does not exist or the document has more than 2000 pages.',
  'sourceText.pdf.annotationBounds': 'An annotation has no safe bounds.',
  'sourceText.pdf.annotationArea': 'An annotation area is invalid.',
  'sourceText.pdf.tooManyStreams': 'The page has too many content streams.',
  'sourceText.pdf.tooManyRedactions': 'This page has more than 10,000 redacted areas. “Edit text” cannot respect that many limits.',
  'sourceText.pdf.streamReference': 'A page content stream is not referenced unambiguously.',
  'sourceText.pdf.contentLimit': 'The unpacked page contents exceed 2 MiB.',
  'sourceText.pdf.tooManyOperands': 'A PDF operator has too many operands.',
  'sourceText.pdf.operandCount': operator => `PDF operator ${operator} has an unexpected number of operands.`,
  'sourceText.pdf.clipWithoutPath': 'A clipping area without a path is invalid.',
  'sourceText.pdf.stateDepth': 'The PDF graphics state is nested too deeply.',
  'sourceText.pdf.stateBalance': 'A PDF graphics state is not balanced.',
  'sourceText.pdf.transformInText': 'A transformation inside a text object is not supported.',
  'sourceText.pdf.nestedText': 'Nested text objects are not supported.',
  'sourceText.pdf.textBalance': 'A text object is not balanced.',
  'sourceText.pdf.fontSwitch': 'A font change is invalid.',
  'sourceText.pdf.tooManyFonts': 'The page uses more than 32 font resources.',
  'sourceText.pdf.fontSize': 'The font size is not supported.',
  'sourceText.pdf.glyphBudget': 'The character tables of the fonts exceed the safe total size.',
  'sourceText.pdf.font': (page, font, reason) => `Page ${page}, font ${font}: ${word(reason)}`,
  'sourceText.pdf.fontUnsupported': 'Font not supported.',
  'sourceText.pdf.positionOutside': 'Text position outside a text object.',
  'sourceText.pdf.moveOutside': 'Text move outside a text object.',
  'sourceText.pdf.lineOutside': 'Line break outside a text object.',
  'sourceText.pdf.horizontalScale': 'Horizontal text scaling is not supported.',
  'sourceText.pdf.renderMode': 'Invalid text rendering mode.',
  'sourceText.pdf.showState': 'A text operator has no unambiguous font state.',
  'sourceText.pdf.arrayItems': 'The TJ array has unsupported items.',
  'sourceText.pdf.arrayCodes': 'A TJ array has invalid character codes.',
  'sourceText.pdf.runLength': 'A piece of text exceeds 4096 characters.',
  'sourceText.pdf.tooManyRuns': 'The page has too many separate pieces of text.',
  'sourceText.pdf.tooManyChars': 'The page has too many characters for a safe analysis.',
  'sourceText.pdf.xobjectCall': 'An XObject call is invalid.',
  'sourceText.pdf.xobjectResolve': 'An image or form XObject cannot be resolved.',
  'sourceText.pdf.formBounds': 'A form graphic has no safe bounds.',
  'sourceText.pdf.formBoundsInvalid': 'The bounds of a form graphic are invalid.',
  'sourceText.pdf.xobjectType': 'This XObject type is not supported yet.',
  'sourceText.pdf.graphicsState': 'A graphics state is invalid.',
  'sourceText.pdf.graphicsStateResolve': 'A graphics state cannot be resolved.',
  'sourceText.pdf.graphicsStateFont': 'A graphics state sets its own font.',
  'sourceText.pdf.lineWidth': 'Negative line width.',
  'sourceText.pdf.miter': 'The miter limit is too large.',
  'sourceText.pdf.dash': 'Unsupported dash pattern.',
  'sourceText.pdf.intent': 'Invalid rendering intent.',
  'sourceText.pdf.tag': 'Invalid structure tag.',
  'sourceText.pdf.tagDepth': 'Structure tags are nested too deeply.',
  'sourceText.pdf.tagBalance': 'Unbalanced structure tags.',
  'sourceText.pdf.colorSpace': 'Invalid colour space.',
  'sourceText.pdf.fillColor': 'Invalid fill colour.',
  'sourceText.pdf.shading': 'Invalid shading.',
  'sourceText.pdf.operator': (page, operator) => `Page ${page}: PDF operator “${operator}” is not supported yet for safe text corrections.`,
  'sourceText.pdf.splitOperands': 'PDF operands spread over several streams are not supported yet.',
  'sourceText.pdf.openState': 'The page has an unfinished text, graphics or clipping state.',
  'sourceText.pdf.noText': page => `Page ${page}: There is no text here that can be changed safely. Scanned pages are only an image; special fonts, rotated text or protected areas can rule out single places.`,

  'sourceText.locked.clip': 'Text under a clipping area that is not rectangular stays unchanged.',
  'sourceText.locked.pattern': 'Text with a pattern fill stays unchanged.',
  'sourceText.locked.invisible': 'Invisible, outlined or clipping text stays unchanged.',
  'sourceText.locked.structureAlt': 'The structure tree has its own replacement text for this text.',
  'sourceText.locked.structureSize': 'The structure tree is too large to check replacement texts safely.',
  'sourceText.locked.softMask': 'Text under a soft mask stays unchanged.',
  'sourceText.locked.actualUnreadable': 'A replacement text cannot be read.',
  'sourceText.locked.altText': 'This piece of text has its own replacement text (Alt/E) and stays unchanged.',
  'sourceText.locked.properties': 'Unknown content properties.',
  'sourceText.locked.optional': 'Text in an optional content layer stays unchanged.',
  'sourceText.locked.actualSpan': 'A replacement text (ActualText) over several characters stays unchanged.',

  'sourceText.font.units': 'Invalid font units.',
  'sourceText.font.vertical': 'Vertically set fonts are not supported.',
  'sourceText.font.cmap': 'The CMap of this font has no unambiguous character codes.',
  'sourceText.font.descendant': 'The descendant font of a CID font is missing.',
  'sourceText.font.cidWidths': 'Invalid CID widths.',
  'sourceText.font.notEmbedded': 'The font is not embedded or its format is not supported.',
  'sourceText.font.programUnreadable': 'The embedded font program cannot be read.',
  'sourceText.font.type3Matrix': 'The matrix of a Type3 font is not supported.',
  'sourceText.font.widthsMissing': 'The character widths of the font are missing.',
  'sourceText.font.type3': 'Type3 fonts consist of glyph procedures and are not edited.',
  'sourceText.font.type1Unreadable': 'The embedded Type1 program cannot be read.',
  'sourceText.font.matrix': 'Invalid font matrix.',
  'sourceText.font.resourceMissing': 'The font resource is missing.',
  'sourceText.font.unknownType': 'Unknown font type.',

  'sourceText.edit.badSelection': 'Invalid text selection.',
  'sourceText.edit.stale': 'The text selection is out of date. Please select the text again.',
  'sourceText.edit.otherRun': 'The selection does not belong to this piece of text.',
  'sourceText.edit.noParagraph': 'This piece of text belongs to no proved paragraph. It can only be corrected as a single text fragment.',
  'sourceText.edit.wholeParagraphs': 'Only whole paragraphs can be set tighter or moved down.',
  'sourceText.edit.notEditable': 'The font or transformation state of this piece of text cannot be edited safely.',
  'sourceText.edit.replacement': 'This replacement text is not supported.',
  'sourceText.edit.charMissing': 'A character that is needed is missing from the original font or cannot be encoded unambiguously.',
  'sourceText.edit.pageEdge': 'The correction would reach beyond the edge of the page.',
  'sourceText.edit.clip': 'The correction would lie outside the original clipping area.',
  'sourceText.edit.overlapsAlready': 'This piece of text already overlaps other content; correct it only within its previous safe area.',
  'sourceText.edit.gap': 'The correction would come closer than the protected distance to neighbouring text, an image, a link, a form field or a graphic.',
  'sourceText.edit.verifyCount': 'The check of the result found an unexpected number of pieces of text.',
  'sourceText.edit.verifyText': 'The check of the result found an unexpected change of text or position.',
  'sourceText.edit.verifyGraphics': 'The check of the result found a change to images, graphics or annotations.',
  'sourceText.edit.verifyMoved': 'The check of the result found a difference in a paragraph that was moved down.',
  'sourceText.edit.paragraphUnproved': 'The paragraph cannot be proved.',
  'sourceText.edit.paragraphUnchanged': 'The paragraph was not changed.',
  'sourceText.edit.charAbsent': char => `The character “${char}” is missing from the original font of this paragraph and from the same font elsewhere in the document (or cannot be encoded unambiguously).`,
  'sourceText.edit.wordWide': 'A word is wider than the paragraph. It is not made smaller, squeezed or hyphenated anew.',
  'sourceText.edit.pinnedMoves': 'Text under a background, an underline or a link would move. These places stay fixed; please only change text that does not move them.',
  'sourceText.edit.intoDecoration': 'Text would run into a background, an underline or a link.',
  'sourceText.edit.intoRedaction': 'Text would run into a redacted area. Nothing new may stand there.',
  'sourceText.edit.redactionMoves': 'Text at a redacted area would move. Only change text that does not touch it.',
  'sourceText.edit.donorGone': 'The font for a missing character can no longer be found.',

  'sourceText.batch.samePage': 'Several paragraphs can only be checked together when they are proved paragraphs of the same page.',
  'sourceText.batch.twice': 'A paragraph was given more than once.',
  'sourceText.batch.lost': start => `Paragraph “${start}”: After the change of another paragraph it can no longer be proved unambiguously. Please check the paragraphs one by one.`,
  'sourceText.batch.failed': (start, reason) => `Paragraph “${start}”: ${word(reason)}`,
  'sourceText.batch.correctionFailed': 'The correction failed.',

  'sourceText.space.pageEdge': 'The paragraph would reach beyond the edge of the page.',
  'sourceText.space.clip': 'The paragraph would lie outside the original clipping area.',
  'sourceText.space.background': 'The paragraph would reach beyond its background.',
  'sourceText.space.overlap': 'The paragraph would overlap other content more than before.',
  'sourceText.space.newLine': 'There is not enough free space below the paragraph for the extra line. Content below is not moved.',
  'sourceText.space.nearEdit': edit => `The changed line would come too close to ${inSentence(edit)}.`,
  'sourceText.space.overlapEdit': edit => `The changed line would reach further into ${inSentence(edit)} than before.`,
  'sourceText.space.newLineEdit': edit => `There is no room for the extra line because ${inSentence(edit)} is in the way.`,

  'sourceText.push.nothingBelow': 'No paragraph follows below this one that could move down.',
  'sourceText.push.blocked': 'Between the following paragraphs lies something that cannot move along (an image, a line, a field or text that is no paragraph).',
  'sourceText.push.noRoom': 'There is not enough room at the bottom of the page to move the following paragraphs down.',

  'sourceText.room': (lines, chars) => {
    if (!lines && !chars) return 'No room left'
    if (!lines) return `No line left · about ${chars} characters`
    return `About ${lines} ${lines === 1 ? 'line' : 'lines'} of room · about ${chars} characters`
  },

  'sourceText.refusal': (reason, page) => `${page ? `On page ${page}` : 'On this page'} you cannot change the original text because ${BECAUSE[reason]}.`,
  'sourceText.refusalWhy.missing': 'The page was removed or replaced.',
  'sourceText.refusalWhy.form': 'An XFA form describes fields and content outside the pages. This app cannot write that safely. Ordinary form fields are no obstacle: text beside them can be changed.',
  'sourceText.refusalWhy.redactedImage': 'The redaction rewrote the page as an image. Text on it can no longer be changed after that.',
  'sourceText.undo': 'Correct the original text',
  'sourceText.revisionInvalid': 'Invalid correction of the original text.',
  'sourceText.touchUnknown': 'There are additions on this page, and it is not known which place the change touches.',

  'sourceText.editName': edit => short(edit),
  'sourceText.editsNamed': edits => named(edits),
  'sourceText.lock': (fragment, edits) => {
    const subject = fragment ? 'this piece of text' : 'this paragraph'
    if (onlyRedactions(edits)) return edits.length === 1
      ? `You cannot change ${subject} because a redaction is pending on it.`
      : `You cannot change ${subject} because ${edits.length} redactions are pending on it.`
    return `You cannot change ${subject} because ${named(edits)} ${edits.length > 1 ? 'lie' : 'lies'} on it.`
  },
  'sourceText.lockTag': edits => {
    const count = edits.length, kinds = kindsOf(edits), [first] = edits
    if (onlyRedactions(edits)) return count === 1 ? 'Redaction pending' : `${count} redactions pending`
    if (kinds.size > 1) return `${count} additions on it`
    return count > 1 ? `${count} ${NAMES[first.kind][2]} on it` : `${capital(short(first))} on it`
  },
  'sourceText.lockWhy.edits': 'Additions sit at fixed places over the text. If the text under them moved, they would no longer match it. Other paragraphs on this page can be changed; if you move or remove the addition, this one can too.',
  'sourceText.lockWhy.redaction': 'A pending area would overlap the change. Other paragraphs on this page can be changed; if you discard the pending redaction, this one can too.',

  'sourceText.pageGone': 'The page is no longer available.',
  'sourceText.paragraphGone': 'After another change the paragraph can no longer be found unambiguously. Please open the paragraph again.',
  'sourceText.fit.wide': 'A word is wider than the paragraph. It is not made smaller, squeezed or hyphenated anew.',
  'sourceText.fit.noFit': 'The text does not fit like this.',
  'sourceText.fit.tooLongShort': (over: number) => `${over === 1 ? 'one line' : `${over} lines`} too long`,
  'sourceText.fit.pinned': 'Text under a link, a background or an underline would move.',
  'sourceText.fit.missing': (chars: readonly string[], searched: boolean) => `${searched ? 'Character missing from this font, also elsewhere in the document' : 'Character missing from the original font'}: ${chars.map(c => `“${c}”`).join(', ')} (marked red).`,
  'sourceText.fit.invalid': (chars: readonly string[]) => `Unsupported character: ${chars.map(c => `“${c}”`).join(', ')} (marked red).`,
  'sourceText.fit.empty': 'A paragraph cannot be empty.',
  'sourceText.fit.otherwise': 'Does not fit.',
  'sourceText.checkFailed': 'The check failed.',
  'sourceText.finish.title': open => open === 1 ? 'Discard open change?' : `Discard ${open} open changes?`,
  'sourceText.finish.message': open => open === 1
    ? 'A changed passage does not fit into the PDF like this and has not been taken over yet. Finishing loses this change.'
    : `${open} changed passages do not fit into the PDF like this and have not been taken over yet. Finishing loses these changes.`,
  'sourceText.finish.confirm': 'Discard and finish',
}
