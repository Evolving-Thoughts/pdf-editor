# pdf-editor

PDFs im Browser ausfüllen, unterschreiben, kommentieren, schwärzen und ihren Text ändern, lokal auf dem Gerät. Dieses Glossar legt fest, wie die Dinge heißen, in der Oberfläche, im Code und in Specs. Hinter jedem Begriff steht, wie ihn die englische Oberfläche nennt (`src/i18n/en`).

## Dokument

**Original** (EN: original):
Die geöffnete PDF-Datei, wie sie geladen wurde. Sie wird nie überschrieben, nur beim Export neu geschrieben.
_Avoid_: Quelle, Vorlage

**Folie** (EN: foil):
Alles, was der Nutzer über das Original legt: Textfelder, Unterschriften, Stempel, Zeichnungen, Kommentare, Textmarker, vorgemerkte Schwärzungen.
_Avoid_: Overlay (in Texten für Nutzer), Ebene

**Folie abheben** (EN: lift the foil):
Eine reine Ansicht des Originals ohne die Folie. Sie ändert nichts.
_Avoid_: Vorschau, Original anzeigen

**Seitenpunkt** (EN: page point):
Eine Lage auf einer Seite in PDF-Einheiten (1/72 Zoll), Ursprung unten links, y nach oben, unabhängig vom Zoom.
_Avoid_: Koordinate (ohne Angabe des Systems)

**Textpunkt** (EN: text point):
Eine Lage auf einer Seite in PDF-Einheiten wie der Seitenpunkt, aber mit Ursprung oben links und y nach unten, so wie die App den Seitentext liest. Unabhängig vom Zoom. Ein Textpunkt ist kein Seitenpunkt: Beide gelten erst nach dem Umrechnen füreinander.
_Avoid_: Seitenpunkt (für Lagen aus dem Seitentext)

**Bildschirmpunkt** (EN: screen point):
Eine Lage in CSS-Pixeln im Fenster, Ursprung oben links, y nach unten, abhängig vom Zoom.

**Leseposition** (EN: reading position):
Die Stelle im Dokument, die der Nutzer gerade liest. Sie bleibt beim Zoomen, beim Öffnen von Panels und beim Wechsel der Ansicht erhalten.
_Avoid_: Scrollposition

**Seitentext** (EN: page text):
Der Text einer Seite, wie die App ihn aus dem Dokument liest: Zeichen mit ihrer Lage, Wörter, Fülllinien. Er wird pro Stand des Dokuments einmal gelesen und gilt nicht mehr, sobald sich das Dokument ändert.
_Avoid_: Textebene (das ist die markierbare Schicht über der Seite)

**Seitensprung** (EN: page jump):
Ein Fehler: Die Leseposition springt, ohne dass der Nutzer gescrollt hat.

**Seitenverwaltung** (EN: manage pages):
Seiten zuschneiden, auf A4 bringen, gerade rücken, löschen, auszugsweise speichern und einfügen.

**Scannen** (EN: scan):
Papier mit der Kamera (oder als Foto) aufnehmen, die Blattkanten finden, das Blatt gerade rücken und die Seiten als neues PDF öffnen oder einfügen. Kamerabilder bleiben im Arbeitsspeicher; gespeichert werden sie nur als Seiten des Dokuments.
_Avoid_: Import, Fotografieren

**Ecken** (EN: corners):
Die vier Punkte eines Blatts im Bild (oben links, oben rechts, unten rechts, unten links), die die App findet und die man nachzieht; aus ihnen entsteht die gerade Seite.
_Avoid_: Eckpunkte, Kanten (Kanten sind die Seiten des Blatts zwischen den Ecken)

**Gerade rücken** (EN: straighten):
Ein Bild perspektivisch so umrechnen, dass das Blatt zwischen seinen Ecken eine gerade, rechteckige Seite wird. Für eine Seite im Dokument ein Befehl mit einem Rückgängig-Schritt; die Seite wird dabei ein Bild, ihr erkannter Text fällt weg.
_Avoid_: Entzerren, Deskew

**Zuletzt bearbeitet** (EN: recent PDFs):
Die automatisch in diesem Browser gespeicherten PDFs mit ihrem Bearbeitungsstand, nur im Tresor. Sortiert nach der letzten Änderung; bloßes Öffnen ändert die Reihenfolge nicht.
_Avoid_: Entwurf

**Tresor** (EN: vault):
Der verschlüsselte Speicher dieses Browsers: Alles, was die App sich merkt (Zuletzt bearbeitet, gemerkte Unterschrift, eigene Stempel, eigene Angaben), liegt nur in ihm. Der Schlüssel kommt aus einem Passkey, nur wo das nicht geht oder nicht zustande kommt aus einem Passwort; er bleibt im Speicher des Tabs. Eingerichtet wird er erst, wenn zum ersten Mal etwas gemerkt werden soll. Zustände: kein Tresor, gesperrt, wird entsperrt, offen, gescheitert. Nach dem Neuladen gesperrt. „Tresor zurücksetzen“ löscht alles darin.
_Avoid_: Safe, verschlüsselter Speicher, Schlüsselbund

**Altdaten** (EN: unencrypted data from an earlier version):
Was eine Version vor dem Tresor unverschlüsselt gespeichert hat. Die Startseite nennt es; es wird in den Tresor gelegt (Eintrag für Eintrag, Klartext erst danach gelöscht) oder auf Wunsch gelöscht, nie still.

**Dokument wechseln** (EN: switch document):
Ein anderes PDF öffnen oder das gezeigte schließen. Vorher wird gefragt, ob ungesicherte Arbeit verloren gehen darf. Danach beginnt alles, was zu einem Dokument gehört, neu.

**Arbeitsplatz** (EN: workspace, nur im Code):
Alle Sitzungen des Editors zusammen (Dokument, Seiten, Suche, Text ändern, Folie abheben, Ansicht, Editor-Modus, vorgemerkte Schwärzungen), einmal erzeugt und mit der Dokument-Sitzung verbunden (`src/core/workspace.ts`). Die Oberfläche erzeugt einen und gibt ihn frei, wenn die App geht.
_Avoid_: Workspace (der Seitenbereich in der Oberfläche heißt im CSS so)

## Bearbeiten

**Werkzeug** (EN: tool):
Was ein Klick oder Tipp auf die Seite gerade tut (Auswählen, Ausfüllen, Signieren, Notiz, Markieren, Schwärzen, Zeichnung …).
_Avoid_: Modus (für das Werkzeug allein)

**Editor-Modus** (EN: editor mode):
Der ganze Zustand dessen, was der Editor gerade anbietet: Werkzeug, geöffnete Auswahl (Stempel, Symbol, Unterschrift), Ansicht (Dokument, Text ändern, Seitenverwaltung, Zuschnitt, Folie abheben).

**Einzeltaste** (EN: single-key shortcut):
Ein Kürzel aus einer Taste ohne Strg/Alt, das ein Werkzeug wählt. Ab Werk aus.
_Avoid_: Hotkey

**Gesperrt / nicht da** (EN: locked / absent):
Die eine Antwort, ob Werkzeuge gerade nutzbar sind. *Gesperrt* heißt: Knopf und Einzeltaste sagen, warum (Folie abgehoben, Seiten werden aktualisiert, vorgemerkte Schwärzung vor einer anderen Ansicht). Konnten die Seiten nicht aktualisiert werden, bleiben nur Rückgängig und Wiederholen frei. Was bei abgehobener Folie ankommt (ein Bild gewählt oder hineingezogen, alles Eingefügte), legt die Folie wieder auf und wird gesetzt; andere Sperren gelten auch dafür, ebenso die offene Seitenverwaltung und ein Dokument ohne Seiten, und sie sagen ihren Grund. *Nicht da* heißt: Es gibt gerade keine Werkzeuge (kein Dokument, Seitenverwaltung); Tasten bleiben dann stumm.

**Formularfeld** (EN: form field):
Ein Feld zum Ausfüllen, das auf der Folie liegt, bis der Export es als echtes AcroForm-Feld schreibt: Textfeld oder Ankreuzfeld, mit einem Namen aus seiner Beschriftung. Gesetzt mit dem Werkzeug „Formularfeld“ oder aus einem Feldvorschlag. Die eigenen Felder einer Formular-PDF heißen ebenso; sie liegen nicht auf der Folie.
_Avoid_: Textfeld (das ist der Text auf der Folie)

**Feldvorschlag** (EN: field suggestion):
Eine Stelle, an der die App auf einer Seite ohne eigene Felder ein Formularfeld vermutet (Linie neben einer Beschriftung, Kästchen, leere Tabellenzelle, „Name: ____“). Gestrichelt gezeigt und noch keine Änderung am Dokument; erst Hineinschreiben, Ankreuzen oder Übernehmen macht daraus ein Formularfeld (ein Rückgängig-Schritt). Verworfene kommen auf der Seite nicht wieder.

**Wartende Buchstaben** (EN: held letters):
Kurz nach einem Druck auf die Seite wechseln Buchstaben kein Werkzeug, weil gleich ein Feld den Fokus bekommen kann. Weitertippen hält sie, eine Pause, Esc, Tab oder ein Druck daneben gibt sie frei.

**Seitenobjekt** (EN: object):
Ein einzelnes Ding auf der Folie, das man wählen, verschieben und löschen kann.
_Avoid_: Element, Item

**Zeichnung** (EN: drawing):
Eine freie Stiftlinie. Keine Unterschrift.
_Avoid_: Strich, Stroke (in Texten für Nutzer)

**Unterschrift** (EN: signature):
Eine im Unterschrift-Dialog gezeichnete oder getippte Unterschrift, die gesetzt wird.

**Kommentar** (EN: comment, note):
Eine Notiz an einem Seitenpunkt, auf der Seite als **Pin** (EN: pin) sichtbar.
_Avoid_: Annotation (in Texten für Nutzer)

**Textmarker** (EN: highlight):
Eine farbige Hervorhebung über Text, gesetzt aus einer Textauswahl oder von Hand gezogen und auf die Zeilen eingerastet. Gehört zum Text darunter und bleibt immer auf seiner Seite.

**Gruppe** (EN: group):
Mehrere Seitenobjekte einer Seite, die zusammen gewählt sind und zusammen verschoben, getragen oder gelöscht werden. Eine Gruppe besteht entweder aus Folie oder aus Schwärzungsbereichen, nie aus beidem.

**Auf Seite verschieben** (EN: move to page):
Ein Seitenobjekt oder eine Gruppe wechselt die Seite, durch Ziehen über den Seitenrand oder über das Seitenfeld in seiner Leiste. Ein Schritt für Rückgängig. Was an Text gebunden ist, bleibt auf seiner Seite.
_Avoid_: kopieren (das Objekt zieht um, es entsteht keine Kopie)

**Setzen** (EN: place):
Ein neues Seitenobjekt mit dem aktiven Werkzeug auf einen Seitenpunkt bringen, per Klick oder per Enter.

**Einfügestelle** (EN: paste spot):
Wohin Strg+V etwas bringt: der Seitenpunkt unter dem Mauszeiger; sonst die *gewählte Stelle*, also der letzte Klick auf freies Papier einer Seite, solange Seite und Dokument dieselben sind; sonst die Mitte des sichtbaren Teils der sichtbaren Seite. Das Eingefügte sitzt mit seiner Mitte dort; wiederholtes Einfügen an dieselbe Stelle rückt jeweils ein Stück weiter. Eine eingefügte PDF-Datei bringt ihre Seiten hinter die Seite der Einfügestelle.

**Wasserzeichen** (EN: watermark):
Eine Zeile Text (auf Wunsch mit Datum), schräg, farbig und durchscheinend, mittig über allen oder gewählten Seiten, wie sie zu sehen sind. Sie gehört zur Folie und wird beim Export fest in die Seiten geschrieben. Auf der Seite lässt sie sich nicht wählen oder verschieben, nur in ihrem Dialog setzen, ändern und entfernen, je ein Rückgängig-Schritt. Sie liegt über allem und sperrt keinen Absatz für Text ändern.
_Avoid_: Stempel (das ist ein Bild, das man setzt und verschiebt), Overlay

**Fokusziel** (EN: focus goal):
Wohin der Fokus nach einer Aktion geht, benannt statt als Element: ein Seitenobjekt, der Gruppenrahmen, ein Befehl der Leiste, der Schwärzen-Hauptknopf, Exportieren, die Seite. Eine Regel ordnet jedem Ergebnis ein Ziel zu; der Fokus scrollt dabei nie (kein Seitensprung).

## Text ändern

**Text ändern** (EN: Edit text):
Das echte Umschreiben von Text des Originals, Absatz für Absatz.
_Avoid_: Originaltext-Korrektur, Source Text (in Texten für Nutzer)

**Absatz** (EN: paragraph):
Ein zusammenhängender Textblock des Originals, die Einheit, die Text ändern öffnet und prüft.

**Entwurf** (EN: draft):
Eine noch nicht übernommene Änderung an einem Absatz. Ein Entwurf ändert das Dokument nicht.
_Avoid_: Draft, offene Änderung; Entwurf für gespeicherte PDFs, siehe Zuletzt bearbeitet

**Prüfung** (EN: check):
Der automatische Test, ob ein Entwurf in den Absatz passt („Geprüft · passt“ oder „Passt nicht“).

**Text-ändern-Sitzung** (EN: Edit text session):
Alles, was vom Öffnen bis zum Beenden von Text ändern gilt: die Entwürfe mit ihrem eigenen Rückgängig, die Prüfungen der Reihe nach (eine zur Zeit), die gezeigte Seite mit ihrer Analyse, die Prüfung eines Fragments und die Suche nach fehlenden Schriftzeichen. Beenden wartet auf laufende Prüfungen, fragt, bevor ein Entwurf oder ein geändertes Fragment verloren geht, und bricht dann alles ab, was noch läuft; erst eine bestandene Prüfung ändert das Dokument.

**Fragment** (EN: fragment):
Text ohne nachgewiesenen Absatz. Er wird im Seitenfeld geändert und beim Verlassen in einer Kopie der Seite geprüft.

**Sperre** (EN: lock):
Ein Absatz ist gesperrt, wenn ein Seitenobjekt ihn überdeckt. Text ändern bietet ihn dann nicht an. Ein Wasserzeichen sperrt nichts.

**Seitengrenzen** (EN: page bounds):
Was die App zu den Grenzen der PDF selbst hinzufügt, wenn Text ändern prüft: der sichtbare Ausschnitt einer zugeschnittenen Seite und die angewendeten Schwärzungsbereiche einer genau geschwärzten Seite. Neuer Text bleibt im Ausschnitt und läuft nicht in einen Bereich, wie bei Formularfeldern und Links. Ganz gesperrt bleiben nur signierte und verschlüsselte PDFs, XFA-Formulare und als Bild geschwärzte Seiten.

## Schwärzen

**Schwärzungsbereich** (EN: redaction area):
Ein Rechteck auf einer Seite, unter dem beim Anwenden alles entfernt wird.
_Avoid_: Balken (vor dem Anwenden), Box

**An Text gebunden** (EN: tied to text):
Ein Schwärzungsbereich, der aus einer Textauswahl oder einem Suchtreffer entstanden ist. Er lässt sich auf der Seite verschieben und ändern, aber nicht auf eine andere Seite verschieben, wie der Textmarker.

**Von Hand gesetzt** (EN: drawn):
Ein Schwärzungsbereich, der mit dem Werkzeug Schwärzen gezogen wurde, eingerastet oder frei. Er lässt sich auf eine andere Seite verschieben. Bereiche, deren Herkunft unbekannt ist, gelten als von Hand gesetzt.

**Vorgemerkte Schwärzungen** (EN: pending redactions):
Alle Schwärzungsbereiche, die gesetzt, aber noch nicht angewendet sind. Sie gehören zur Folie und lassen sich ändern und zurücknehmen.
_Avoid_: Entwurf, offene Schwärzungen

**Anschnitt** (EN: partly covered, “cuts into a word”):
Ein Schwärzungsbereich deckt ein Wort oder eine Zeile nur teilweise ab („schneidet ein Wort an“).

**Sensible Daten finden** (EN: find sensitive data):
Ohne KI im Seitentext nach Nummern mit Prüfziffer, festen Formaten, Werten neben Beschriftungen und angegebenen Namen suchen; die gewählten Treffer werden in einem Schritt vorgemerkte Schwärzungen, an Text gebunden.

**Anfangsbuchstaben stehen lassen** (EN: keep first letter):
Ein Wort aus Suche, „Sensible Daten finden“ oder Textauswahl wird bis auf seinen ersten Buchstaben geschwärzt, bei Bindestrich-Namen je Teil. Die gewollte Grenze im Wort ist kein Anschnitt.

**Abdecken** (EN: cover whole words):
Einen angeschnittenen Bereich auf ganze Wörter oder Zeilen erweitern („Wort ganz abdecken“).

**Trockenlauf** (EN: dry run):
Das Anwenden auf einer Kopie, um vorher zu zeigen, was entfernt wird und welche Seiten zum Bild werden.

**Schwärzung anwenden** (EN: apply redaction):
Der Schritt, der die Inhalte unter allen vorgemerkten Schwärzungen wirklich entfernt.

**Reparatur** (EN: repair):
Aus dem Export heraus: das gerade angewendete Schwärzen zurücknehmen und die angeschnittenen Bereiche abdecken, damit es erneut angewendet werden kann.

**Gegenprüfung** (EN: cross-check):
Die unabhängige Prüfung der fertigen Datei, ob unter den Bereichen nichts übrig ist. Sie entscheidet, ob angewendet wird.

**Export-Freigabe** (EN: export clearance):
Ob die Datei nach Schwärzen und Gegenprüfung hinaus darf. Dazu gehört, was vor dem Export noch bestätigt werden muss. Sie gilt für jeden Weg hinaus gleich: Herunterladen, Teilen und Seiten als Bild.

**Formulare reduzieren** (EN: reduce forms):
Beim Export werden Formularfelder mit dem, was sie zeigen, zu festem Seiteninhalt; die Felder verschwinden und lassen sich nicht mehr ausfüllen.
_Avoid_: Flatten, plätten (in Texten für Nutzer)

**Angaben zur Datei entfernen** (EN: remove information about the file):
Beim Export Autor, Ersteller, Programm, Erstell- und Änderungsdatum, Titel, Betreff, Stichwörter, XMP-Metadaten und Dokument-ID aus der Datei nehmen. Seiteninhalt, Kommentare, Lesezeichen, Anhänge und Dateiname bleiben.
_Avoid_: Metadaten bereinigen (in Texten für Nutzer), Dokumentinfo (das ist der Dialog zum Ändern einzelner Angaben)

**Seiten als Bilder** (EN: pages as pictures):
Ein Export, der die fertige Export-PDF Seite für Seite als PNG oder JPG speichert, mehrere zusammen als ZIP, mit oder ohne Folie. Angewendete Schwärzungen sind immer darin; vorgemerkte sperren ihn wie jeden Export.
_Avoid_: Rastern, Screenshot

**Teilen** (EN: share):
Die fertige Export-Datei über das Teilen-Menü des Browsers an eine App geben statt herunterzuladen; nur, wo der Browser Dateien teilen kann. Ein geschlossenes Teilen-Menü ist kein Fehler, die Datei bleibt bereit.

**Rückfall aufs Bild** (EN: falls back to an image):
Eine Seite, die die App nicht sicher genug versteht, wird als Bild geschrieben statt teilweise entfernt.
_Avoid_: Rastern (in Texten für Nutzer)
