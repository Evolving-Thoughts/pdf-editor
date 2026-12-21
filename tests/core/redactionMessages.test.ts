import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { errorText, msg, say, setLocale } from '../../src/i18n'
import { redactionCore } from '../../src/i18n/de/core/redaction'
import { Fallback } from '../../src/core/redaction/removePlan'
import { VerifyError } from '../../src/core/redaction/streams'

// The redaction engine (src/core/redaction/*, ADR-005) names its texts by key, like the rest of the core: no German
// sentence of its own, so no sentence can reach people untranslated.
const ENGINE = new URL('../../src/core/redaction/', import.meta.url)
const SOURCES = new URL('../../src/', import.meta.url)
const GERMAN_WORD = /[äöüÄÖÜß]|\b(ein|eine|einer|eines|einem|einen|der|die|das|den|dem|des|ist|sind|hat|haben|nicht|kein|keine|keinen|keiner|ohne|mit|und|oder|wird|werden|wurde|zu|auf|aus|von|im|in|nutzt|fehlt|seite|seiten|schrift|schriften|bild|inhalt|datei|bereich|anmerkung|maske|datenstrom|schriftprogramm|vorhersagefilter|schablone|kurve|unbekannte?[rs]?)\b/i
/** Also a sentence without a known word: capital first, three words or more, a full stop at the end. */
const SENTENCE = /^[A-ZÄÖÜ]\S*\s+\S+\s+.*\.$/s

/**
 * German literals the engine keeps, by file: where the verifier found something („Seite 2 › Anmerkung 1 (Widget) › Maske“),
 * the texts of its findings (never shown, the verifier stays as it is), labels of unnamed fonts and internal keys.
 */
const KEPT: Record<string, readonly string[]> = {
  'canary.ts': ['Ein Datenstrom ist nicht lesbar.', 'Datei'],
  'fontCheck.ts': ['Schriftprogramm', 'Schriftprogramm ohne benutzte Schrift'],
  'fontClean.ts': ['Schrift', 'Inhalt'],
  'fonts.ts': ['Schrift'],
  'images.ts': ['Schablone in anderer Farbe', 'Bild mit Alternativbildern'],
  'paint.ts': ['Formulare sind zu tief verschachtelt.', 'Inhalt nicht lesbar.', 'Text ohne gewählte Schrift.', 'Text nicht lesbar.', 'Type3-Glyphe nicht lesbar.', 'Zu viele Zeichenanweisungen für die Prüfung.', '{} › Maske', '{} › Anmerkung {} ({})'],
  'removeStructure.ts': ['Seite'],
  'residues.ts': ['Datei'],
  'verify.ts': ['Datei', 'Die Datei ist verschlüsselt.', 'Bereich auf Seite {}', 'Der Bereich passt zu keiner Seite der Datei.', 'Seite {}'],
}

/** String and template literals with German text; `${…}` becomes `{}`. Comments and module paths are not literals here. */
function germanLiterals(source: string, file = 'source.ts'): string[] {
  const found: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
    let text: string | undefined
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text
    else if (ts.isTemplateExpression(node)) text = node.head.text + node.templateSpans.map(span => `{}${span.literal.text}`).join('')
    if (text !== undefined && (GERMAN_WORD.test(text) || SENTENCE.test(text))) found.push(text)
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true))
  return found
}

const sourceFiles = (dir: URL): URL[] => readdirSync(fileURLToPath(dir), { withFileTypes: true })
  .flatMap(entry => entry.isDirectory() ? sourceFiles(new URL(`${entry.name}/`, dir)) : /\.tsx?$/.test(entry.name) ? [new URL(entry.name, dir)] : [])

describe('redaction texts by key', () => {
  it('finds sentences in literals, not in comments or names', () => {
    const source = [
      "// Ein Kommentar ist kein Satz.",
      "import { x } from './datei'",
      "const key = 'FontFile2', name = PDFName.of('Widths')",
      "throw new VerifyError(`Eine neue Tabelle ${tag} ist kaputt.`)",
      "fail('Neuer Satz bleibt stehen.')",
    ].join('\n')
    expect(germanLiterals(source)).toEqual(['Eine neue Tabelle {} ist kaputt.', 'Neuer Satz bleibt stehen.'])
  })

  it('writes no German sentence of its own, only the labels and finding texts it keeps', () => {
    const files = readdirSync(fileURLToPath(ENGINE)).filter(name => name.endsWith('.ts'))
    const found = Object.fromEntries(files.map(name => [name, [...new Set(germanLiterals(readFileSync(new URL(name, ENGINE), 'utf8'), name))]]).filter(([, texts]) => texts.length))
    expect(found).toEqual(KEPT)
  })

  it('keeps no key the code no longer names', () => {
    const named = new Set(sourceFiles(SOURCES).flatMap(file => [...readFileSync(file, 'utf8').matchAll(/['`](redaction\.[\w.]+)['`]/g)].map(match => match[1])))
    expect(Object.keys(redactionCore).filter(key => !named.has(key))).toEqual([])
  })

  it('carries values into the English text', () => {
    expect(say(msg('redaction.program.tableExtendsBeyondFontProgram', 'glyf'), 'en')).toBe('Table glyf extends beyond the font program.')
    expect(say(msg('redaction.font.hasInvalidWidths', 'ABCDEF+Arial'), 'en')).toBe('Font ABCDEF+Arial has invalid widths.')
    expect(say(msg('redaction.type1.charstringUsesOperator12', 33), 'en')).toBe('A Type1 charstring uses the operator 12 33.')
    expect(say(msg('redaction.content.operatorHasInvalidValues', 'd'), 'en')).toBe('Operator d has invalid values.')
    expect(say(msg('redaction.content.operatorHasInvalidValues', 'Tz'), 'de')).toBe('Operator Tz hat ungültige Werte.')
  })

  it('says a text inside another one in the same language', () => {
    const inner = msg('redaction.stream.cannotReadBecause', msg('redaction.stream.lzwDataStreamDamaged'))
    expect(say(inner, 'de')).toBe('Ein Datenstrom ist nicht lesbar (Ein LZW-Datenstrom ist beschädigt.).')
    expect(say(inner, 'en')).toBe('A data stream cannot be read (An LZW data stream is damaged.).')
    expect(say(msg('export.plan.raster', [4], msg('redaction.fallback.type3Geometry.one')), 'en'))
      .toBe('Page 4 becomes an image: It contains a font whose characters the app cannot measure safely. Text on this page can no longer be selected or searched afterwards.')
  })

  it('names an unnamed font in the chosen language', () => {
    expect(say(msg('export.fontsFailed', [{ name: null, pages: [2] }], []), 'de')).toMatch(/^Es wurde nichts angewendet\. Die Schrift „Schrift“ \(Seite 2\)/)
    expect(say(msg('export.fontsFailed', [{ name: null, pages: [2] }], []), 'en')).toMatch(/^Nothing was applied\. The app cannot clean the font “Font” \(page 2\)/)
  })

  it('a failure of the engine keeps the German sentence as its message and is said in the chosen language', () => {
    const failure = new VerifyError(msg('redaction.stream.tooLargeForCheck'))
    expect(failure.message).toBe('Ein Datenstrom ist zu groß für die Prüfung.')
    expect(new Fallback('image-filter', msg('redaction.stream.predictorFilter')).message).toBe('Vorhersagefilter')
    setLocale('en')
    try { expect(errorText(failure, '')).toBe('A data stream is too large for the check.') } finally { setLocale('de') }
  })
})
