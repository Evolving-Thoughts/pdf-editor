// Writes XLSX and ODS by hand: a table of plain values needs no spreadsheet library.
// Every text is stored as a string, so nothing from a PDF can become a formula,
// macro or link. Only cells marked as numbers are written as numbers.
import { strToU8, zipSync, type Zippable } from 'fflate'
import { TABLE_LIMITS } from './extract'
import { parseAmount, type AmountFormat, type NumberLocale, type TableCell } from './values'
import { MessageError, msg } from '../../i18n'

const SHEET_NAME = 'Tabelle1'

// XML 1.0 forbids these characters even when escaped; PDF text can contain them.
// eslint-disable-next-line no-control-regex
const stripInvalid = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
const xml = (text: string) => stripInvalid(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function columnName(index: number): string {
  let name = ''
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) name = String.fromCharCode(65 + (value - 1) % 26) + name
  return name
}

const numberOf = (cell: TableCell, locale: NumberLocale) => (cell.type === 'number' ? parseAmount(cell.text, locale) : null)

/** Numbers the formats of the amounts from 1, in the order `written` names them; the same format keeps its number. */
function formatBook(written: (format: AmountFormat) => string) {
  const known = new Map<string, AmountFormat>()
  return {
    number(format: AmountFormat): number {
      const name = written(format)
      if (!known.has(name)) known.set(name, format)
      return [...known.keys()].indexOf(name) + 1
    },
    entries: () => [...known],
  }
}

/** `#,##0.00\ "€"`: grouping, decimals and the literal currency on its side. */
function formatCode({ decimals, grouped, currency }: AmountFormat): string {
  const number = `${grouped ? '#,##0' : '0'}${decimals ? `.${'0'.repeat(decimals)}` : ''}`
  if (!currency) return number
  return currency.before ? `"${currency.text}"\\ ${number}` : `${number}\\ "${currency.text}"`
}
function xlsxStyles(codes: string[]): string {
  // Ids below 164 belong to the built-in formats.
  const formats = codes.map((code, index) => `<numFmt numFmtId="${164 + index}" formatCode="${xml(code)}"/>`).join('')
  const cells = codes.map((_, index) => `<xf numFmtId="${164 + index}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="${codes.length}">${formats}</numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${codes.length + 1}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${cells}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
}

/** Currencies a sign or code stands for beyond doubt; „$“ is used by many. */
const CURRENCIES: Partial<Record<string, string>> = { '€': 'EUR', '£': 'GBP', EUR: 'EUR', USD: 'USD', GBP: 'GBP', CHF: 'CHF' }
function odsStyle({ decimals, grouped, currency }: AmountFormat, index: number): string {
  const number = `<number:number number:decimal-places="${decimals}" number:min-integer-digits="1"${grouped ? ' number:grouping="true"' : ''}/>`
  const symbol = currency && `<number:currency-symbol>${xml(currency.text)}</number:currency-symbol>`, space = '<number:text> </number:text>'
  const format = !symbol ? `<number:number-style style:name="N${index}">${number}</number:number-style>`
    : `<number:currency-style style:name="N${index}">${currency.before ? symbol + space + number : number + space + symbol}</number:currency-style>`
  return `${format}<style:style style:name="Z${index}" style:family="table-cell" style:data-style-name="N${index}"/>`
}

function finished(bytes: Uint8Array): Uint8Array {
  if (bytes.length > TABLE_LIMITS.outputBytes) throw new MessageError(msg('pages.tableTooLarge'))
  return bytes
}

export function buildXlsx(rows: TableCell[][], locale: NumberLocale): Uint8Array {
  const formats = formatBook(formatCode)
  const sheetRows = rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((cell, columnIndex) => {
    const reference = `${columnName(columnIndex)}${rowIndex + 1}`, value = numberOf(cell, locale)
    if (value !== null) return `<c r="${reference}"${value.format ? ` s="${formats.number(value.format)}"` : ''}><v>${value.value}</v></c>`
    return cell.text ? `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${xml(cell.text)}</t></is></c>` : ''
  }).join('')}</row>`).join('')
  const styles = formats.entries().map(([code]) => code)
  const files: Zippable = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>${styles.length ? '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' : ''}</Types>`),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${SHEET_NAME}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>${styles.length ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' : ''}</Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`),
    ...(styles.length ? { 'xl/styles.xml': strToU8(xlsxStyles(styles)) } : {}),
  }
  return finished(zipSync(files, { level: 6, mtime: new Date(2000, 0, 1) }))
}

export function buildOds(rows: TableCell[][], locale: NumberLocale): Uint8Array {
  const formats = formatBook(format => JSON.stringify(format))
  const tableRows = rows.map(row => `<table:table-row>${row.map(cell => {
    const value = numberOf(cell, locale)
    if (value !== null) {
      const currency = value.format?.currency && CURRENCIES[value.format.currency.text], style = value.format ? ` table:style-name="Z${formats.number(value.format)}"` : ''
      const type = value.format?.currency ? `office:value-type="currency"${currency ? ` office:currency="${currency}"` : ''}` : 'office:value-type="float"'
      return `<table:table-cell${style} ${type} office:value="${value.value}"><text:p>${xml(cell.text)}</text:p></table:table-cell>`
    }
    return cell.text ? `<table:table-cell office:value-type="string"><text:p>${xml(cell.text)}</text:p></table:table-cell>` : '<table:table-cell/>'
  }).join('')}</table:table-row>`).join('')
  const styles = formats.entries().map(([, format], index) => odsStyle(format, index + 1)).join('')
  const mimetype = 'application/vnd.oasis.opendocument.spreadsheet'
  const files: Zippable = {
    // ODF requires this entry first and uncompressed.
    mimetype: [strToU8(mimetype), { level: 0 }],
    'META-INF/manifest.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="${mimetype}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`),
    'content.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ${styles ? 'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" ' : ''}office:version="1.2">${styles ? `<office:automatic-styles>${styles}</office:automatic-styles>` : ''}<office:body><office:spreadsheet><table:table table:name="${SHEET_NAME}">${tableRows}</table:table></office:spreadsheet></office:body></office:document-content>`),
  }
  return finished(zipSync(files, { level: 6, mtime: new Date(2000, 0, 1) }))
}
