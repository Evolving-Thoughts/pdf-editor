import type { pagesCore as De } from '../../de/core/pages'

type ShapeKind = Parameters<typeof De['pages.shape']>[0]
type SummaryKind = Parameters<typeof De['pages.foilSummary']>[0]
type FoilCategory = Parameters<typeof De['pages.foilCategory']>[0]

const number = (value: number) => new Intl.NumberFormat('en-GB').format(value)
const mebibytes = (bytes: number) => `${number(Math.round(bytes / 1024 / 1024))} MiB`
const kept = (keepsCurrent?: boolean) => (keepsCurrent ? ' Nothing has changed.' : '')

const SHAPES: Record<ShapeKind, string> = { rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow', marker: 'Highlight', signature: 'Signature' }
const SUMMARY: Record<SummaryKind, [string, string]> = {
  field: ['field filled in', 'fields filled in'],
  textbox: ['text box', 'text boxes'],
  signature: ['signature', 'signatures'],
  ink: ['drawing', 'drawings'],
  comment: ['comment', 'comments'],
  retext: ['original text edited', 'original texts edited'],
  symbol: ['symbol', 'symbols'],
  shape: ['shape', 'shapes'],
  marker: ['highlight', 'highlights'],
  image: ['image', 'images'],
  stamp: ['stamp', 'stamps'],
  label: ['page label', 'page labels'],
  watermark: ['watermark', 'watermarks'],
  redaction: ['pending redaction', 'pending redactions'],
}
const CATEGORIES: Record<FoilCategory, string> = { text: 'Text', signature: 'Signature', drawing: 'Drawing', shape: 'Shape', redaction: 'Redaction', comment: 'Comment' }
const XFA = 'XFA forms are not yet supported for page operations.'

export const pagesCore: typeof De = {
  'pages.xfaUnsupported': XFA,
  'pages.xfaUnsupportedKept': `${XFA} The original file stays unchanged.`,
  'pages.redactionsPending': 'Apply or discard the pending redactions first.',
  'pages.badPosition': 'Invalid page position.',
  'pages.choosePages': 'Please choose valid pages.',
  'pages.badInsertPosition': 'Invalid insert position.',
  'pages.duplicateId': 'Duplicate page ID.',
  'pages.badOverlayPage': 'Invalid page for an object.',
  'pages.notFound': 'Page not found.',
  'pages.cropTooSmall': 'The crop must stay at least 20 × 20 mm.',
  'pages.rotationUnsupported': 'This page rotation is not supported.',
  'pages.atLeastOnePage': 'A PDF must have at least one page.',
  'pages.omittedReached': 'A chosen page refers to a page that is left out in a way the app cannot safely undo. Nothing was created.',
  'pages.omittedResources': 'A chosen page shares images or fonts with a page that is left out in a way the app cannot safely tell which of them belong to the chosen page. Nothing was created.',
  'pages.sourceMissing': 'The source data of a page is missing.',
  'pages.textMissing': 'Please enter some text first.',
  'pages.badPageSize': 'Invalid page size.',
  'pages.fileNoPages': 'The file has no pages.',
  'pages.chooseExtract': 'Please choose valid pages to extract.',

  'pages.rangeUnreadable': (part: string) => `The page range “${part}” cannot be read. Example: 2-5, 9`,
  'pages.rangeOutside': (part: string, total: number) => `The page range “${part}” lies outside 1 to ${total}.`,
  'pages.labelTextMissing': 'Please enter some text.',
  'pages.labelStart': 'The first number must be a whole number from 0.',
  'pages.labelFontSize': 'The font size must be between 4 and 72 pt.',
  'pages.labelMargin': 'The distance from the edge cannot be negative.',
  'pages.labelTooWide': (page: number) => `On page ${page} the text does not fit between the margins.`,

  'pages.watermarkFontSize': (min: number, max: number) => `The size must be between ${min} and ${max} pt.`,
  'pages.watermarkOpacity': 'The opacity must be between 5 and 100 %.',
  'pages.watermarkAngle': 'The slant must be between -90° and 90°.',
  'pages.watermarkColor': 'Please choose a colour.',
  'pages.watermarkTooBig': (page: number) => `The watermark does not fit on page ${page}. Please choose a smaller size or a shorter text.`,
  'pages.foilWatermark': 'Watermark',

  'pages.foilPage': (page: number) => `Page ${page}`,
  'pages.foilCommentDetail': (pin: number, page: number) => `#${pin} · Page ${page}`,
  'pages.foilComment': (text: string) => `Comment “${text}”`,
  'pages.foilCommentEmpty': 'Comment without text',
  'pages.foilSymbol': (text: string) => `Symbol ${text}`,
  'pages.foilSymbolEmpty': 'Symbol',
  'pages.foilTextbox': (text: string) => `Text box “${text}”`,
  'pages.foilTextboxEmpty': 'Text box without text',
  'pages.foilStamp': (name: string) => `Stamp “${name}”`,
  'pages.foilStampEmpty': 'Stamp',
  'pages.foilImage': (name: string) => `Image “${name}”`,
  'pages.foilImageEmpty': 'Image',
  'pages.foilRedaction': 'Pending redaction',
  'pages.foilRetext': 'Original text edited',
  'pages.foilField': (label: string) => `“${label}” filled in`,
  'pages.foilNewField': (name: string) => `Form field “${name}”`,
  'pages.foilFieldEmpty': 'Field filled in',
  'pages.foilFieldDetail': (page: number, value: string | boolean) =>
    `Page ${page} · ${value === true ? 'ticked' : value === false ? 'not ticked' : value}`,
  'pages.foilInk': 'Drawing',
  'pages.foilLabel': 'Page numbers, header and footer',
  'pages.foilLabelPages': (count: number) => `On ${count} pages`,
  'pages.foilDraftEditing': 'Original text · being edited',
  'pages.foilDraftChecking': 'Original text · being checked',
  'pages.foilDraftOpen': 'Original text · open',
  'pages.foilDraftDetail': (page: number, text: string) => `Page ${page} · “${text}”`,
  'pages.shape': (kind: ShapeKind) => SHAPES[kind],
  'pages.foilSummary': (kind: SummaryKind, count: number) => `${count} ${SUMMARY[kind][count === 1 ? 0 : 1]}`,
  'pages.foilCategory': (category: FoilCategory) => CATEGORIES[category],
  'pages.openDrafts': (count: number) => count === 1
    ? '1 open change from “Edit text” is not in the PDF yet and will not be exported.'
    : `${count} open changes from “Edit text” are not in the PDF yet and will not be exported.`,
  'pages.liftFailed': 'The earlier state of the edited pages could not be loaded. They show the current text.',

  'pages.fieldReadOnly': 'This PDF field is read-only.',
  'pages.badCheckbox': 'Invalid checkbox value.',
  'pages.fieldTooLong': 'The text is longer than the field allows.',
  'pages.badChoice': 'Invalid form choice.',

  'pages.noDocument': 'No document is open.',
  'pages.noDocumentShort': 'No document open.',
  'pages.stateChanged': 'Things have changed in the meantime. Please try again.',

  'pages.fileTooLarge': (bytes: number, max: number, keepsCurrent?: boolean) =>
    `At ${mebibytes(bytes)} the file is too large. Up to ${mebibytes(max)} is possible.${kept(keepsCurrent)}`,
  'pages.tooManyPages': (count: number, max: number, keepsCurrent?: boolean) =>
    `The document would have ${number(count)} pages. Up to ${number(max)} pages are possible.${kept(keepsCurrent)}`,
  'pages.sourcesTooLarge': (bytes: number, max: number, keepsCurrent?: boolean) =>
    `All source files together would be ${mebibytes(bytes)}. Up to ${mebibytes(max)} is possible.${kept(keepsCurrent)}`,
  'pages.fileEmpty': 'The file is empty.',
  'pages.pdfDamaged': 'The PDF file is damaged and cannot be read.',
  'pages.notPdf': 'The file is not a PDF.',
  'pages.openFailed': (fileName: string) => `“${fileName}” could not be opened.`,
  'pages.appPartMissing': 'Part of the app could not be loaded; the file is probably fine. Please reload the page once you are connected.',
  'pages.openKept': 'What you had open stays open.',
  'pages.leaveFailed': 'The open document could not be left safely.',
  'pages.passwordRequired': 'This PDF needs a password.',
  'pages.passwordWrong': 'The password is wrong. Try again or cancel.',
  'pages.decryptFailed': 'This PDF could not be decrypted. The file is damaged or uses a protection method that is not supported.',
  'pages.exportPasswordEmpty': 'Please enter an export password.',
  'pages.encryptFailed': 'The password-protected export failed. No file was downloaded. PDF/A files do not allow encryption.',

  'pages.ocrPrepareFailed': 'The page could not be prepared for recognition.',
  'pages.rasterTooLarge': 'The page is too large to rebuild safely as an image (300 dpi). Nothing has changed.',
  'pages.badRedactionArea': 'Invalid redaction area.',
  'pages.rasterFailed': 'The page could not be built as an image.',
  'pages.rasterSaveFailed': 'The image page could not be saved.',
  'pages.renderTooLarge': 'The page dimensions are invalid or too large to display safely.',
  'pages.renderBadZoom': 'Invalid zoom or pixel ratio for displaying the page.',

  'pages.columnCrossing': 'A word lies across a column boundary.',
  'pages.tableNoText': 'There is no selectable text in this area. For scans, use text recognition first.',
  'pages.tableTooManyWords': (count: number, max: number) => `The area holds ${count} words. Up to ${max} are possible. Please choose a smaller area.`,
  'pages.tableColumns': (count: number, max: number) => `The table would have ${count} columns. Up to ${max} are possible.`,
  'pages.tableRows': (count: number, max: number) => `The table would have ${count} rows. Up to ${max} are possible.`,
  'pages.tableCells': (count: number, max: number) => `The table would have ${count} cells. Up to ${max} are possible.`,
  'pages.tableFailed': 'The table could not be created.',
  'pages.tableTooLarge': 'The table is too large to export. Please choose a smaller area.',
  'pages.cellAmbiguous': 'Unclear: decimal separator or thousands separator?',
  'pages.cellWrongFormat': 'Does not match the chosen number format.',
  'pages.cellLongNumber': 'Long ID number stays text.',
  'pages.cellLeadingZero': 'Leading zero stays text.',
  'pages.cellFormula': 'Looks like a formula and stays text.',

  'pages.compressUnavailableHere': 'Image compression is not available in this browser.',
  'pages.compressUnavailable': 'Image compression is not available.',
  'pages.compressJpegFailed': 'JPEG compression failed.',
  'pages.badImageDimensions': 'Invalid image dimensions.',
  'pages.imagePagesInvalid': 'The document has no such pages. Please enter page numbers such as “1, 3-5”.',
  'pages.imagesTooLarge': 'Together the pictures would be too large for this device. Please choose fewer pages or a lower resolution. No file was saved.',
  'pages.imageRenderFailed': 'A page could not be saved as a picture. No file was saved.',
  'pages.damagedPng': 'Damaged PNG image.',
  'pages.damagedJpg': 'Damaged JPG image.',
  'pages.notPngJpg': 'Please choose a PNG or JPG image.',
  'pages.imageNoSize': 'The image has no valid size.',
  'pages.imageTooLarge': 'The image is larger than 50 MB. Please use a smaller PNG or JPG file.',
  'pages.imageTooManyPixels': 'The image has more than 40 megapixels. Please make it smaller first.',
  'pages.imageUnreadable': 'The image could not be read. Is the file damaged?',
  'pages.imageNotLoaded': 'The image could not be loaded on this device.',

  'pages.ocrGerman': 'German',
  'pages.ocrEnglish': 'English',
  'pages.ocrBoth': 'German and English',
  'pages.ocrModelUnavailable': 'The language model could not be loaded. Please check the connection to the app.',
  'pages.ocrModelDamaged': 'The language model is damaged and was not used.',
  'pages.ocrEngineFailed': 'Text recognition could not be started. Please try again.',
  'pages.ocrTimeout': 'Recognition took too long and was stopped.',

  'pages.draftImageMissing': 'Image data is missing from the saved state.',
  'pages.draftSourceMissing': 'The source data of a page is missing from the saved state.',
  'pages.draftPdfMissing': 'The PDF file is missing from the saved state.',

  // Scanning (core/scan/*, T39.10)
  'scan.cornersCrossed': 'The corners cross each other. Please drag them to the four corners of the sheet.',
  'scan.straightenFailed': 'The picture could not be straightened. Please try again.',
  'scan.pendingShot': 'Please add the current picture first or take it again.',
  'scan.cameraLost': 'The camera was interrupted, for example by the screen lock. The scanned pages are still here. Start the camera again or choose a photo.',
  'scan.finishFailed': 'The scanned pages could not be added. They are still here.',
  'scan.notOpened': 'The new PDF was not opened. The scanned pages are still here.',
  'scan.redactedPage': 'A redacted page is not straightened, so the redaction stays exactly as it is.',
  'scan.formPage': 'Pages with form fields are not straightened: the fields would be lost.',
  'scan.pageChanged': 'The page has changed in the meantime. Please choose “Straighten” again.',
}
