// Yes/no questions in the confirm dialog.
export const confirm = {
  deleteDraftTitle: 'Aus „Zuletzt bearbeitet“ entfernen?',
  deleteDraftSubject: (name: string, details: string) => `„${name}“ · ${details}`,
  deleteDraftMessage: (closes: boolean) => `${closes ? 'Der Bearbeitungsstand wird mit allen Änderungen aus diesem Browser gelöscht und das Dokument geschlossen.' : 'Der Bearbeitungsstand wird mit allen Änderungen aus diesem Browser gelöscht.'} Das kann nicht rückgängig gemacht werden. Deine PDF-Datei selbst bleibt unberührt.`,
  deleteDraftConfirm: 'Entfernen',
  draftFallbackName: 'PDF',
  xfaTitle: 'Formular ausfüllen?',
  xfaMessage: 'In diesem Formular steckt zusätzlich ein XFA-Formular, eine ältere Technik. Damit du die Felder ausfüllen, schwärzen und Seiten ändern kannst, lässt die App es in ihrer Arbeitskopie weg. Automatische Berechnungen darin entfallen. Deine Datei bleibt unverändert.',
  xfaConfirm: 'Felder ausfüllen',
  xfaCancel: 'Unverändert öffnen',
  takeOverTitle: 'In einem anderen Tab geöffnet',
  takeOverSubject: (name: string) => `„${name}“`,
  takeOverMessage: 'Dieses PDF ist in einem anderen Tab dieses Browsers geöffnet. Ein PDF wird immer nur in einem Tab bearbeitet, damit keine zwei Fassungen entstehen. Beim Übernehmen speichert der andere Tab es und schließt es.',
  takeOverConfirm: 'Hier übernehmen',
  forceTitle: 'Der andere Tab antwortet nicht',
  forceMessage: 'Vielleicht hängt er oder wurde vom Browser angehalten. Übernimmst du trotzdem, öffnet sich hier der zuletzt gespeicherte Stand. Hatte der andere Tab noch Ungespeichertes, speichert er es, sobald er wieder läuft; dann stehen beide Fassungen in „Zuletzt bearbeitet“, nichts geht verloren.',
  forceConfirm: 'Trotzdem übernehmen',
}
