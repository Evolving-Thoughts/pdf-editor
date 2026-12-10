// Yes/no questions in the confirm dialog.
export const confirm = {
  deleteDraftTitle: 'Aus „Zuletzt bearbeitet“ entfernen?',
  deleteDraftSubject: (name: string, details: string) => `„${name}“ · ${details}`,
  deleteDraftMessage: (closes: boolean) => `${closes ? 'Der Bearbeitungsstand wird mit allen Änderungen aus diesem Browser gelöscht und das Dokument geschlossen.' : 'Der Bearbeitungsstand wird mit allen Änderungen aus diesem Browser gelöscht.'} Das kann nicht rückgängig gemacht werden. Deine PDF-Datei selbst bleibt unberührt.`,
  deleteDraftConfirm: 'Entfernen',
  draftFallbackName: 'PDF',
}
