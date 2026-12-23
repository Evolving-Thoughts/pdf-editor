import type { BurnedKind, exportingCore as De } from '../../de/core/exporting'
import type { StructureKind } from '../../../core/pdf/preflight'
import { sayRedaction } from './redaction'

const listed = (parts: readonly string[]) => parts.length > 2 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
  : parts.join(' and ')
const numbers = (pages: readonly number[]) => listed(pages.map(String))
const pagesNamed = (pages: readonly number[]) => `${pages.length === 1 ? 'page' : 'pages'} ${numbers(pages)}`
const Pages = (pages: readonly number[]) => `${pages.length === 1 ? 'Page' : 'Pages'} ${numbers(pages)}`

const BURNED: Record<BurnedKind, [string, string]> = {
  textbox: ['text box', 'text boxes'],
  signature: ['signature', 'signatures'],
  ink: ['drawing', 'drawings'],
  symbol: ['symbol', 'symbols'],
  shape: ['shape', 'shapes'],
  marker: ['highlight', 'highlights'],
  image: ['image', 'images'],
  stamp: ['stamp', 'stamps'],
  label: ['page label', 'page labels'],
  watermark: ['watermark', 'watermarks'],
}

const LABELS: Record<StructureKind, string> = {
  hiddenLayers: 'Hidden layers',
  signature: 'Digital signature',
  activeContent: 'Built-in actions',
  attachments: 'Attached files',
  xfa: 'Special form',
  forms: 'Form fields',
  outline: 'Bookmarks',
  tags: 'Reading aid',
}

const ABOUT: Record<StructureKind, string> = {
  hiddenLayers: 'Layers (optional content) that may be switched off on screen, when printing or when the file opens. Many programs can switch them on again.',
  signature: 'A digital signature is a seal of authenticity in the file. It confirms that nothing has changed since signing, and any change makes it invalid. Visible signatures on the page stay.',
  activeContent: 'Built-in actions are small programs in the PDF (JavaScript, launch and media actions), such as buttons that calculate or send something. The editor never runs them.',
  attachments: 'A PDF can contain other files, such as a spreadsheet or an image (embedded files).',
  xfa: 'It is an XFA form, an older kind of form. Some programs show only this form instead of the pages. The app cannot edit it; without changes to the pages (rotate, delete, insert, crop, redact) it is kept.',
  forms: 'Form fields are the fields to fill in and tick (AcroForm).',
  outline: 'Bookmarks are the table of contents that PDF programs show at the side.',
  tags: 'The reading aid (tags) tells screen readers in which order to read headings, paragraphs and tables.',
}

export const exportingCore: typeof De = {
  'export.preparing': 'Preparing PDF …',
  'export.failed': 'The export failed. No file was saved.',
  'export.timedOut': 'The export took too long and was stopped. No file was saved.',
  'export.unavailable': 'Export is not available right now.',
  'export.redactionsPending': 'Apply or discard the pending redactions first; they are not safely removed yet.',
  'export.changedSinceCheck': 'The document has changed since the check. Please open the export again.',
  'export.printFailed': 'The browser did not open the print dialog. Download the PDF and print it from another program.',
  'export.changedDuring': 'The document changed during the export. Please export again.',
  'export.fieldUnsupported': name => `The form field “${name}” is not supported yet.`,
  'export.fieldNotDrawn': 'A form field cannot be drawn as fixed page content: its position in the file cannot be read. Turn off “Reduce forms” to keep the fields fillable; your changes are kept.',
  'export.fieldCharacters': (field, characters) => `The form field “${field}” contains characters that no font in the app can draw: ${characters}. Please change them there; your changes are kept.`,
  'export.fieldNotShown': field => `The value in the form field “${field}” cannot be shown. Please change it there; your changes are kept.`,
  'export.formSource': 'The form’s source data is missing.',
  'export.xfaForm': 'XFA form',
  'export.clipInvalid': 'A cropped annotation has no valid appearance.',
  'export.clipEmpty': 'A cropped annotation has an empty appearance.',
  'export.fontNotBundled': 'Not a bundled font.',
  'export.fontLoad': 'The font could not be loaded. Please try again.',
  'export.fontSeparate': 'Embed bundled fonts separately.',

  'export.problem.font': 'A font in this PDF is built in a way the app cannot process safely.',
  'export.problem.form': 'This PDF contains a kind of form the app cannot process.',
  'export.problem.data': 'Part of the PDF data is damaged or stored in an unusual way.',
  'export.problem.unexpected': 'Something unexpected happened.',

  'export.check.unknown': kind => `${LABELS[kind]}: This could not be checked reliably. Look at the new file before you pass it on.`,
  'export.check.none': kind => `${LABELS[kind]}: none found.`,
  'export.check.signature': 'Digital signature: the export changes the file, which makes the signature invalid.',
  'export.check.xfaRejected': 'This PDF contains a special form that would be lost when the pages change. That is why it cannot be exported.',
  'export.check.xfa': 'This PDF contains a special form. Some programs show only this form and not what you added.',
  'export.check.formsKept': 'Form fields: kept.',
  'export.check.formsReduced': 'Form fields: become fixed page content (reduce forms). What they show stays visible; nothing can be filled in afterwards.',
  'export.check.metadataCleaned': (formsStay, password) => `Information about the file: author, creator, producing program, creation and modification date, title, subject, keywords, XMP metadata and document ID are removed, including what was entered under “Document info”. What stays: page content, comments (those from the original with their authors’ names), bookmarks, attachments${formsStay ? ', form fields' : ''} and the file name.${password ? ' With a password the file gets a new document ID, because encryption needs one.' : ''}`,
  'export.check.activeDropped': 'Built-in actions, such as buttons that calculate or send something, are dropped because pages have changed.',
  'export.check.activeKept': 'Built-in actions (JavaScript): stay in the file. The editor does not run them.',
  'export.check.outlineKeptWhere': 'Bookmarks: kept as long as their target pages stay in the document.',
  'export.check.hiddenLayers': 'This PDF may contain hidden layers that you do not see here. There too, only what lies under your areas is redacted; the rest stays in the file and may appear when printed or in other programs.',
  'export.check.outlineLost': 'Bookmarks are lost because pages have changed.',
  'export.check.outlineKept': 'Bookmarks: kept.',
  'export.check.tagsLost': 'The reading aid for screen readers is lost because pages have changed.',
  'export.check.tagsKept': 'Reading aid (tags): kept.',
  'export.check.lost': kind => `${LABELS[kind]} are lost because pages have changed.`,
  'export.check.kept': kind => `${LABELS[kind]}: kept.`,
  'export.check.about': kind => ABOUT[kind],
  'export.check.incomplete': 'The check could not be completed. Please check the result yourself.',
  'export.check.unrenderable': 'Characters that cannot be shown are replaced with “?”.',

  'export.repaired': grown => grown === 0 ? 'Redaction undone. Check the areas and apply them again.'
    : `Redaction undone, ${grown === 1 ? 'the area now covers' : `${grown} areas now cover`} whole words. Apply the redaction again.`,
  'export.stale': 'The document has changed. Please check and apply the redaction again.',
  'export.textNotReady': 'The page text is not there yet.',
  'export.textUnreadable': 'The page text could not be read.',
  'export.prepareFailed': 'The redaction could not be prepared. Nothing was applied.',
  'export.redactionFailed': 'The redaction failed. Nothing was applied.',
  'export.redactionTimedOut': 'The redaction took too long and was stopped. Nothing was applied.',
  'export.noArea': 'Please mark an area first.',
  'export.pageMissing': 'The marked page is missing or contains an unsupported XFA form.',
  'export.invalidArea': 'Invalid redaction area.',
  'export.verificationFailed': 'The cross-check still found remnants under the areas in the finished file, even after the pages were rebuilt as images. Nothing was applied.',
  'export.residueOutside': residues =>
    `The cross-check still found redacted text outside the areas: ${listed(residues.map(r => `${r.kind === 'field' ? `in the form field “${r.name}”` : 'in a comment'} on ${pagesNamed(r.pages)}`))}. Nothing was applied.`,
  'export.fontsFailed': (fonts, content) => {
    const named = fonts.map(font => `“${font.name ?? 'Font'}”${font.pages.length ? ` (${pagesNamed(font.pages)})` : ''}`)
    const sentences = ['Nothing was applied.']
    if (named.length) sentences.push(`The app cannot clean ${named.length === 1 ? 'the font' : 'the fonts'} ${listed(named)} safely. Without cleaning, ${named.length === 1 ? 'it' : 'they'} could reveal which characters were redacted.`)
    for (const pages of content) sentences.push(`${pages.length ? `On ${pagesNamed(pages)}` : 'In the document'}, it cannot be read safely which characters the fonts show.`)
    return sentences.join(' ')
  },
  'export.initialsMixedFill': 'A word meant to keep only its initial lies partly in a black and partly in a white area. It cannot be covered whole like that: please give both areas the same fill.',
  'export.mixedOverlap': 'A black and a white area overlap. Please move them so they do not overlap, or give both the same fill.',
  'export.keptOriginal': 'An image or form under a redaction area is also shown elsewhere in the document, and its page can only be redacted as an image. Nothing was applied.',
  'export.unsafe': 'This PDF contains parts that are not supported for a safe redaction export. Nothing was applied.',
  'export.sharedObjects': 'Shared original images or form objects are not supported by safe redaction yet. Nothing was applied.',
  'export.noRasterPages': 'No image pages.',

  'export.undo.mark': 'Redaction marked',
  'export.undo.remove': 'Redaction removed',
  'export.undo.recolor': 'Redaction recoloured',
  'export.undo.clear': 'Pending redactions discarded',
  'export.undo.cover': 'Redaction covers whole words',
  'export.undo.move': 'Redaction moved',
  'export.undo.resize': 'Redaction resized',
  'export.undo.residues': 'Fields and comments holding redacted text redacted too',
  'export.undo.edit': 'Pending redactions changed',
  'export.undo.apply': 'Redaction applied',
  'export.undo.documentInfo': 'Document info changed',

  'export.impact.burned': parts => {
    const texts = parts.map(({ kind, count }) => `${count} ${BURNED[kind][count === 1 ? 0 : 1]}`)
    return parts.length === 1 && parts[0].count === 1
      ? `${texts[0]} reaches into an area and is written into the page for good.`
      : `${listed(texts)} reach into the areas and are written into the page for good.`
  },
  'export.impact.editable': count => count === 1 ? '1 addition outside the areas stays editable.' : `${count} additions outside the areas stay editable.`,
  'export.impact.dropped': (names, areas) => {
    const where = areas === 1 ? 'in the redacted area' : 'in redacted areas'
    return names.length === 1 ? `${names[0]} lies ${where} and is removed.` : `${listed(names)} lie ${where} and are removed.`
  },
  'export.impact.droppedMany': (pins, areas) =>
    `${pins.length} comments ${areas === 1 ? 'in the redacted area' : 'in redacted areas'} are removed: ${listed(pins.map(pin => `#${pin}`))}.`,
  'export.impact.fields': names => names.length > 3
    ? `${names.length} form fields lie in redacted areas and are removed.`
    : names.length === 1 ? `The form field “${names[0]}” lies in the redacted area and is removed.`
      : `The form fields ${listed(names.map(name => `“${name}”`))} lie in redacted areas and are removed.`,
  'export.impact.kept': count => count === 1 ? '1 comment stays a comment.' : `${count} comments stay comments.`,
  'export.plan.precise': count => `${count === 1 ? '1 page is' : `${count} pages are`} redacted precisely. Text and images beside the areas are kept.`,
  'export.plan.raster': (pages, reason) => pages.length === 1
    ? `Page ${numbers(pages)} becomes an image: ${sayRedaction(reason)} Text on this page can no longer be selected or searched afterwards.`
    : `Pages ${numbers(pages)} become images: ${sayRedaction(reason)} Text on these pages can no longer be selected or searched afterwards.`,
  'export.plan.rasterFields': pages => pages.length === 1
    ? `Form fields on page ${numbers(pages)} can no longer be filled in afterwards.`
    : `Form fields on pages ${numbers(pages)} can no longer be filled in afterwards.`,
  'export.summary.pages': count => count === 1 ? '1 page redacted' : `${count} pages redacted`,
  'export.summary.burned': count => count === 1 ? '1 addition written into the page' : `${count} additions written into the page`,
  'export.page': number => `Page ${number}`,
  'export.redactedPrecise': 'Redacted precisely',
  'export.redactedRaster': 'Redacted as an image',

  'export.cutWarning': 'Cuts into a word',
  'export.cutAreas': areas => areas === 1 ? '1 area cuts into a word.' : `${areas} areas cut into a word.`,
  'export.cutOnPages': (areas, pages) =>
    `${areas === 1 ? '1 area' : `${areas} areas`} on ${pagesNamed(pages)} ${areas === 1 ? 'cuts' : 'cut'} into a word.`,
  'export.cutUnknown': pages => `For ${pagesNamed(pages)} it is not known whether an area cuts into a word.`,
  'export.cutNone': 'Checked: no redaction area cuts into a recognised word.',
  'export.notChecked': 'Text in images and scanned pages cannot be checked. Look at the redacted pages in the export.',
  'export.applied.raster': pages => `${Pages(pages)} ${pages.length === 1 ? 'became an image' : 'became images'}.`,
  'export.applied.residue': pages =>
    `The cross-check finds content again under ${pages.length === 1 ? 'a redacted area' : 'redacted areas'} on ${pagesNamed(pages)}.`,
  'export.applied.clean': pages => `Cross-check: nothing is left under the redacted areas on ${pagesNamed(pages)}.`,
}
