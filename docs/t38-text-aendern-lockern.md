# T38 — Text ändern auf mehr Seiten

Ziel: „Text ändern“ erlaubt so viel, wie sicher geht. Gesperrt bleiben signierte, verschlüsselte und XFA-PDFs sowie als Bild geschwärzte Seiten. Alle Garantien aus `docs/t16-source-text.md` gelten weiter.

## Befunde vor dem Umbau (Stand `ca2b278`)

Geprüft mit einer erzeugten Formular-PDF (Absatz, Textfeld `name`, Kontrollkästchen `agree`, Feld `shared` mit Widgets auf Seite 1 und 2) und mit dem Code. `fw9.pdf` taugt nicht als Beleg: Sie ist ein XFA-Formular mit `/Perms` (Nutzungsrechte) und bleibt zu Recht gesperrt, der Worker lehnt sie schon als verschlüsselt/signiert ab.

### Formulare

Die Sperre sitzt nur in `sourceTextRefusal` (`page.hasForms`, dokumentweit gesetzt: ein Feld irgendwo sperrt jede Seite). Der Worker selbst kann Formularseiten: Widgets sind geschützte Hindernisse, er schreibt nur Inhaltsstrom und Ressourcen der Seite. Der Absatz lässt sich ändern, die Felder bleiben im neuen Quellstand an ihrer Stelle und ausfüllbar.

Was wirklich bricht, ist der Weg danach. Nach der Änderung zeigt die Seite auf neue Quell-Bytes (`sourceId` = Revision):

1. **Eingetragene Werte gehen verloren.** Feldwerte sind nach Quelle und Name verschlüsselt (`formKey(sourceId, name)`). Was vor der Änderung eingetragen war (`["original","name"]`), gilt für die Seite nicht mehr: Anzeige und Export zeigen wieder den Wert aus der Datei (`Ada` statt `Erika`, Häkchen weg). Jede weitere Änderung derselben Seite wiederholt das.
2. **Felder über mehrere Seiten zerfallen.** Der Export baut das Dokument neu (`keepsPageTree` ist falsch, sobald eine Seite nicht aus `original` kommt) und führt die Formulare beider Quellen zusammen. Aus `shared` werden `shared` (Seite 2, neuer Wert) und `shared_2` (Seite 1, alter Wert): zwei Felder, die nichts mehr voneinander wissen. Berechnungen und Skripte, die den Namen kennen, finden die Kopie nicht.
3. **Das ganze Dokument wird neu gebaut.** Auch ohne Formular: Eine einzige Textänderung schaltet vom Weitergeben der Datei auf den Neubau, mit allem, was der Neubau nur nachbildet (Gliederung, Tags, Metadaten).

Lage und Ausfüllbarkeit der Felder blieben im Versuch erhalten. „Verrutschen“ ist nicht belegt, „Inhalt verlieren“ schon (Punkt 1 und 2).

**Folgerung:** Der Export setzt den geänderten Inhalt einer Seite in ihre Ursprungsdatei zurück (Inhaltsstrom und Ressourcen), statt die Revision als eigene Datei einzubauen. Feldwerte hängen an der Ursprungsquelle (`revisionOf ?? sourceId`), nicht an der Revision. Dann bleibt das Formular ein Formular, und ein Dokument ohne Seitenumbau wird wieder weitergegeben statt neu gebaut.

### Präzise geschwärzte Seiten

- Gesperrt nur durch `sourceTextRefusal` (`page.redacted`). Die Quelle ist eine normale PDF mit entferntem Inhalt und eingemalten Balken.
- Der Worker kennt die Schwärzungsbereiche nicht. Die Balken sind gemalte Flächen; ob er sie als Hindernis oder als Hintergrund liest, hängt vom Stream ab. Neue Zeilen könnten also unter einen Bereich laufen, „Absätze nachrücken“ könnte einen Absatz darunter schieben. Das wäre Text unter einem schwarzen Balken: unsichtbar, aber auswählbar.
- Die Export-Freigabe fängt das schon heute: `checkAppliedRedactions` (in `src/core/pdf/redactionPipeline.ts`, nicht in `src/core/redaction/`) prüft beim Export die Seiten, wie sie dann stehen, mit der unabhängigen Gegenprüfung und meldet Reste („residue“, muss bestätigt werden). Sie wird nicht schwächer, wenn die Sperre fällt, solange die Seite ihren Rahmen behält.
- Die Schriften sind nach dem Schwärzen gesäubert: Zeichen, die nirgends mehr gezeigt wurden, haben keinen Umriss und keine Breite mehr. Text ändern nimmt nur Zeichen, die die Schrift wirklich enthält; entfernte Zeichen kommen so nicht zurück.

**Folgerung:** Die angewendeten Bereiche (`redaction.areas` im Rahmen `redaction.frame`) gehen als harte Hindernisse an den Worker, wie Anmerkungen. Bild-geschwärzte Seiten bleiben gesperrt (dort gibt es keinen Text).

### Zugeschnittene Seiten

- Der App-Zuschnitt (`page.box`, `cropped`) steht nicht in den Quell-Bytes. Der Worker prüft gegen MediaBox und CropBox der Quelle; neuer Text könnte in den weggeschnittenen Teil laufen und wäre dann unsichtbar.
- Kanten-Prüfung und Platzberechnung laufen über eine Liste von Grenzen (`limits`). Der sichtbare Ausschnitt passt als weitere Grenze hinein.

### Gedrehte und skalierte Seiten

- Zwei Arten: App-Drehung (Seitenverwaltung, nur `page.rotation`) und PDF-eigenes `/Rotate` (steht in der Quelle, `page.rotation` übernimmt es). Ebenso `UserUnit`.
- Der Worker rechnet im ungedrehten Nutzerraum der Quelle. Drehung und `UserUnit` ändern dort nichts; er lehnt `/Rotate` ≠ 0 und `UserUnit` ≠ 1 nur vorsorglich ab.
- Die Vorschau in Text ändern zeichnet die Quell-Bytes mit PDF.js: App-Drehung fehlt dort ohnehin (ungedreht), `/Rotate` und `UserUnit` stecken in `sourceTransform`. Editor, Auswahl und Abdeckung rechnen aber mit `x + t[4]`, `t[5] - y`, also nur ohne Drehung und mit Maßstab 1. Die Vorschau muss die Seite daher ungedreht und ohne `UserUnit` zeichnen.
- `editAreas` (Sperren durch Folie und vorgemerkte Schwärzungen) rechnet Anzeige- in Quellkoordinaten nur mit einer Verschiebung um. Für gedrehte oder skalierte Seiten muss es die Drehung und den Maßstab mitnehmen (wie `exportPdf`/`userBox`).
- Export: Der Neubau setzt Drehung, Zuschnitt und `UserUnit` pro Seite; die Revision ändert nur Inhalt im Nutzerraum. Passt.
