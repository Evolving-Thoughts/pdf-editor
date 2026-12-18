import { afterEach, describe, expect, test } from 'vitest'
import { de } from '../../src/i18n/de'
import { en } from '../../src/i18n/en'
import * as deCore from '../../src/i18n/de/core'
import { errorText, getLocale, MessageError, msg, say, setLocale, t } from '../../src/i18n'
import { localeOfLanguage, LOCALE_KEY, saveLocale, startLocale } from '../../src/i18n/locale'

/** Every key path down to the texts, with „()“ for texts with values. */
function keyPaths(node: unknown, prefix = ''): string[] {
  if (typeof node === 'string') return [prefix]
  if (typeof node === 'function') return [`${prefix}()`]
  return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) => keyPaths(value, prefix ? `${prefix}.${key}` : key))
}

afterEach(() => setLocale('de'))

describe('dictionaries (T30.2)', () => {
  test('German and English have the same keys, and texts with values in both', () => {
    expect(keyPaths(en).sort()).toEqual(keyPaths(de).sort())
  })

  test('no English text is empty or still German', () => {
    const texts = (node: unknown): string[] => typeof node === 'string' ? [node] : typeof node === 'object' && node ? Object.values(node).flatMap(texts) : []
    for (const text of texts(en)) {
      expect(text.trim()).not.toBe('')
      expect(text).not.toMatch(/[äöüß]/i)
    }
  })

  test('no text says that what the app keeps in this browser stays unencrypted (T39.1: only in the vault)', () => {
    const texts = (node: unknown): string[] => typeof node === 'string' ? [node] : typeof node === 'object' && node ? Object.values(node).flatMap(texts) : []
    const unlock = (d: typeof de) => d.pages.password.warningBefore + d.pages.password.warningStrong + d.pages.password.warningAfter
    for (const text of [...texts(de), unlock(de)]) expect(text).not.toMatch(/(Arbeitskopie|Bearbeitungsst|Zuletzt bearbeitet)[^.]*bleiben\s+unverschlüsselt/i)
    for (const text of [...texts(en), unlock(en)]) expect(text).not.toMatch(/(working copy|recent PDFs)[^.]*stay\s+unencrypted/i)
  })

  test('the core parts share no key, so none hides another', () => {
    const parts = deCore.coreParts.map(part => Object.keys(part))
    expect(new Set(parts.flat()).size).toBe(parts.flat().length)
    expect(Object.keys(deCore.core).length).toBe(parts.flat().length)
  })
})

describe('language', () => {
  test('a German browser language speaks German, every other English', () => {
    expect(localeOfLanguage('de')).toBe('de')
    expect(localeOfLanguage('de-AT')).toBe('de')
    expect(localeOfLanguage('DE-ch')).toBe('de')
    expect(localeOfLanguage('en-US')).toBe('en')
    expect(localeOfLanguage('fr')).toBe('en')
    expect(localeOfLanguage('dex')).toBe('en')
    expect(localeOfLanguage(undefined)).toBe('en')
  })

  test('a stored choice wins over the browser', () => {
    const store = new Map<string, string>()
    const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value) } }
    expect(startLocale(storage, 'de-DE')).toBe('de')
    saveLocale(storage, 'en')
    expect(store.get(LOCALE_KEY)).toBe('en')
    expect(startLocale(storage, 'de-DE')).toBe('en')
    store.set(LOCALE_KEY, 'fr')
    expect(startLocale(storage, 'de-DE')).toBe('de')
  })

  test('a refusing browser still gets a language', () => {
    const refusing = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
    expect(startLocale(refusing, 'en-GB')).toBe('en')
    expect(() => saveLocale(refusing, 'de')).not.toThrow()
  })

  test('texts follow the current language', () => {
    expect(getLocale()).toBe('de')
    expect(t.start.open).toBe('PDF öffnen')
    setLocale('en')
    expect(t.start.open).toBe('Open PDF')
    expect(t.common.pages(2)).toBe('2 pages')
  })

  test('a core text is a key, said in the language of the moment', () => {
    const reason = msg('lock.noPages')
    expect(say(reason)).toBe('Das Dokument hat keine Seiten.')
    setLocale('en')
    expect(say(reason)).toBe('The document has no pages.')
    expect(msg('lock.noPages')).toBe(reason)
  })
})

describe('failures', () => {
  test('a core failure keeps the German sentence as its message and is said in the chosen language', () => {
    const failure = new MessageError(msg('lock.noPages'))
    expect(failure.message).toBe('Das Dokument hat keine Seiten.')
    setLocale('en')
    expect(errorText(failure, 'fallback')).toBe('The document has no pages.')
    expect(errorText('not an error', 'fallback')).toBe('fallback')
    expect(errorText(new Error('plain'), 'fallback')).toBe('plain')
  })
})
