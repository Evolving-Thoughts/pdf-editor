// German and English (T30.2) without a library: one typed dictionary per language, German the reference. Framework-free, so
// the core can name its texts by key (ADR-004) and the interface says them in the chosen language.
import { de } from './de'
import type { Dict } from './dict'
import { en } from './en'
import { engineText } from './engine'
import { getLocale, type Locale } from './locale'

export type { Dict } from './dict'
export { getLocale, intlLocale, LOCALES, setLocale, startLocale, saveLocale, subscribeLocale, type Locale } from './locale'

const DICTIONARIES: Record<Locale, Dict> = { de, en }

export const dictionary = (locale: Locale): Dict => DICTIONARIES[locale]

/** The texts in the current language: `t.start.title`, `t.common.pages(3)`. Read at the moment of use, never kept in a constant. */
export const t: Dict = new Proxy({} as Dict, {
  get: (_, key) => DICTIONARIES[getLocale()][key as keyof Dict],
  ownKeys: () => Reflect.ownKeys(DICTIONARIES[getLocale()]),
  getOwnPropertyDescriptor: (_, key) => Reflect.getOwnPropertyDescriptor(DICTIONARIES[getLocale()], key),
})

type Core = Dict['core']
export type CoreKey = keyof Core
type ArgsOf<K extends CoreKey> = Core[K] extends (...args: infer A) => string ? A : []

/** A text of the core, named by key with its values; `say` words it. */
export type Msg = { [K in CoreKey]: { readonly key: K; readonly args: ArgsOf<K> } }[CoreKey]

const plain = new Map<CoreKey, Msg>()

/** Texts without values are the same object each time, so two answers can be compared with `===`. */
export function msg<K extends CoreKey>(key: K, ...args: ArgsOf<K>): Msg {
  if (args.length) return Object.freeze({ key, args }) as Msg
  let shared = plain.get(key)
  if (!shared) plain.set(key, shared = Object.freeze({ key, args: [] }) as unknown as Msg)
  return shared
}

/** The text in the current language. */
export function say(message: Msg, locale: Locale = getLocale()): string {
  const entry = DICTIONARIES[locale].core[message.key] as string | ((...args: unknown[]) => string)
  return typeof entry === 'function' ? entry(...message.args) : entry
}

export const isMsg = (value: unknown): value is Msg =>
  typeof value === 'object' && value !== null && 'key' in value && 'args' in value

/** A text that is either said already or still a key. */
export type Text = string | Msg
export const sayText = (value: Text): string => (typeof value === 'string' ? value : say(value))

/** A failure of the core that people read: its message is the German sentence (logs, tests), `msg` is said in the chosen language. */
export class MessageError extends Error {
  readonly msg: Msg
  constructor(message: Msg) {
    super(say(message, 'de'))
    this.name = 'MessageError'
    this.msg = message
  }
}

/** What a caught failure says to people: a core text in the chosen language, an engine sentence translated, else `fallback`. */
export function errorText(problem: unknown, fallback: string): string {
  if (problem instanceof MessageError) return say(problem.msg)
  if (problem instanceof Error && problem.message) return engineText(problem.message)
  return fallback
}
