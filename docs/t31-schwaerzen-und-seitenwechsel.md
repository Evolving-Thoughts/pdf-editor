# T31: Schwärzen nach Auswahl, Objekte auf eine andere Seite ziehen

Stand 2026-12-08. Wunsch des Nutzers, umgesetzt nach T30 auf demselben Zweig (PR #28).

## T31.1 [Fehler] Schwärzen aus einer Textauswahl deckt nie mehr ab als markiert

**Warum:** Markiert man mehr als drei Zeilen und sind die oberste und unterste Zeile nur zum Teil markiert, wurden sie trotzdem ganz geschwärzt. Es entstand ein großer Block. Es soll nie mehr geschwärzt werden als markiert ist.

**Ursache:** `joinLines` in `src/core/textRedaction.ts` verband zwei Boxen, wenn sie sich berührten und ihre Vereinigung höchstens 15 % größer war als beide zusammen. Volle Mittelzeilen verschmolzen zu einem hohen Block. Ab etwa drei Zeilen fiel der nicht markierte Teil der ersten oder letzten Zeile unter diese 15 %.

**Was:**
- Teile verbinden sich nur innerhalb einer Zeile, also bei deutlicher Überlappung quer zur Zeile.
- Zeilen untereinander verschmelzen nur, wenn die Vereinigung außer dem Polster keine Fläche abdeckt, die nicht markiert ist (gleicher linker und rechter Rand).
- `snapAreas` wächst nur über Wörter, die die Fläche anschneidet, nie über ganze Zeilen. Das bleibt so.

**Fertig, wenn:** Ein Test mit vier und mit sechs Zeilen (erste ab der Mitte, letzte bis zur Mitte) zeigt, dass keine Fläche über dem nicht markierten Teil liegt. Die Tests der Suche bleiben grün.

## T31.2 Objekte auf eine andere Seite ziehen

**Warum:** Eine Unterschrift oder ein Stempel landet oft auf der falschen Seite. Bisher musste man sie löschen und neu setzen.

**Was:**
- Gilt für Unterschriften, Zeichnungen, Stempel, Formen, Bilder, Textfelder, Kommentare und vorgemerkte Schwärzungen. Textmarker bleiben an ihrem Text, Seitenzahlen (T22) an ihrer Seite. Eine ausgewählte Gruppe wandert als Ganzes.
- Ziehen über den Seitenrand auf die andere Seite. Am Fensterrand scrollt die Ansicht mit.
- Dazu „Auf Seite … verschieben“ in der Leiste des Objekts, für Tastatur, Handy und weit entfernte Seiten. Eine Unterschrift bekommt dafür eine kleine Leiste. Alt+Bild↓ und Alt+Bild↑ verschieben die Auswahl auf die nächste oder vorige Seite.
- Jede Verschiebung ist genau ein Befehl auf dem Stapel (ADR-002) und hat einen Namen fürs Rückgängigmachen.
- Das Objekt behält seine Größe und landet, wo es losgelassen wird. Ragt es über den Rand, wird es ganz auf die Seite geschoben. Ist es größer als die Zielseite, wird es passend verkleinert.
- Nach dem Ablegen ist das Objekt auf der Zielseite ausgewählt und hat den Fokus (Regel aus T29.3).
- Die Rechnung liegt im Kern, die Umrechnung zwischen Seite und Bildschirm im Viewport-Modul (T29.6). Vorgemerkte Schwärzungen laufen über `pendingRedactions`, damit Anschnitt und Messung für die neue Seite stimmen.

**Fertig, wenn:** Ein Smoke zieht eine Unterschrift von Seite 1 auf Seite 2, Rückgängig holt sie zurück, und „Auf Seite verschieben“ geht per Tastatur. Im Browser angesehen.
