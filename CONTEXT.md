# pdf-editor

PDFs im Browser ausfüllen, unterschreiben, kommentieren, schwärzen und ihren Text ändern, lokal auf dem Gerät. Dieses Glossar legt fest, wie die Dinge heißen, in der Oberfläche, im Code und in Specs.

## Dokument

**Original**:
Die geöffnete PDF-Datei, wie sie geladen wurde. Sie wird nie überschrieben, nur beim Export neu geschrieben.
_Avoid_: Quelle, Vorlage

**Folie**:
Alles, was der Nutzer über das Original legt: Textfelder, Unterschriften, Stempel, Zeichnungen, Kommentare, Textmarker, vorgemerkte Schwärzungen.
_Avoid_: Overlay (in Texten für Nutzer), Ebene

**Folie abheben**:
Eine reine Ansicht des Originals ohne die Folie. Sie ändert nichts.
_Avoid_: Vorschau, Original anzeigen

**Seitenpunkt**:
Eine Lage auf einer Seite in PDF-Einheiten (1/72 Zoll), Ursprung unten links, y nach oben, unabhängig vom Zoom.
_Avoid_: Koordinate (ohne Angabe des Systems)

**Textpunkt**:
Eine Lage auf einer Seite in PDF-Einheiten wie der Seitenpunkt, aber mit Ursprung oben links und y nach unten, so wie die App den Seitentext liest. Unabhängig vom Zoom. Ein Textpunkt ist kein Seitenpunkt: Beide gelten erst nach dem Umrechnen füreinander.
_Avoid_: Seitenpunkt (für Lagen aus dem Seitentext)

**Bildschirmpunkt**:
Eine Lage in CSS-Pixeln im Fenster, Ursprung oben links, y nach unten, abhängig vom Zoom.

**Leseposition**:
Die Stelle im Dokument, die der Nutzer gerade liest. Sie bleibt beim Zoomen, beim Öffnen von Panels und beim Wechsel der Ansicht erhalten.
_Avoid_: Scrollposition

**Seitentext**:
Der Text einer Seite, wie die App ihn aus dem Dokument liest: Zeichen mit ihrer Lage, Wörter, Fülllinien. Er wird pro Stand des Dokuments einmal gelesen und gilt nicht mehr, sobald sich das Dokument ändert.
_Avoid_: Textebene (das ist die markierbare Schicht über der Seite)

**Seitensprung**:
Ein Fehler: Die Leseposition springt, ohne dass der Nutzer gescrollt hat.

## Bearbeiten

**Werkzeug**:
Was ein Klick oder Tipp auf die Seite gerade tut (Auswählen, Ausfüllen, Signieren, Notiz, Markieren, Schwärzen, Zeichnung …).
_Avoid_: Modus (für das Werkzeug allein)

**Editor-Modus**:
Der ganze Zustand dessen, was der Editor gerade anbietet: Werkzeug, geöffnete Auswahl (Stempel, Symbol, Unterschrift), Ansicht (Dokument, Text ändern, Seitenverwaltung, Zuschnitt, Folie abheben).

**Einzeltaste**:
Ein Kürzel aus einer Taste ohne Strg/Alt, das ein Werkzeug wählt. Ab Werk aus.
_Avoid_: Hotkey

**Gesperrt / nicht da**:
Die eine Antwort, ob Werkzeuge gerade nutzbar sind. *Gesperrt* heißt: Knopf und Einzeltaste sagen, warum (Folie abgehoben, Seiten werden aktualisiert, vorgemerkte Schwärzung vor einer anderen Ansicht). *Nicht da* heißt: Es gibt gerade keine Werkzeuge (kein Dokument, Seitenverwaltung); Tasten bleiben dann stumm.

**Wartende Buchstaben**:
Kurz nach einem Druck auf die Seite wechseln Buchstaben kein Werkzeug, weil gleich ein Feld den Fokus bekommen kann. Weitertippen hält sie, eine Pause, Esc, Tab oder ein Druck daneben gibt sie frei.

**Seitenobjekt**:
Ein einzelnes Ding auf der Folie, das man wählen, verschieben und löschen kann.
_Avoid_: Element, Item

**Zeichnung**:
Eine freie Stiftlinie. Keine Unterschrift.
_Avoid_: Strich, Stroke (in Texten für Nutzer)

**Unterschrift**:
Eine im Unterschrift-Dialog gezeichnete oder getippte Unterschrift, die gesetzt wird.

**Kommentar**:
Eine Notiz an einem Seitenpunkt, auf der Seite als **Pin** sichtbar.
_Avoid_: Annotation (in Texten für Nutzer)

## Text ändern

**Text ändern**:
Das echte Umschreiben von Text des Originals, Absatz für Absatz.
_Avoid_: Originaltext-Korrektur, Source Text (in Texten für Nutzer)

**Absatz**:
Ein zusammenhängender Textblock des Originals, die Einheit, die Text ändern öffnet und prüft.

**Entwurf**:
Eine noch nicht übernommene Änderung an einem Absatz. Ein Entwurf ändert das Dokument nicht.
_Avoid_: Draft, offene Änderung

**Prüfung**:
Der automatische Test, ob ein Entwurf in den Absatz passt („Geprüft · passt“ oder „Passt nicht“).

**Text-ändern-Sitzung**:
Alles, was vom Öffnen bis zum Beenden von Text ändern gilt: die Entwürfe mit ihrem eigenen Rückgängig, die Prüfungen der Reihe nach (eine zur Zeit) und die gezeigte Seite. Beenden fragt, bevor ein Entwurf verloren geht; erst eine bestandene Prüfung ändert das Dokument.

**Sperre**:
Ein Absatz ist gesperrt, wenn ein Seitenobjekt ihn überdeckt. Text ändern bietet ihn dann nicht an.

## Schwärzen

**Schwärzungsbereich**:
Ein Rechteck auf einer Seite, unter dem beim Anwenden alles entfernt wird.
_Avoid_: Balken (vor dem Anwenden), Box

**Vorgemerkte Schwärzungen**:
Alle Schwärzungsbereiche, die gesetzt, aber noch nicht angewendet sind. Sie gehören zur Folie und lassen sich ändern und zurücknehmen.
_Avoid_: Entwurf, offene Schwärzungen

**Anschnitt**:
Ein Schwärzungsbereich deckt ein Wort oder eine Zeile nur teilweise ab („schneidet ein Wort an“).

**Abdecken**:
Einen angeschnittenen Bereich auf ganze Wörter oder Zeilen erweitern („Wort ganz abdecken“).

**Trockenlauf**:
Das Anwenden auf einer Kopie, um vorher zu zeigen, was entfernt wird und welche Seiten zum Bild werden.

**Schwärzung anwenden**:
Der Schritt, der die Inhalte unter allen vorgemerkten Schwärzungen wirklich entfernt.

**Reparatur**:
Aus dem Export heraus: das gerade angewendete Schwärzen zurücknehmen und die angeschnittenen Bereiche abdecken, damit es erneut angewendet werden kann.

**Gegenprüfung**:
Die unabhängige Prüfung der fertigen Datei, ob unter den Bereichen nichts übrig ist. Sie entscheidet, ob angewendet wird.

**Rückfall aufs Bild**:
Eine Seite, die die App nicht sicher genug versteht, wird als Bild geschrieben statt teilweise entfernt.
_Avoid_: Rastern (in Texten für Nutzer)
