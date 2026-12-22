# ADR-005: Schwärzen entfernt Inhalte, Bild nur als Rückfall

Status: angenommen (2026-12-06, T26.1). Ersetzt den Ansatz aus `docs/t10-redaction.md` als Regelfall; das Seitenbild bleibt als Rückfall bestehen.

Hinweis zur Ablage: ADR-001, ADR-002 und ADR-004 wurden am 2026-12-08 als Dateien nachgetragen (T29). ADR-003 ist nicht vergeben.

## Kontext

Bisher wird jede Seite mit einem Schwärzungsbereich zu einem 300-dpi-Bild (T10). Das ist sicher, aber der Text der ganzen Seite ist danach weder markier- noch durchsuchbar, die Datei wird groß und beim Zoomen unscharf. Dazu verrät eine gemeinsam genutzte Schrift auf den anderen Seiten weiter, welche Zeichen es gab (die einzige „7“ einer IBAN bleibt als Umriss in der Schrift).

## Entscheidung

1. **Entfernen ist der Regelfall.** Wo die App jede Zeichenanweisung einer Seite versteht, entfernt sie alles, dessen Box einen Bereich berührt (Glyphen, Bildpixel, Pfadabschnitte, Anmerkungen, Strukturattribute), und lässt den Rest als Text und Vektor stehen. Abdecken, Clipping oder eine weiße Fläche gelten nie als Entfernen.
2. **Bild nur als Rückfall, pro Seite.** Versteht die App etwas nicht sicher (unbekannter Operator, nicht dekodierbarer Bildfilter, Kachelmuster oder durchscheinender Verlauf im Bereich, Type3-Geometrie, gestrichelte Kurve über die Grenze …; Stand 2026-12-22, davor auch Inline-Bilder, alle Verläufe und gefüllte Freiformen), wird nur diese Seite wie bisher ein Bild. Der Bestätigungsdialog sagt das vorher.
3. **Schriften werden dokumentweit gesäubert**, auch wenn eine Seite aufs Bild zurückfällt: Ein Zeichen, das nirgends mehr gezeigt wird, verliert Umriss, Unicode-Zuordnung, Namen, Codes und Breite (`Widths` → `MissingWidth` bzw. 0, kein `W`/`W2`-Eintrag, `hmtx`-Vorschub 0; seit T26.4b), im CID-CFF seine CID (neutral weitergezählt) und seine `CIDToGIDMap`-Zuordnung. Geht das für eine Schrift nicht, wird nichts angewendet (kein Rückfall).
4. **Eine unabhängige Gegenprüfung entscheidet** (`src/core/redaction/verify.ts`). Sie arbeitet nur auf der fertigen Ausgabedatei und den Bereichen, teilt keine Logik mit dem Entferner (nur den Inhalts-Lexer) und prüft: Mal-Zähler über alle Zeichenanweisungen (auch Formulare, Anmerkungs-Erscheinungen, Type3-Prozeduren, Masken-Gruppen), Bildpixel (im Bereich nur Füllfarbe, Masken gleichförmig), Kanarien (vorher gelesene Zeichenfolgen in keinem dekomprimierten Objekt), Schriften (nur gezeigte Zeichen haben Umriss, ToUnicode, CharSet, CIDSet, Differences, Breite, CID-Zuordnung; der CFF-String-INDEX enthält nur benutzte Namen). Was sie nicht lesen kann, ist ein Befund (fail closed). Schlägt sie für eine Seite fehl, wird diese gerastert und erneut geprüft; schlägt auch das fehl, wird nichts angewendet.

## Begründung

- Nutzer erwarten nach dem Schwärzen eine normale PDF: Text daneben bleibt markier- und durchsuchbar, scharf und klein.
- Die bekannte Angriffsklasse (Glyphenpositionen, Reste in Struktur und Metadaten, Schrift-Umrisse) wird durch Ausgleichszahlen ohne Einzelabstände, Kanarien- und Schriftprüfung adressiert, nicht durch das Bild allein (das die Schrift-Lücke auf anderen Seiten offen ließ).
- Eine zweite, unabhängige Prüfung fängt Fehler des Entferners ab, statt seinem Ergebnis zu vertrauen. Der Rückfall aufs Bild hält die Sicherheit dort, wo das Verständnis fehlt.

## Grenzen

- Lage und Größe des Balkens bleiben sichtbar und damit die ungefähre Länge des entfernten Worts (beim Bild ebenso).
- Steht nach dem entfernten Text in derselben Textstrecke noch Text, hält eine Ausgleichszahl ihn an seiner Stelle; sie entspricht der entfernten Breite. Das verrät nicht mehr als der Abstand selbst (Balken und Lage des Folgetexts), bei kurzem Folgetext („Konto: XXXX, Ende“) aber genau die Breite des Worts. Ohne Folgetext entfällt die Zahl (T26.4b), die Gegenprüfung meldet eine Zahl, die nichts trägt (`width-residue`).
- Entferner und Gegenprüfung messen eine Glyphe beide an derselben Box: Vorschub (`Widths`/`W`) × Ascent/Descent. Tinte außerhalb dieser Box (weit überhängende Kursive, Zierbuchstaben, ein Umriss, der über seinen Vorschub hinausmalt) sehen beide nicht. Type3 ist abgesichert (der Entferner prüft, dass jede Prozedur in der `FontBBox` malt, sonst Rückfall); für andere Formate deckt die pdf.js-Prüfung „kein Textelement im Bereich“ Text weitgehend ab. Eine Prüfung der Umrissbox aus `glyf` (bzw. Type3-`d1`) in der Gegenprüfung wäre der nächste Schritt; sie ist nicht gebaut (Zuordnung Code → Glyphe pro Format im Mal-Zähler, für CFF/Type1 nur über die Charstrings).
- Entferner und Gegenprüfung lesen Inhalte mit demselben Lexer (`contentTokens.ts`, seit T26.4b auch das Ende von Inline-Bildern über `inlineImage`). Ein Lexer-Fehler träfe beide gleich; der Lexer ist darum streng (unbekanntes, unvollständiges oder mehrdeutiges → Fehler, fail closed).
- Gefüllte Flächen werden an ihrem Umriss gemessen: Eine Fläche, die den Bereich ganz umschließt (Seiten- oder Zellenhintergrund), gilt nicht als Inhalt unter dem Bereich. Ein Strich, dessen Mittellinie außerhalb liegt, ebenso nicht, auch wenn seine Breite in den Bereich reicht; der Balken liegt darüber.
- Kanarien gelten der ganzen Datei. Text, der auch außerhalb der Bereiche sichtbar bleibt (z. B. ein Briefkopf auf mehreren Seiten), darf der Aufrufer nicht als Kanarie übergeben.
- Originaldatei, Entwürfe und Verlauf auf dem Gerät enthalten weiter alles (wie T10).
- Tests und Review, kein unabhängiges Sicherheitsaudit.

## Folgen

- T26.2–T26.4 bauen den Entferner gegen diese Gegenprüfung (Test zuerst, Fixtures R1–R35 aus `scripts/make-redaction-fixtures.mjs`).
- Seit T26.2b prüft die Gegenprüfung alle Schriftformate (TrueType einfach und CID, CFF/Type1C, CIDFontType0C, OpenType, Type1, Type3) auf Umrisse, Subroutinen, Namen, cmap und Kodierung; `font-unchecked` gibt es nicht mehr. Das Säubern (`cleanFonts`) ist eine eigene Stufe auf der fertigen Ausgabe nach dem Einsetzen der Bildseiten; was es nicht lesen kann, bricht den ganzen Lauf ab.
- Seit T26.4b: Ein geschwärztes Bild oder Formular, das an mehreren Stellen gezeigt wird, zeigt überall dieselbe geschwärzte Kopie (auch dort, wo ein Clip den Bereich verdeckt); das Original darf nicht in der fertigen Datei stehen (Prüfung auf die Rohdaten, sonst wird nichts angewendet). Die Variante „die andere Seite wird Bild“ wurde verworfen, weil das Original dann für die andere Zeichnung in der Datei bliebe.
- Seit T26.3 zählt auch ein Clip-Pfad, der in einen Bereich reicht, als Pfad unter dem Bereich (der Entferner zieht die Bereiche vom Clip ab), und Formulare erben beim Prüfen Grafik- und Textzustand des Aufrufers. Strichbreite bleibt außen vor (Mittellinie, siehe Grenzen).
- Seit 2026-12-22: Wird eine Seite zum Bild, müssen auch die Bilder und Formulare aus der Datei, die sie zeichnete. Ein Bild darf bleiben, wenn nachgewiesen ist, dass kein Bereich der Seite es berührt (1 pt Abstand; `src/core/redaction/sharedObjects.ts`), sonst wird jede andere Seite, die es zeichnet, ebenfalls ein Bild, und der Dialog nennt sie vorher. Ein Formular gilt nie als nachgewiesen, ebenso ein Bild, das die Seite auch über Muster, Masken, Type3-Zeichen oder eine Anmerkung im Bereich erreicht. Bei den anderen Seiten zählt jeder Weg zu dem Objekt. Beim Löschen von Seiten gilt weiter die alte, engere Suche (nur `XObject`-Ressourcen) mit Absage. Das widerspricht der in T26.4b verworfenen Variante nicht: Dort wäre das Original für die andere Zeichnung geblieben, hier verlässt es die Datei.
- Seit 2026-12-22: Der Abgleich der Rohdaten gilt nur Originalen, deren Kopie Inhalt verloren hat. Wurde nur ein rechteckiger Ausschnitt (Clip) gekürzt, war unter dem Bereich nichts gezeichnet; dieselben Bytes kommen in jedem anderen leeren Feld vor und sind kein Rest.
- Seit 2026-12-22: Symbol und ZapfDingbats nennen in der AFM keine Ober- und Unterlänge. Der Entferner schreibt ihre bekannten Maße (Breiten, `FontBBox`, `Ascent`, `Descent`) in die Datei, damit die unveränderte Gegenprüfung sie messen kann.
- Seit 2026-12-22: Auch Darstellungen von Anmerkungen und Muster gelten als Originale, die mit der Seite gehen, nach ihrem Ort in der Datei und nicht nach `/Subtype`, das oft fehlt. Teilen sich Kontrollkästchen mehrerer Seiten eine Darstellung und liegt eines davon im Bereich einer Seite, die zum Bild wird, werden deshalb auch die anderen Seiten zum Bild. Das ist sicher, kostet aber deren Textauswahl.
- Seit 2026-12-22: Beim Schwärzen verlieren JPEG-Bilder der ganzen Datei ihre Beschreibungen (Exif, Photoshop-Daten, Kommentare). Dort stand im Logo des Kindergeldantrags ein alter Dateiname mit dem geschwärzten Wort. Der Abgleich mit den Originalen (`refuseKept`) läuft davor, weil er Bytes vergleicht.
- Seit 2026-12-22 werden weniger Seiten zum Bild:
  - Gefüllte Formen werden auf die Rechtecke um die Bereiche beschnitten, Kurven bleiben Kurven. Jeder Teilpfad einzeln und mit unveränderter Umlaufrichtung: Außerhalb umläuft er jeden Punkt so oft wie vorher, also gelten beide Füllregeln, Löcher und Überlappungen weiter. Alle Stücke stehen in einem Pfad und zeigen keine Naht.
  - Deckende Verläufe werden stückweise um die Bereiche gemalt. Die Stücke überlappen sich um 0,5 pt gegen Nähte; bei Transparenz oder Mischmodus sähe man das, darum bleibt dort der Rückfall.
  - Gerade gestrichelte Linien laufen mit fortgeschriebener Phase weiter. Bei verdeckten Kurven und Ecken nicht: Die Phase verriete, wie lang der verdeckte Weg war.
  - Inline-Bilder werden zu gewöhnlichen Bildobjekten und wie diese geschwärzt.
- Seit 2026-12-22 entfernt das Schwärzen Einträge, die kein Programm zum Anzeigen braucht und die Wörter tragen: herstellereigene Schlüssel an Seiten (im Bonner Formular Verfasser, Dateipfade und Titel früherer Fassungen), die Liste der Glyphnamen `CharSet` im FontDescriptor und den Text, den ein Artefakt in `/Contents` wiederholt.
- Seit 2026-12-22 zählen Klammern, die im Inhaltsstrom nur eine Zeichenkette begrenzen, für die Gegenprüfung nicht als Treffer eines Worts mit Klammer (`canary.ts`, vom Nutzer freigegeben). Maskierte und verschachtelte Klammern, XMP, Kommentare und Dateireste zählen weiter.
