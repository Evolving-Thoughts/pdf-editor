// The vault (Tresor, T39.1): everything the app keeps in this browser lies encrypted in it.
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export const vault = {
  name: 'Tresor',
  setupTitle: 'Tresor einrichten',
  setupLead: 'Damit „Zuletzt bearbeitet“, deine Unterschrift und eigene Angaben in diesem Browser bleiben, legt die App sie verschlüsselt in einen Tresor. Den Schlüssel gibt dein Passkey: Fingerabdruck, Gesicht oder Geräte-PIN.',
  setupLeadPassword: 'Damit „Zuletzt bearbeitet“, deine Unterschrift und eigene Angaben in diesem Browser bleiben, legt die App sie verschlüsselt in einen Tresor. Dieser Browser kann aus einem Passkey keinen Schlüssel machen, deshalb schützt ein Passwort den Tresor.',
  /** The passkey failed or did not come up, and the person took the password. */
  setupLeadChosen: 'Damit „Zuletzt bearbeitet“, deine Unterschrift und eigene Angaben in diesem Browser bleiben, legt die App sie verschlüsselt in einen Tresor. Statt eines Passkeys schützt ihn dein Passwort.',
  passwordInstead: 'Stattdessen ein Passwort nehmen',
  lossPasskey: 'Geht der Passkey verloren, öffnet sich der Tresor nicht mehr: Gespeicherte PDFs sind dann weg, Unterschrift und Angaben gibst du neu ein. Deine PDF-Dateien selbst bleiben unberührt.',
  lossPassword: 'Vergisst du das Passwort, öffnet sich der Tresor nicht mehr: Gespeicherte PDFs sind dann weg, Unterschrift und Angaben gibst du neu ein. Die App kann es nicht wiederherstellen.',
  withPasskey: 'Mit Passkey einrichten',
  withPassword: 'Mit Passwort einrichten',
  passwordLabel: 'Passwort für den Tresor',
  passwordRepeat: 'Passwort wiederholen',
  passwordHint: 'Mindestens 8 Zeichen.',
  passwordShort: 'Das Passwort braucht mindestens 8 Zeichen.',
  passwordMismatch: 'Die beiden Passwörter sind verschieden.',
  notNow: 'Ohne Tresor weiter',
  /** Safari deletes a site's data after seven days without use unless it is installed on the home screen. */
  safari: 'In Safari bleibt der Tresor nur sicher erhalten, wenn die App installiert ist (Teilen → „Zum Home-Bildschirm“). Sonst löscht Safari ihn, wenn du die App sieben Tage nicht öffnest.',
  without: 'Ohne Tresor merkt sich die App nichts: Nach dem Schließen ist der Bearbeitungsstand weg, Unterschrift und Angaben gibst du jedes Mal neu ein. Bearbeiten und Exportieren gehen wie immer.',
  unlockTitle: 'Tresor entsperren',
  unlockLead: 'Zuletzt bearbeitete PDFs, deine Unterschrift und eigene Angaben liegen verschlüsselt in diesem Browser.',
  unlockPasskey: 'Mit Passkey entsperren',
  unlockPassword: 'Entsperren',
  unlocking: 'Wird entsperrt …',
  settingUp: 'Wird eingerichtet …',
  /** Some browsers (Brave on Android) neither show the passkey dialog nor report an error. */
  passkeySilent: 'Dein Gerät fragt nicht nach dem Passkey? Manche Browser zeigen den Dialog nicht. Dann nimm ein Passwort.',
  cancel: 'Abbrechen',
  problem: {
    cancelled: 'Abgebrochen. Der Passkey-Dialog wurde geschlossen.',
    wrongKey: 'Das passt nicht: Mit diesem Passwort oder Passkey öffnet sich der Tresor nicht.',
    noPrf: 'Dieser Passkey kann keinen Schlüssel geben. Richte den Tresor stattdessen mit einem Passwort ein.',
    unsupported: 'Dieser Browser kann keine Passkeys. Richte den Tresor stattdessen mit einem Passwort ein.',
    storage: 'Dieser Browser lässt kein Speichern zu, zum Beispiel beim privaten Surfen. Die App funktioniert, merkt sich aber nichts.',
    passkey: 'Der Passkey hat nicht geantwortet, zum Beispiel weil der Bildschirm gesperrt wurde. Versuch es noch einmal.',
    confirm: 'Der Passkey ist angelegt, hat aber den Schlüssel noch nicht gegeben. Tippe noch einmal auf „Mit Passkey einrichten“ und bestätige ihn.',
  },
  lock: 'Tresor sperren',
  reset: 'Tresor zurücksetzen …',
  resetTitle: 'Tresor zurücksetzen?',
  resetMessage: 'Alle PDFs in „Zuletzt bearbeitet“, die gemerkte Unterschrift und deine eigenen Angaben werden aus diesem Browser gelöscht. Das kann nicht rückgängig gemacht werden. Danach richtest du den Tresor neu ein. Deine PDF-Dateien selbst bleiben unberührt.',
  resetConfirm: 'Alles löschen',
  resetDone: 'Tresor zurückgesetzt. Es liegt nichts mehr in diesem Browser.',
  /** In the file menu under „Zuletzt bearbeitet“. */
  noneNote: 'Kein Tresor eingerichtet: Die App merkt sich nichts in diesem Browser.',
  setUp: 'Tresor einrichten',
  lockedNote: 'Zuletzt bearbeitete PDFs liegen verschlüsselt im Tresor.',
  unlock: 'Entsperren',
  /** Phones, on the button beside „Nicht gespeichert“; its full name is `unlockTitle`. */
  short: 'Tresor',
  openNote: 'Verschlüsselt in diesem Browser.',
  /** The footer while a document is open and nothing is saved. */
  lineNone: 'Nicht gespeichert – beim Schließen gehen die Änderungen verloren',
  /** Phones, beside that line: „Jetzt speichern“ in one word. */
  saveShort: 'Speichern',
  /** „Mehr dazu“ and „Details“ while there is no vault. */
  nothingKept: 'Noch merkt sich die App nichts in diesem Browser. Erst wenn du etwas speicherst oder deine Unterschrift merken lässt, fragt sie, wie sie es verschlüsseln soll.',
  lineLocked: 'Nicht gespeichert – der Tresor ist gesperrt',
  lineBriefNone: 'Nicht gespeichert',
  unsavedTitle: 'Änderungen nicht gespeichert',
  unsavedMessage: 'Die Änderungen an diesem PDF sind nicht gespeichert und gehen verloren, wenn du es verlässt. Mit „Abbrechen“ bleibst du hier und kannst es vorher speichern oder exportieren.',
  unsavedConfirm: 'Änderungen verwerfen',
  /** Data from before T39.1. */
  leftovers: (what: string) => `Aus einer früheren Version liegen noch unverschlüsselt in diesem Browser: ${what}.`,
  leftoverDrafts: (n: number) => count(n, 'PDF', 'PDFs'),
  leftoverSignature: 'eine Unterschrift',
  leftoverStamps: (n: number) => count(n, 'eigener Stempel', 'eigene Stempel'),
  leftoverFailed: (names: string) => `Blieb unverschlüsselt, weil es sich nicht lesen ließ: ${names}.`,
  leftoverSignatureName: 'Unterschrift',
  leftoverStampsName: 'eigene Stempel',
  encryptLeftovers: 'In den Tresor legen',
  deleteLeftovers: 'Löschen …',
  moving: 'Wird verschlüsselt …',
  deleteLeftoversTitle: 'Unverschlüsselte Daten löschen?',
  deleteLeftoversMessage: (what: string) => `${what} werden aus diesem Browser gelöscht, ohne sie in den Tresor zu legen. Das kann nicht rückgängig gemacht werden. Deine PDF-Dateien selbst bleiben unberührt.`,
  deleteLeftoversConfirm: 'Löschen',
  leftoversDeleted: 'Unverschlüsselte Daten gelöscht.',
  leftoversMoved: 'Alles liegt jetzt verschlüsselt im Tresor.',
  /** Own stamps without an open vault. */
  stampsNotKept: 'Ohne geöffneten Tresor gilt der Stempel nur bis zum Schließen.',
  /** The open vault was found gone (the browser deleted its data, or a reset in another tab). */
  lost: 'Der Tresor ist in diesem Browser nicht mehr da, zum Beispiel weil der Browser seine Daten gelöscht hat. Das offene PDF bleibt, wird aber nicht mehr gespeichert: Exportiere es, um es zu behalten.',
}
