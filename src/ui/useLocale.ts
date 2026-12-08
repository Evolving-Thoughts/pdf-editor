import { useSyncExternalStore } from 'react'
import { dictionary, getLocale, saveLocale, setLocale, startLocale, subscribeLocale, type Locale } from '../i18n'

/** The current language; a component that calls it draws again when the language changes. */
export const useLocale = (): Locale => useSyncExternalStore(subscribeLocale, getLocale)

const storage = () => { try { return window.localStorage } catch { return undefined } }

/** The page says its language, title and description in the chosen language (screen readers, tabs, hyphenation). */
function applyToDocument(locale: Locale) {
  const words = dictionary(locale).meta
  document.documentElement.lang = locale
  document.title = words.title
  document.querySelector('meta[name="description"]')?.setAttribute('content', words.description)
}

/** Once before the first render: the stored choice, else the browser's language. */
export function startLanguage() {
  setLocale(startLocale(storage(), navigator.language))
  applyToDocument(getLocale())
  subscribeLocale(() => applyToDocument(getLocale()))
}

/** The switch: changes the language now and keeps it for this device and browser. */
export function chooseLanguage(locale: Locale) {
  saveLocale(storage(), locale)
  setLocale(locale)
}
