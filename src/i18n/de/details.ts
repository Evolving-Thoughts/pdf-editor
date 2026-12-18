// T39.3: own details, kept only in the vault and put into fields only with a click.
export const details = {
  title: 'Eigene Angaben',
  open: 'Eigene Angaben …',
  lead: 'Liegen nur verschlüsselt im Tresor. Beim Ausfüllen schlägt die App passende Angaben vor; eingesetzt wird nur, was du anklickst.',
  kinds: {
    name: 'Name', firstName: 'Vorname', lastName: 'Nachname', street: 'Straße und Hausnummer', postalCode: 'PLZ', city: 'Ort',
    address: 'Anschrift', birthDate: 'Geburtsdatum', email: 'E-Mail', phone: 'Telefon', iban: 'IBAN', other: 'Weitere Angabe',
  },
  kind: 'Art',
  label: 'Bezeichnung',
  labelHint: 'z. B. Steuer-ID',
  value: 'Wert',
  add: 'Angabe hinzufügen',
  remove: (what: string) => `${what} entfernen`,
  save: 'Speichern',
  cancel: 'Abbrechen',
  saved: 'Eigene Angaben gespeichert.',
  notSaved: 'Die Angaben ließen sich nicht speichern.',
  unreadable: 'Die gespeicherten Angaben ließen sich nicht lesen. Sie bleiben unverändert.',
  needsVault: 'Eigene Angaben liegen nur im Tresor. Ohne geöffneten Tresor wird nichts gespeichert.',
  suggest: 'Eigene Angaben einsetzen',
  insert: (value: string, what: string) => `${value} einsetzen (${what})`,
}
