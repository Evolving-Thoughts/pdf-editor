import type { Dict } from '../dict'

export const details: Dict['details'] = {
  title: 'Own details',
  open: 'Own details …',
  lead: 'Kept only encrypted in the vault. While you fill in, the app suggests fitting details; only what you click is put in.',
  kinds: {
    name: 'Name', firstName: 'First name', lastName: 'Last name', street: 'Street and number', postalCode: 'Postcode', city: 'City',
    address: 'Address', birthDate: 'Date of birth', email: 'Email', phone: 'Phone', iban: 'IBAN', other: 'Other detail',
  },
  kind: 'Kind',
  label: 'Label',
  labelHint: 'e.g. tax ID',
  value: 'Value',
  add: 'Add a detail',
  remove: (what: string) => `Remove ${what}`,
  save: 'Save',
  cancel: 'Cancel',
  saved: 'Own details saved.',
  notSaved: 'The details could not be saved.',
  unreadable: 'The saved details could not be read. They stay as they are.',
  needsVault: 'Own details are kept only in the vault. Without an open vault nothing is saved.',
  suggest: 'Insert own details',
  insert: (value: string, what: string) => `Insert ${value} (${what})`,
}
