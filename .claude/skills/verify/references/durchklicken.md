# Durchklicken bei 1280 und 375 px

Jeder Ablauf wird zweimal bedient: im Browser-Fenster mit 1280 × 800 und als Handy mit 375 × 812 (`resize_window` mit `preset: "mobile"`, danach neu laden, damit die App Touch erkennt, und die Helfer aus SKILL.md neu anlegen). Am Ende die Größe mit `preset: "desktop"` zurücksetzen.

Für jeden Punkt steht, woran man „geht“ erkennt. Nach jedem Ablauf einen Screenshot machen und die Konsole auf Fehler prüfen (`read_console_messages` mit `onlyErrors: true`). Sieht etwas anders aus als beschrieben, ist das ein Fund, auch wenn kein Smoke fehlschlägt.

Testdatei, wo nichts anderes steht: `qa-artifacts/verify/mietvertrag-3-seiten.pdf`, geladen mit `__load` (SKILL.md, „Eine PDF oder ein Bild in der Browser-Pane laden“). Die Begriffe unten sind die deutschen; startet die Pane auf Englisch, zuerst auf „Deutsch“ klicken.

## Wo die Werkzeuge liegen

- **1280 px:** Werkzeugleiste oben (Ausfüllen, Signieren, Kommentar, Schwärzen, Text ändern …), Seitenleiste links mit Miniaturen. Zoom über die Knöpfe − und + neben dem Prozentfeld; in das Feld tippen geht nicht zuverlässig.
- **375 px:** Tab-Leiste unten: Ausfüllen, Signieren, Notiz, Text ändern, Mehr. Seiten verwalten über das Menü ☰ oben. Leisten zu einem gewählten Objekt docken als Blatt über der Tab-Leiste an.

## Handgriffe, die sonst danebengehen

- **Per Tastatur setzen (Stempel, Pin):** Erst den gedrückten Werkzeugknopf anklicken (Fokus darauf), dann Enter. Ein Kürzel wie „k“ mit Fokus auf `BODY` oder auf einem Pin setzt nichts.
- **Neben einen Pin klicken:** In seiner Trefferfläche (am Handy größer) öffnet der Klick den vorhandenen Pin, und Getipptes landet in dessen Notiz. Mindestens eine Pin-Breite Abstand halten.
- **Absatz in „Text ändern“ öffnen:** Auf ein Wort klicken, nicht hinter das Ende einer kurzen letzten Zeile. Sicher ist die Mitte eines `.source-run-hit`-Rechtecks (`getBoundingClientRect()`).
- **Einfügen-Quelle in der Seitenverwaltung** ist ein Auswahlfeld: mit `form_input` setzen.
- **Am Handy** schließt ein Tippen auf die Seite oft die Auswahl. Hinweise über ihren eigenen Knopf schließen, nicht durch Tippen daneben, sonst trifft das nächste Tippen etwas anderes (z. B. „Exportieren“).

## Kernablauf (immer)

1. Startseite: nichts läuft waagrecht über, auch bei 375 px. „PDF öffnen“ ist sichtbar.
2. PDF laden: Seiten erscheinen, Miniaturen und Seitenzahl stimmen (3 Seiten).
3. Eine Änderung machen (Textfeld oder Stempel), Strg+Z nimmt sie zurück, Strg+Y bzw. Strg+Umschalt+Z bringt sie wieder.
4. „Änderungen ins PDF schreiben“ / „Exportieren“ → Dialog mit Dateiname „…-bearbeitet.pdf“ und aktivem „PDF herunterladen“. Herunterladen nur mit Zustimmung des Nutzers (siehe SKILL.md), sonst abbrechen.

## Seitenobjekte (aus T32)

- **Unterschrift setzen:** Sie ist danach gewählt und hat den Fokus (`__focus()`); die schwebende Leiste sitzt nicht über dem Drehgriff.
- **Ziehen:** 2 px Zittern verschiebt nichts, 20 px verschieben genau 20 px (`style.left` vorher/nachher).
- **Zwischen Seiten:** Mit „Auf Seite verschieben“ auf Seite 2, per Ziehen zurück auf Seite 1. Danach gewählt und mit Fokus. Am Handy muss das Ziehen deutlich in Seite 1 hinein enden; knapp über dem Rand bleibt es auf Seite 2.
- **Gruppe:** Textfeld und Unterschrift zusammen wählen (Umschalt+Klick oder Rahmen ziehen), auf Seite 3 tragen; der Fokus liegt auf dem Gruppenrahmen (`group-frame`).
- **Schwärzungsbereich:** Ein Bereich aus der Suche (z. B. „Lena Hoffmann“) bietet kein „Auf Seite verschieben“ an. Ein von Hand gezogener schon: bei 1280 px in seiner Leiste, am Handy über das Symbol neben dem Satz; er wandert auf die gewählte Seite.
- **Bild einfügen** (`bild.png`): Am Handy ist die Leiste als Blatt über der Tab-Leiste angedockt.
- **Bild löschen:** Der Fokus liegt auf der Seite, auf der es stand; die Scroll-Position bleibt.
- **Text ändern öffnen und sofort beenden:** schließt ohne Fehler; erneut öffnen zeigt die Absätze nach etwa 1 s.

## Setzen, Entfernen, Seitenverwaltung, Export (aus T33)

- **Stempel per Klick:** gewählt, mit Fokus, das Werkzeug bleibt gedrückt; Pfeil rechts verschiebt um 1 pt (bei 100 % ≈ 1,33 px, bei 60 % ≈ 0,8 px; am Handy entsprechend dem Zoom).
- **Pins bei 25 % Zoom:** Ein Klick neben einen Pin überdeckt ihn nicht (Abstand ≈ 21 px bei 1280 px); zweimal Enter setzt Pins mit gleichem Abstand; bei 375 px halten Tippen und Enter 32 px Abstand.
- **Folien-Panel** (Handy: Folien-Blatt): Entfernen lässt den Fokus auf dem nächsten Entfernen-Knopf; Enter wiederholt.
- **Formleiste löschen:** Fokus auf der Seite, Strg+Z stellt die Form wieder her.
- **Seitenverwaltung:** Zuschneiden, Löschen und A4 jeweils abbrechen, jedes Mal mit der passenden Meldung. Export ist gesperrt, solange etwas offen ist (am Handy `aria-disabled`), und danach wieder frei. Eine Textseite einfügen. Kommentar-Nadeln in den Miniaturen zeigen ihre Nummern (nicht „0“).
- **Text ändern mit Nachrücken:** Den ersten Absatz um einen Satz verlängern → „Absätze darunter nachrücken“ → Vorschau → „Nachrücken übernehmen“ → Status „Geprüft · passt“.
- **Export mit nicht darstellbaren Zeichen:** In ein Textfeld „✓ ☺ →“ tippen. Im Export-Dialog erscheint „Nicht darstellbare Zeichen“, „PDF herunterladen“ bleibt gesperrt (`__dl()` → `true`), bis „Diese Zeichen im Export durch „?“ ersetzen“ angehakt ist (`__dl()` → `false`).

## Formulare (Kernfunktion laut PRODUCT.md)

Mit `qa-artifacts/verify/formular.pdf`: unter „Ausfüllen“ Name eintragen und „newsletter“ ankreuzen; beides bleibt nach Werkzeugwechsel stehen. Ob Wert und Häkchen im exportierten PDF ankommen, prüft der Smoke `acroform-smoke`, oder von Hand nach Download mit Zustimmung: die Datei erneut laden.

## Wenn eine Änderung nur einen Bereich betrifft

Nicht jede Änderung braucht die ganze Liste. Den Kernablauf immer, dazu die Abschnitte, deren Bereich die Änderung berührt, bei beiden Breiten. Neue Abläufe, die einmal geprüft sind, hier ergänzen und, wo es geht, als Smoke festhalten.
