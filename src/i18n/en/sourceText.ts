import type { sourceText as De } from '../de/sourceText'

const quoted = (chars: readonly string[]) => chars.map(c => `“${c}”`).join(', ')
const lineCount = (count: number) => `${count} ${count === 1 ? 'line' : 'lines'}`
const linesOver = (over: number) => (over === 1 ? 'one line' : `${over} lines`)
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const SPACES: Readonly<Record<string, string>> = { ' ': 'space', ' ': 'no-break space', ' ': 'narrow no-break space', ' ': 'thin space', ' ': 'figure space' }
const DASHES: Readonly<Record<string, string>> = { '-': 'hyphen', '–': 'en dash', '—': 'em dash' }
const charName = (c: string) => SPACES[c] ?? (DASHES[c] ? `“${c}” (${DASHES[c]})` : `“${c}”`)
const NOUNS = { paragraph: 'paragraph', line: 'line', fragment: 'piece of text' }

export const sourceText: typeof De = {
  title: 'Edit text',
  wording: {
    lead: '{Click|Tap} a framed paragraph and type on the page.',
    kindsLine: 'Framed paragraphs can be changed directly. Places with a dashed outline only one at a time: an input field appears up here for them. Faded places cannot be changed safely; a {click|tap} gives the reason.',
    keysLine: '{keys:Keyboard: Tab and Enter open a paragraph, the arrows and Home/End move the cursor. Esc leaves the paragraph and checks it, a second Esc ends “Edit text”. Ctrl+Z takes back what you typed.|The “Undo” button at the top takes back what you typed, “Finish” leaves “Edit text”.}',
    fieldHint: 'When you leave the field{keys: (Esc, Tab or Ctrl+Enter)|}, the text is checked in a copy of the PDF and taken over.',
    undo: '{keys:Undo with Ctrl+Z.|“Undo” at the top takes it back.}',
  },
  pageSwitch: 'Change page',
  previousPage: 'Previous page',
  nextPage: 'Next page',
  pageOf: (page, total) => `Page ${page} of ${total}`,
  pageOfOpenElsewhere: (page, total) => `Page ${page} of ${total}, paragraphs on other pages are still open`,
  more: 'More about this',
  moreChecks: 'When you leave a paragraph, the app checks whether it fits into the PDF. If a text does not fit, there are ways out: set it a little tighter, move the paragraphs below down or lay a text box over it. What does not fit stays open and does not go into the export.',
  moreRoom: 'Shorter text leaves room free below the paragraph. The room shown is an estimate with the fonts of the PDF; the check in a copy of the PDF decides.',
  discardAll: 'Discard all changes',
  finish: 'Finish editing text',
  finishShort: 'Finish',
  replacement: 'Replacement text',
  fragmentInfo: (font, size) => `${font} · ${size} pt · only this piece of text, without line breaks`,
  pageLabel: 'PDF page with editable paragraphs',
  fontLine: (lines, size, justified) => `${lineCount(lines)} · ${size} pt${justified ? ' · justified' : ''}`,
  checkingAll: 'Checking changes …',
  checkingCopy: 'Checking the text in a copy of the PDF …',
  recognizing: 'Recognising paragraphs …',
  searching: chars => `Looking for ${quoted(chars)} in the same font elsewhere in the document …`,
  noEditableText: 'There is no text on this page that can be changed safely. Scanned pages are only an image; in other PDFs a special font or a special structure can be the reason.',
  dropped: count => count === 1
    ? 'An open change no longer matched the text after the last change and was discarded.'
    : `${count} open changes no longer matched the text after the last change and were discarded.`,
  analysisFailed: 'Text analysis failed.',
  previewUnavailable: 'Preview not available.',
  passed: 'Checked · fits. The change is now in the PDF and on the foil; Undo takes it back.',
  correctionFailed: 'Correction failed.',
  movedAside: (named, many, fragment) => `${capital(named)} ${many ? 'now lie' : 'now lies'} beside the ${fragment ? 'piece of text' : 'paragraph'}.`,
  moveOne: (name, fragment) => `Move ${name} beside the ${fragment ? 'piece of text' : 'paragraph'}`,
  moveComments: (numbers, fragment) => `Move comments ${numbers.slice(0, -1).map(n => `#${n}`).join(', ')} and #${numbers.at(-1)} beside the ${fragment ? 'piece of text' : 'paragraph'}`,
  showEdit: name => `Show ${name}`,
  notChecked: 'Not checked yet.',
  checked: 'Checked · fits',
  locked: tag => `Locked · ${tag}`,
  draftChecking: 'Changed · being checked …',
  draftOpen: reason => `Open · ${reason}`,
  draftUnchecked: 'Changed · not checked yet',
  movedNote: (start, more, lines) =>
    `${more ? `“${start}” and ${more} more paragraphs move` : `“${start}” moves`} down ${lines === 1 ? 'one line' : `${lines} lines`}. Other pages stay as they are.`,
  previewTighten: percent => `Preview · character spacing ${percent} % tighter`,
  onlyParagraph: 'only this paragraph',
  discard: 'Discard',
  confirmTighten: 'Keep tighter setting',
  previewPush: 'Preview · move down',
  onlyPage: page => `only page ${page}`,
  back: 'Back',
  confirmPush: 'Keep moving down',

  ways: {
    tightenOffer: percent => `Character spacing ${percent} % tighter. Preview only after a click.`,
    tightenNone: max => `Even ${max} % tighter is not enough.`,
    pushOffer: free => `${free === 1 ? '1 line is' : `${free} lines are`} free at the bottom of the page. The following paragraphs move down together, only on this page.`,
    pushBlockedBy: (named, many) => `${capital(named)} ${many ? 'lie' : 'lies'} on or below the following paragraphs. Nothing moves down past it.`,
    pushBlockedByEdits: 'Additions lie on or below the following paragraphs. Nothing moves down past them.',
    pushNotEnough: 'Even with the paragraphs moved down the text does not fit.',
    tighten: 'Set a little tighter',
    push: 'Move the paragraphs below down',
    textbox: 'Lay over as a text box',
    textboxText: 'Your text lies over the paragraph as a field of its own, in a similar font and size.',
    textboxNote: 'The old text stays in the PDF underneath and is only covered – to remove it, use Redact.',
    shorter: 'Word it shorter',
  },
  substitute: {
    title: chars => `${capital(chars.map(charName).join(', '))} ${chars.length === 1 ? 'does' : 'do'} not exist in this font.`,
    why: one => `${one ? 'The same font does not have this character elsewhere in the document either.' : 'The same font does not have these characters elsewhere in the document either.'} No other font is used instead.`,
    swaps: swaps => swaps.map(s => `${charName(s.to)} instead of ${charName(s.from)}`).join(', '),
    places: count => (count === 1 ? 'Changes 1 place in this paragraph.' : `Changes ${count} places in this paragraph.`),
  },
  refuse: {
    textboxInstead: 'Lay a text box over it instead',
    why: 'Why?',
    close: 'Close note',
  },
  fit: {
    tooLong: over => `The text is ${linesOver(over)} too long for the room below.`,
    linesRoom: (lines, room) => `${lines} lines, room for ${room}`,
    lines: count => lineCount(count),
    linesChanged: (before, after) => `${before} → ${after} lines`,
    notFitBecause: detail => `Does not fit · ${detail}`,
    same: lines => `Unchanged · ${lines}. Type straight into the paragraph.`,
    ok: (lines, freed) => `Fits · ${lines}${freed ? ' · room stays free below' : ''}`,
  },
  selection: {
    rejectRange: 'Please only select inside one supported area. Unsupported and independent text fragments cannot be changed together.',
    rejectMixed: 'This selection crosses independently placed or unsupported text areas. Please select a single supported place.',
    unknown: text => `Support not proved: ${text}`,
    unknownWhy: 'This area is not proved to be original text that can be selected safely. Font encoding, ligatures, text structure or the selection limit can be the cause. It stays unchanged.',
    fragmentOnly: 'Only this piece of text can be changed',
    paragraphHint: 'Paragraph · click and type',
    lineHint: 'Line · click and type',
    lockedLabel: (noun, lock, text) => `${capital(NOUNS[noun])} locked, ${lock}: ${text}`,
    select: (noun, text) => `Select ${NOUNS[noun]}: ${text}`,
    lockedTitle: lock => `Locked · ${lock} · click to see why`,
    paragraphTitle: 'Connected paragraph · a click opens it for editing',
    fragmentTitle: 'Only this text fragment is supported · select it or choose it with Enter',
  },
  inline: {
    editDraft: text => `Edit changed paragraph: ${text}`,
    draftTitle: 'Changed paragraph · not checked in the PDF yet',
    edit: text => `Edit paragraph: ${text}`,
  },
  pageLock: {
    onlyParagraph: page => `On page ${page} an addition lies on the only paragraph. “Edit text” cannot change it; other pages it can.`,
    allParagraphs: page => `On page ${page} additions lie on all paragraphs. “Edit text” cannot change anything there; other pages it can.`,
    page: 'Edit text: not possible on this page',
    paragraphs: (locked, total) => `Edit text: ${locked >= total ? 'all paragraphs' : locked === 1 ? '1 paragraph' : `${locked} paragraphs`} locked because something was added on top`,
  },
}
