// Eigene Angaben (T39.3, framework-free, ADR-004): a short list of one's own details, kept only sealed in the vault (T39.1).
// Filling in a field, the details that fit its name are offered; only a click puts one in.
import { readItem, writeItem } from './vault/items'
import type { VaultSession } from './vault/vault'

export type DetailKind = 'name' | 'firstName' | 'lastName' | 'street' | 'postalCode' | 'city' | 'address' | 'birthDate' | 'email' | 'phone' | 'iban' | 'other'
export const DETAIL_KINDS: readonly DetailKind[] = ['name', 'firstName', 'lastName', 'street', 'postalCode', 'city', 'address', 'birthDate', 'email', 'phone', 'iban', 'other']

/** One detail; `label` names an „other“ one („Steuer-ID“) and is what fields are matched with for it. */
export interface Detail { id: string; kind: DetailKind; label: string; value: string }

/** Words in a field's name or caption that ask for a kind of detail, German and English, lower case. Order matters: the
 *  first kind that fits wins, so „Vorname“ is a first name before it is a name. */
const WORDS: readonly [DetailKind, RegExp][] = [
  ['email', /e-?mail|mail/],
  ['iban', /iban|kontonummer|bankverbindung|account number/],
  ['birthDate', /geburtsdatum|geboren|geb\.|date of birth|birth ?date|\bdob\b/],
  ['phone', /telefon|tel\.|handy|mobil|phone|mobile/],
  ['postalCode', /\bplz\b|postleitzahl|postal ?code|zip/],
  ['firstName', /vorname|first ?name|given name/],
  ['lastName', /nachname|familienname|last ?name|surname|family name/],
  ['street', /straße|strasse|str\.|hausnummer|street/],
  ['city', /\bort\b|wohnort|stadt|city|town/],
  ['address', /anschrift|adresse|address/],
  ['name', /name/],
]

/** The kind of detail a field asks for, from its name and caption; null when nothing fits. */
export function kindFor(caption: string): DetailKind | null {
  const text = caption.toLowerCase()
  return WORDS.find(([, words]) => words.test(text))?.[0] ?? null
}

/**
 * The details to offer for a field: those of the kind it asks for, then „other“ ones whose label is in its caption. A field
 * without a caption (a free text box) gets every detail. Empty values are never offered.
 */
export function detailsFor(caption: string | null, details: readonly Detail[]): Detail[] {
  const filled = details.filter(detail => detail.value.trim())
  if (caption === null) return filled
  const text = caption.toLowerCase()
  const kind = kindFor(caption)
  const nameParts = kind === 'name' ? ['firstName', 'lastName'] : []
  return filled.filter(detail => detail.kind === kind || nameParts.includes(detail.kind)
    || (detail.kind === 'other' && !!detail.label.trim() && text.includes(detail.label.trim().toLowerCase())))
}

export function parseDetails(text: string | null): Detail[] {
  if (!text) return []
  try {
    const list: unknown = JSON.parse(text)
    if (!Array.isArray(list)) return []
    return list.filter((entry): entry is Detail => typeof entry?.id === 'string' && DETAIL_KINDS.includes(entry.kind)
      && typeof entry.label === 'string' && typeof entry.value === 'string')
  } catch {
    return []
  }
}

/** checking: the vault is being read. locked: no open vault, nothing is shown or stored. ready: the details. failed: the
 *  sealed entry could not be read (it stays as it is). */
export type DetailsState =
  | { kind: 'locked' }
  | { kind: 'checking' }
  | { kind: 'ready'; details: Detail[] }
  | { kind: 'failed' }

/** The own details of this browser, read while the vault is open; saving needs an open vault and never writes elsewhere. */
export class DetailsSession {
  state: DetailsState = { kind: 'locked' }
  private readonly listeners = new Set<() => void>()
  private readonly vault: Pick<VaultSession, 'handle' | 'require'>
  private reading = 0
  constructor(vault: Pick<VaultSession, 'handle' | 'require'>) {
    this.vault = vault
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  getState = (): DetailsState => this.state

  /** The vault opened or closed: read the details again, or forget them. */
  async refresh(): Promise<void> {
    const attempt = ++this.reading
    const handle = this.vault.handle
    if (!handle) { this.set({ kind: 'locked' }); return }
    this.set({ kind: 'checking' })
    try {
      const details = parseDetails(await readItem(handle, 'profile'))
      if (attempt === this.reading) this.set({ kind: 'ready', details })
    } catch {
      if (attempt === this.reading) this.set({ kind: 'failed' })
    }
  }

  /** Stores the list sealed; throws `VaultClosedError` without an open vault, and then nothing is stored. */
  async save(details: readonly Detail[]): Promise<void> {
    const handle = this.vault.require()
    const kept = details.map(({ id, kind, label, value }) => ({ id, kind, label: label.trim(), value: value.trim() })).filter(detail => detail.value)
    await writeItem(handle, 'profile', JSON.stringify(kept))
    this.reading++
    this.set({ kind: 'ready', details: kept })
  }

  private set(state: DetailsState) {
    this.state = state
    for (const listener of this.listeners) listener()
  }
}
