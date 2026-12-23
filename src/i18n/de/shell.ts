// The app's frame: page title, language switch, words used everywhere, the start page and the drafts.

export const meta = {
  title: 'PDF-Editor',
  description: 'PDFs im Browser ausfüllen, unterschreiben, kommentieren, schwärzen und ihren Text ändern. Die Datei verlässt dein Gerät nicht.',
}

export const language = {
  /** The switch's group name. */
  label: 'Sprache',
  de: 'Deutsch',
  en: 'English',
  /** Said once the language changed. */
  changed: 'Sprache: Deutsch',
}

export const common = {
  cancel: 'Abbrechen',
  close: 'Schließen',
  moreAbout: 'Mehr dazu',
  pages: (count: number) => `${count} ${count === 1 ? 'Seite' : 'Seiten'}`,
  edits: (count: number) => (count === 1 ? '1 Bearbeitung' : `${count} Bearbeitungen`),
  /** A file name the app could not read. */
  fallbackName: 'Dokument',
}

export const start = {
  title: 'Deine PDF verlässt dieses Gerät nicht.',
  openRegion: 'PDF öffnen und zuletzt bearbeitete PDFs',
  dropRelease: 'Loslassen zum Öffnen',
  dropHere: 'PDF hierher ziehen',
  or: 'oder',
  open: 'PDF öffnen',
  scan: 'Mit der Kamera scannen',
  opening: 'PDF wird geöffnet …',
  loading: 'Der Editor lädt noch, gleich geht es weiter …',
  cancelOpening: 'Öffnen abbrechen',
  recent: 'Zuletzt bearbeitet',
  noDrafts: 'Noch nichts bearbeitet. Sobald du eine PDF bearbeitest, steht sie hier mit ihrem Bearbeitungsstand, automatisch und verschlüsselt in diesem Browser gespeichert.',
  draftOpening: ' · wird geöffnet …',
  draftGo: 'Weiter',
  deleteDraft: 'Aus „Zuletzt bearbeitet“ entfernen',
  deleteDraftNamed: (name: string) => `„${name}“ aus „Zuletzt bearbeitet“ entfernen`,
  draftsHere: 'Diese Liste liegt nur in diesem Browser, verschlüsselt.',
  draftsMore: 'Name, Seiten und Inhalt jedes PDFs liegen verschlüsselt im Tresor (AES-GCM). Den Schlüssel gibt dein Passkey oder dein Passwort; ohne ihn kann sie niemand öffnen, auch nicht, wer dieses Gerätekonto nutzt.',
  lede: 'Du bearbeitest auf einer Folie über dem Original. Beim Export entsteht daraus ein echtes PDF mit deinen Änderungen.',
  stepOriginal: 'Original',
  stepOriginalNote: 'bleibt unverändert',
  stepFoil: 'Folie mit deinen Änderungen',
  stepFoilNote: 'jederzeit rückgängig zu machen',
  stepFinal: 'Fertiges PDF',
  stepFinalNote: 'Änderungen fest eingeschrieben',
  uspTitle: 'Vorhandenen Text wirklich ändern – nicht nur überdecken.',
  uspNote: 'Wo das nicht sicher geht, zum Beispiel bei signierten PDFs oder als Bild geschwärzten Seiten, sagen wir dir, warum.',
  demoLabel: 'Beispiel: Aus „Die Miete beträgt 850 Euro“ wird „Die Miete beträgt 870 Euro“.',
  demoBefore: 'Die Miete beträgt ',
  demoOld: '850',
  demoNew: '870',
  demoAfter: ' Euro.',
}

export const drafts = {
  today: (time: string) => `heute, ${time}`,
  yesterday: (time: string) => `gestern, ${time}`,
  menu: 'Zuletzt bearbeitete PDFs',
  menuEmpty: 'Zuletzt bearbeitete PDFs · keine',
  none: 'Noch keine PDFs bearbeitet.',
  /** Stored entries that are damaged or from a newer version: left out of the list, never deleted. */
  unreadable: (n: number) => n === 1 ? 'Ein Eintrag lässt sich nicht öffnen. Er bleibt gespeichert.' : `${n} Einträge lassen sich nicht öffnen. Sie bleiben gespeichert.`,
  changes: (count: number) => (count === 1 ? '1 Änderung' : `${count} Änderungen`),
  active: 'Aktiv',
  opening: 'Öffnet…',
  openNew: 'Neue PDF öffnen…',
}

/** In place of the app after a display error. */
export const crash = {
  title: 'Die Anzeige ist stehen geblieben',
  again: 'Die Anzeige ist wieder stehen geblieben',
  lede: 'In der App ist ein Fehler aufgetreten. Deine PDF-Datei selbst ist unverändert.',
  standing: {
    none: 'Es war kein PDF offen.',
    unchanged: 'An deinem PDF gab es nichts zu speichern.',
    saved: 'Deine Änderungen sind gespeichert, nur auf diesem Gerät. Nach „Neu laden“ steht das PDF unter „Zuletzt bearbeitet“.',
    saving: 'Deine Änderungen sind noch da und werden gerade gespeichert …',
    kept: 'Deine Änderungen sind noch da, aber nicht gespeichert. Mit „Erneut anzeigen“ arbeitest du damit weiter, „Neu laden“ verwirft sie.',
  },
  lostField: 'Verloren ist der Text, der in „Text ändern“ noch im Feld stand.',
  lostScan: 'Verloren sind die gescannten Seiten, die noch nicht übernommen waren.',
  lastStep: 'Vielleicht liegt es am letzten Schritt. Du kannst ihn zurücknehmen, mit „Wiederholen“ kommt er wieder.',
  show: 'Erneut anzeigen',
  showWithoutLast: 'Ohne den letzten Schritt anzeigen',
  reload: 'Neu laden',
  note: 'Offene Werkzeuge und Fenster sind danach geschlossen. Über den Fehler wird nichts verschickt.',
}
