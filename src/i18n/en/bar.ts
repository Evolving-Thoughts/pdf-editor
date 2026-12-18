import type * as De from '../de/bar'

const place = (what: string) => `While the tool is on, Enter places ${what} in the middle of the visible page.`

export const tools: typeof De.tools = {
  text: { label: 'Fill in', hint: 'Write text on the page, for example into a form field', place: place('a text box') },
  sign: { label: 'Sign', short: 'Sign', hint: 'Draw or type a signature, remember it and place it on the page', place: 'Once a signature is ready, Enter places it in the middle of the visible page.' },
  comment: { label: 'Comment', short: 'Note', hint: '{Click|Tap} on the page to place a note', place: place('a note') },
  sourceText: { label: 'Edit text', hint: 'Change existing text in the same font' },
  rect: { label: 'Rectangle', hint: 'Drag out a rectangle', place: place('a rectangle') },
  ellipse: { label: 'Ellipse', hint: 'Drag out an ellipse', place: place('an ellipse') },
  line: { label: 'Line', hint: 'Draw a line', place: place('a line') },
  arrow: { label: 'Arrow', hint: 'Draw an arrow', place: place('an arrow') },
  image: { label: 'Insert image', hint: 'Insert a PNG or JPG image{ · also by drag and drop|}' },
  symbol: { label: 'Symbol', hint: '{Click|Tap} to place a check mark or another symbol', place: place('the symbol') },
  stamp: { label: 'Stamp', hint: 'Choose a stamp and {click|tap} to place it', place: place('the stamp') },
  field: { label: 'Form field', hint: 'Draw a text field or checkbox, move and name it; check suggestions' },
  marker: { label: 'Highlight', hint: 'Drag the highlighter over text', place: place('a highlight') },
  pen: { label: 'Pen', hint: 'Draw freely, with your finger or the mouse' },
  eraser: { label: 'Eraser', hint: 'Erase freehand lines' },
  redact: { label: 'Redact', hint: 'Mark areas for redaction', place: place('a redaction area') },
  table: { label: 'Export table', hint: 'Save a table from a page as XLSX or ODS' },
  ocr: { label: 'Recognize text', hint: 'Recognize text in scanned pages (OCR)' },
  help: { label: 'Help', hint: 'Short guides to every task, from filling in to exporting, with search' },
}

export const shapeTools: typeof De.shapeTools = {
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  line: 'Line',
  arrow: 'Arrow',
  marker: 'Highlighter',
}

export const moreGroups: typeof De.moreGroups = {
  shapes: 'Shapes',
  insert: 'Insert',
  draw: 'Draw',
  content: 'Page content',
  help: 'Help',
}

export const bar: typeof De.bar = {
  help: 'Help',
  helpTip: 'Short guides, with search',
  search: 'Search',
  searchTip: 'Search the document (Ctrl/⌘+F)',
  history: 'History',
  undo: 'Undo',
  undoTip: 'Undo (Ctrl+Z)',
  redo: 'Redo',
  redoTip: 'Redo (Ctrl+Y)',
  foilCount: edits => `On the foil: ${edits}`,
  foilWord: 'Foil · ',
  zoom: 'Zoom',
  zoomOut: 'Zoom out',
  zoomIn: 'Zoom in',
  fitWidth: 'Fit to width',
  fitWidthShort: 'Width',
  recentNamed: name => `Recent: ${name}`,
  recentTip: hint => `${hint} · recently from “More”`,
  recentWord: 'Recent',
  closePages: 'Close page management',
  tools: 'Tools',
  task: 'Task',
  export: 'Export',
  sign: 'Sign',
  signSaved: 'Place saved signature',
  signNew: 'New signature',
  signDelete: 'Delete saved signature …',
  more: 'More',
  moreTools: 'More tools',
  moreTip: 'More tools: shapes, pen, redact, table and more',
  moreTipKeys: 'More tools: shapes, pen, redact, table and more, each with its own key',
  file: 'File',
}

export const fileMenu: typeof De.fileMenu = {
  open: 'Open PDF …',
  scan: 'Scan …',
  scanDetail: 'Take paper with the camera, straighten it and add it as pages.',
  drafts: 'Recent PDFs …',
  saving: 'Saving …',
  save: 'Save now',
  saveDetail: 'Also happens automatically and stays on this device. The PDF file is only made when you export.',
  saveKeys: 'Ctrl+S',
  pages: 'Manage pages',
  info: 'Document info …',
  labels: 'Page numbers, header and footer …',
  watermark: 'Watermark …',
  shortcuts: 'Keyboard shortcuts …',
  highlightFields: 'Highlight fields',
  highlightFieldsDetail: 'Give the PDF’s fillable fields a coloured background',
}
