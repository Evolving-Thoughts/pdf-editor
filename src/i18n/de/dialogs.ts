// Yes/no questions in the confirm dialog.
export const confirm = {
  deleteDraftTitle: 'Entwurf löschen?',
  deleteDraftSubject: (name: string, details: string) => `„${name}“ · ${details}`,
  deleteDraftMessage: (closes: boolean) => `${closes ? 'Der Entwurf wird mit allen Änderungen von diesem Gerät gelöscht und das Dokument geschlossen.' : 'Der Entwurf wird mit allen Änderungen von diesem Gerät gelöscht.'} Das kann nicht rückgängig gemacht werden. Deine PDF-Datei selbst bleibt unberührt.`,
  deleteDraftConfirm: 'Entwurf löschen',
  draftFallbackName: 'Entwurf',
}
