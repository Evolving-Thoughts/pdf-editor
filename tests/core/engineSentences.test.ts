import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { engineText } from '../../src/i18n/engine'
import { engineSentences } from '../../src/i18n/en/engine'

// Every German sentence the redaction engine writes (src/core/redaction/*, ADR-005) needs an English one (T30.2).
const ENGINE = new URL('../../src/core/redaction/', import.meta.url)
const GERMAN_WORD = /[äöüÄÖÜß]|\b(ein|eine|einer|eines|einem|einen|der|die|das|den|dem|des|ist|sind|hat|haben|nicht|kein|keine|keinen|keiner|ohne|mit|und|oder|wird|werden|wurde|zu|auf|aus|von|im|in|nutzt|fehlt|seite|seiten|schrift|schriften|bild|inhalt|datei|bereich|anmerkung|maske|datenstrom|schriftprogramm|vorhersagefilter|schablone|kurve|unbekannte?[rs]?)\b/i
/** Also a sentence without a known word: capital first, three words or more, a full stop at the end. */
const SENTENCE = /^[A-ZÄÖÜ]\S*\s+\S+\s+.*\.$/s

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

const engineLiterals = () => {
  const files = readdirSync(fileURLToPath(ENGINE)).filter(name => name.endsWith('.ts'))
  return new Set(files.flatMap(name => germanLiterals(readFileSync(new URL(name, ENGINE), 'utf8'), name)))
}
const slots = (text: string) => text.split('{}').length - 1

describe('engine sentences in English', () => {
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

  it('has an English sentence for every German sentence of the engine', () => {
    const found = engineLiterals()
    expect(found.size).toBeGreaterThan(200)
    expect([...found].filter(sentence => !(sentence in engineSentences))).toEqual([])
  })

  it('keeps no sentence the engine no longer writes', () => {
    const found = engineLiterals()
    expect(Object.keys(engineSentences).filter(sentence => !found.has(sentence))).toEqual([])
  })

  it('keeps every value and speaks plain English', () => {
    for (const [german, english] of Object.entries(engineSentences)) {
      expect(slots(english), german).toBe(slots(german))
      expect(english, german).not.toMatch(/[äöüÄÖÜß!]/)
      expect(engineText(german, 'de')).toBe(german)
    }
  })

  it('carries values into the English sentence', () => {
    expect(engineText('Tabelle glyf reicht über das Schriftprogramm hinaus.', 'en')).toBe('Table glyf extends beyond the font program.')
    expect(engineText('Schrift ABCDEF+Arial hat ungültige Breiten.', 'en')).toBe('Font ABCDEF+Arial has invalid widths.')
    expect(engineText('Ein Type1-Charstring nutzt den Operator 12 33.', 'en')).toBe('A Type1 charstring uses the operator 12 33.')
    expect(engineText('Operator d hat ungültige Werte.', 'en')).toBe('Operator d has invalid values.')
    expect(engineText('Operator Tz hat ungültige Werte.', 'en')).toBe('Operator Tz has invalid values.')
  })

  it('says composed sentences part by part', () => {
    expect(engineText('Schriften können nicht bereinigt werden: Arial, Schrift. Es wurde nichts angewendet.', 'en'))
      .toBe('Fonts cannot be cleaned: Arial, Font. Nothing was applied.')
    expect(engineText('Ein Datenstrom ist nicht lesbar (Ein LZW-Datenstrom ist beschädigt.).', 'en'))
      .toBe('A data stream cannot be read (An LZW data stream is damaged.).')
    expect(engineText('Seite 2 › Anmerkung 1 (Widget) › Maske', 'en')).toBe('Page 2 › Annotation 1 (Widget) › Mask')
    expect(engineText('Seite 2 › Anmerkung 1 (Widget) /N', 'en')).toBe('Page 2 › Annotation 1 (Widget) /N')
    expect(engineText('Seite 3 › Type3 7 › /Im0', 'en')).toBe('Page 3 › Type3 7 › /Im0')
    expect(engineText('Bereich auf Seite 4', 'en')).toBe('Area on page 4')
  })

  it('leaves unknown sentences and German as they came', () => {
    expect(engineText('Something the engine never wrote.', 'en')).toBe('Something the engine never wrote.')
    expect(engineText('Schrift ABCDEF+Arial hat ungültige Breiten.', 'de')).toBe('Schrift ABCDEF+Arial hat ungültige Breiten.')
  })
})
