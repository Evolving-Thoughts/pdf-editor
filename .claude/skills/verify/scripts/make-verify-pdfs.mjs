// Writes the PDFs for clicking through the app by hand into qa-artifacts/verify/ (gitignored).
// Run from the repository root: node .claude/skills/verify/scripts/make-verify-pdfs.mjs
// Built the same way as the smokes in scripts/*-smoke.mjs (pdf-lib, Helvetica, A4), so what works here works there.
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { deflateSync } from 'node:zlib'

const out = resolve('qa-artifacts/verify')
mkdirSync(out, { recursive: true })
const A4 = [595, 842]

/** Three pages of contract text: stamps, pins, signatures, groups, moving objects between pages, search, redaction, Text ändern. */
async function contract() {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const body = { size: 11, font, lineHeight: 15 }
  for (let n = 1; n <= 3; n++) {
    const page = doc.addPage(A4)
    page.drawText(n === 1 ? 'Mietvertrag' : `Mietvertrag, Seite ${n}`, { x: 50, y: 780, size: 20, font: bold })
    // Two paragraphs one line apart: lengthening the first one needs „Absätze darunter nach unten“.
    page.drawText([
      'Zwischen Anna Weber (Vermieterin) und Lena Hoffmann (Mieterin)',
      'wird folgender Mietvertrag über die Wohnung in der Gartenstraße 12',
      'in Tübingen geschlossen.',
    ].join('\n'), { x: 50, y: 730, ...body })
    page.drawText([
      'Die Miete beträgt 780 Euro im Monat und ist bis zum dritten Werktag',
      'auf das Konto DE89 3704 0044 0532 0130 00 zu überweisen.',
    ].join('\n'), { x: 50, y: 670, ...body })
    page.drawText('Ort, Datum ____________________     Unterschrift ____________________', { x: 50, y: 160, ...body })
  }
  return doc.save()
}

/** A form with a text field and a checkbox: Ausfüllen, Export, reopen. */
async function form() {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage(A4)
  const fields = doc.getForm()
  page.drawText('Anmeldung', { x: 50, y: 780, size: 20, font })
  page.drawText('Name', { x: 50, y: 712, size: 11, font })
  fields.createTextField('name').addToPage(page, { x: 130, y: 700, width: 300, height: 24 })
  page.drawText('Newsletter', { x: 50, y: 662, size: 11, font })
  fields.createCheckBox('newsletter').addToPage(page, { x: 130, y: 656, width: 18, height: 18 })
  return doc.save()
}

/** A small PNG (160 × 80, teal with a white band) for „Bild einfügen“, built by hand so no image tool is needed. */
function picture(width = 160, height = 80) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = bytes => bytes.reduce((c, b) => crcTable[(c ^ b) & 0xff] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc(body) >>> 0, 8 + data.length)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8) // 8 bit, RGB
  const rows = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) {
    const band = y > height * 0.4 && y < height * 0.6
    for (let x = 0; x < width; x++) rows.set(band ? [255, 255, 255] : [20, 120, 120], y * (width * 3 + 1) + 1 + x * 3)
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

for (const [name, bytes] of [['mietvertrag-3-seiten.pdf', await contract()], ['formular.pdf', await form()], ['bild.png', picture()]]) {
  writeFileSync(join(out, name), bytes)
  console.log(`${join(out, name)} created`)
}
