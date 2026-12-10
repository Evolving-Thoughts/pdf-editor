// Which language the app speaks (T30.2), framework-free (ADR-004): the browser's language first, a choice made in the app
// after that, kept per device and browser.

export type Locale = 'de' | 'en'
export const LOCALES: readonly Locale[] = ['de', 'en']
export const LOCALE_KEY = 'pdf-editor.locale'

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>

/** `de`, `de-AT`, `de-CH` … speak German; every other language English. */
export const localeOfLanguage = (language: string | undefined): Locale => (/^de(?:-|$)/i.test(language ?? '') ? 'de' : 'en')

const isLocale = (value: unknown): value is Locale => LOCALES.includes(value as Locale)

/** A choice stored on this device wins over the browser's language. */
export function startLocale(storage: KeyValueStorage | undefined, language: string | undefined): Locale {
  try {
    const stored = storage?.getItem(LOCALE_KEY)
    if (isLocale(stored)) return stored
  } catch { /* a refusing browser speaks the browser's language */ }
  return localeOfLanguage(language)
}

/** A refusing browser keeps the choice until the page reloads. */
export function saveLocale(storage: KeyValueStorage | undefined, locale: Locale): void {
  try {
    storage?.setItem(LOCALE_KEY, locale)
  } catch { /* stays for this visit */ }
}

/** For dates and numbers. */
export const intlLocale = (locale: Locale): string => (locale === 'de' ? 'de-DE' : 'en-GB')

let current: Locale = 'de'
const listeners = new Set<() => void>()

/** German until `setLocale` runs, so tests read the reference language. */
export const getLocale = (): Locale => current

export function setLocale(locale: Locale): void {
  if (locale === current) return
  current = locale
  listeners.forEach(listener => listener())
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
