# T23 – Findings der Critique 30/40 umsetzen

Grundlage: `.impeccable/critique/2026-12-04T20-06-24Z__src-ui-app-tsx.md` (30/40, drei P1, zwei P2, Minor Observations), Direction-Contract `.impeccable/surfaces/src-ui-app-tsx.md`, `DESIGN.md`, `docs/t22-critique-fixes.md`. Auftrag des Nutzers (2026-12-04): alle Findings mit ihren Vorschlägen umsetzen; die vier offenen Fragen jeweils mit der empfohlenen Variante.

## Entscheidungen (2026-12-04)

- **Schwärzen und Kommentare:** Kommentare außerhalb der geschwärzten Bereiche bleiben nach dem Rastern als echte Kommentar-Annotationen erhalten. Kommentare, deren Pin oder Notiz in einem geschwärzten Bereich liegt, fallen weg, damit nichts durchsickert. Der Bestätigungsdialog nennt konkret, was passiert (z. B. „1 Textfeld wird Teil des Bildes · 1 Kommentar im geschwärzten Bereich entfällt“). Der Export nennt eingebrannte Ergänzungen. Während des Neuaufbaus bleibt die Seite blass stehen.
- **„Text ändern“ und Ergänzungen:** Gesperrt sind nur Absätze, die eine Ergänzung überdeckt, nicht mehr die ganze Seite. Die Grenze ist vorher sichtbar (Marke in der Seitenleiste, Grund am Knopf bzw. Absatz).
- **„Text ändern“ auf dem Handy:** wird voll bedienbar (Absatz-Zoom, Kopf in einer Zeile mit „Beenden“, Seitenwechsel ‹ 2/3 › im Kopf, Auswege-Sheet verdeckt den Absatz nicht).
- **Handy-Tabs:** kürzere Namen nur auf dem Handy (Vorschlag „Ausfüllen · Signieren · Notiz“ o. ä.), mindestens 12 px; auf dem Computer volle Namen; Accessible Names mit vollem Wortlaut.
- **Tab-Leiste ans Ende der Fokus-Reihenfolge (Handy):** nur, wenn der Umbau sauber geht; sonst offener Punkt.

## Grenzen

Wie T22: Kern framework-frei (ADR-004), jede Änderung über den Befehlsstapel (ADR-002) und rückgängig zu machen (das endgültige Schwärzen bleibt bewusst endgültig); keine neue Speicherung außer Bedienkomfort pro Gerät; Accessible Names nur zusammen mit den Smoke-Tests ändern; Tastatur, Screenreader und Handy bis 390 px bleiben Pflicht; neue asynchrone oder gespeicherte Zustände bekommen vorher einen ausdrücklichen Typ (Skill `implicit-state-machines`); Kernlogik testgetrieben. Pro Ticket: `npm test`, `npm run lint`, `npm run build`, `npm run qa:ci` grün, Screenshots 1440/1280/768/390 hell und dunkel, ein Commit.

## Tickets

### T23.1 Schwärzen erhält Kommentare und sagt, was passiert (`/impeccable clarify`, `harden`)
- Zustand des endgültigen Schwärzens vorher festlegen (z. B. bestätigt / baut neu auf / fertig / Fehler) inklusive was die Seite währenddessen zeigt.
- Kommentare außerhalb geschwärzter Bereiche nach dem Rastern als Kommentar-Annotationen erhalten (Folie und Export zeigen sie weiter); Kommentare mit Pin oder Notiz in einem geschwärzten Bereich entfallen.
- Bestätigungsdialog nennt pro Art konkret, was fest wird bzw. entfällt; Export-Dialog nennt eingebrannte Ergänzungen statt „keine Bearbeitungen“.
- Während des Neuaufbaus bleibt die alte Seite blass stehen statt leerer Fläche.
- Umgesetzt (T23.1): Kommentare außerhalb der Bereiche bleiben echte Kommentare (Folie, Export als Text-Annotation), Kommentare, deren Pin oder Notiz (größte Vorschau bei 100 %, 200 × 24 pt neben dem Pin) einen Bereich berührt, entfallen (`src/core/redactionImpact.ts`, Tests zuerst). Der Bestätigungsdialog nennt die Folgen in ganzen Sätzen („1 Textfeld wird Teil des Bildes.“ · „1 Kommentar im geschwärzten Bereich entfällt.“ · „1 Kommentar bleibt als Kommentar erhalten.“), der Export-Dialog „1 Seite geschwärzt · 1 Ergänzung ins Seitenbild eingebrannt“ (Zahl je Seite in `DocumentPage.burned`). Zustand: bestätigen → neu aufbauen (Aktivität `redacting`, alte Seiten blass mit Vormerkungen, Editor gesperrt) → Stand und Ansicht wechseln in einem Schritt (`DocumentSession.applyWithView`), sonst Fehler bei unverändertem Stand. Nebenbei: Drücken in einem Popover (z. B. „Fertig“ am Kommentar) legt mit aktivem Werkzeug kein neues Objekt mehr an.

### T23.2 „Text ändern“: Sperre pro Absatz, Grenze vorher sichtbar (`/impeccable clarify`)
- `src/core/sourceText/revision.ts:24` umbauen: nur Absätze sperren, die eine Ergänzung überdeckt; Tests zuerst.
- Gesperrte Absätze zeigen ihren Grund am Absatz; der Leistenknopf nennt die Grenze, bevor man den Modus betritt (wenn eine ganze Seite betroffen ist).
- Seitenleiste zeigt, auf welchen Seiten Bearbeitungen liegen (Minor/Spezifität) und markiert Absätze bzw. Seiten mit Sperre für „Text ändern“.
- Umgesetzt (T23.2): Die Seitensperre hatte einen Grund – Ergänzungen liegen an festen Stellen über dem Text und passen nicht mehr, wenn sich Text darunter verschiebt. Er gilt jetzt pro Absatz (`src/core/sourceText/paragraphLocks.ts`, Tests zuerst): gesperrt ist ein Absatz oder eine Textstelle, die eine Ergänzung oder vorgemerkte Schwärzung berührt (Kommentar: der Pin; Textfeld: geschätzte Breite, großzügig; Formen, Bilder, Stempel, Unterschriften: ihre gedrehte Fläche; Zeichnungen: Punkte plus Strich). Andere Absätze wachsen nicht unter eine Ergänzung (sie zählt als Hindernis im Platz darunter, die Platzanzeige rechnet mit), „Absätze darunter nachrücken“ schiebt nichts unter oder aus einer Ergänzung heraus, und `sourceRevisions` prüft als letzte Instanz die tatsächlich berührte Fläche (alter und neuer Absatz laut Analyse des Ergebnisses, bei Nachrücken auch die verschobenen Absätze); ohne diese Angabe lehnt sie bei Ergänzungen auf der Seite weiter ab. Seitenweit bleiben nur Formular, Drehung, Zuschnitt, Skalierung und eine angewendete Schwärzung. Eine vorgemerkte Schwärzung auf einer anderen Seite sperrt nichts mehr. Sichtbar vorher: gestrichelte Bernstein-Kante und Schloss am Rand des Absatzes, Etikett „Gesperrt · Kommentar darauf“ bei Hover/Fokus, die Stellen der Ergänzungen als blasse Folien-Umrisse auf der Seite; ein Klick zeigt die Ablehnungskarte daneben („Diesen Absatz kannst du nicht ändern, weil ein Kommentar darauf liegt.“, „Stattdessen Textfeld darüberlegen“ – beendet „Text ändern“ wie der Knopf, mit Nachfrage bei offenen Änderungen –, „Warum?“, Esc zurück zum Absatz). Die Seitenleiste zeigt in beiden Ansichten die Zahl der Bearbeitungen (türkis, unten) und ein Schloss bei gesperrten Absätzen, für Screenreader als Beschreibung („2 Bearbeitungen · Text ändern: 1 Absatz gesperrt“); ganz gesperrte Seiten (z. B. Formular) nur in „Text ändern“, sonst trüge jede Seite eines Formulars ein Schloss. Ist auf der sichtbaren Seite nichts änderbar, trägt der Leistenknopf „Text ändern“ ein kleines Schloss und nennt den Grund in Tooltip und Beschreibung. Die Analyse dafür läuft nur für Seiten mit Ergänzungen (höchstens 60), im Worker, nacheinander, 300 ms nach der letzten Änderung. Smoke `source-text-locks-smoke`.

### T23.3 „Text ändern“ auf dem Handy (`/impeccable adapt`)
- Beim Öffnen eines Absatzes auf Absatzbreite zoomen; beim Schließen zurück.
- Kopf auf eine Zeile mit „Beenden“; Seitenwechsel ‹ 2/3 › im Kopf.
- Auswege-Sheet verdeckt den bearbeiteten Absatz nicht; „zu lang“ nicht viermal gleichzeitig (Kopf, Popover, Fähnchen, Panel – eine Stelle führt).
- Kopf von „Text ändern“ bricht bei 1440 nicht mit einem Wort um; bei 768 mit offenem Panel nicht sechszeilig.
- Umgesetzt (T23.3): Auf dem Handy wird ein geöffneter Absatz auf seine Breite gezoomt (390: 62 % → 100 %), seine Stelle auf dem Bildschirm bleibt; beim Verlassen kommt der Zoom von vorher zurück, außer er wurde inzwischen von Hand geändert (`src/core/paragraphZoom.ts`, Zustand `ParagraphZoom` frei | gezoomt { vorher, Zoom }, Tests zuerst). Der Kopf ist auf dem Handy eine Zeile (≈ 50 statt 135–178 px): ‹ 2/3 › („Vorherige Seite“/„Nächste Seite“, „Seite 2 von 3“ als Live-Region; dieselbe `showPage`-Steuerung wie die Seitenleiste über `SourceControls`), „Mehr dazu“, „Beenden“ (Name bleibt „Text ändern beenden“); der Titel nur für Screenreader, der Absatz-Zustand am Absatz. Das Auswege-Sheet schiebt den Absatz über sich, auch wenn er beim Tippen wächst oder gezoomt wird; die Ablehnungskarte steht unter dem Absatz und wird ins Bild geholt. „zu lang“ steht nur noch an einer Stelle: beim Tippen im Popover/Sheet (Kopf knapp „Passt nicht · 3 → 6 Zeilen“), danach im Fähnchen am Absatz (Folien-Eintrag nennt Seite und Absatzanfang). Kopf bei 1440 einzeilig (kürzerer Satz, ausgeglichener Umbruch), bei 768 mit offenem Panel zwei Zeilen (Container-Abfrage: Anleitung unter „Mehr dazu“). Smoke `source-text-phone-smoke`.

### T23.4 Handy-Tabs mit kurzen Namen (`/impeccable clarify`, `adapt`)
- Kurze sichtbare Namen nur ≤ 640 px, Schrift ≥ 12 px; Accessible Names voller Wortlaut; Computer unverändert.
- Fokus-Reihenfolge der Tab-Leiste ans Ende (nach Seite und Fußzeile), wenn sauber möglich; sonst offener Punkt.
- Umgesetzt (T23.4): Auf dem Handy (≤ 640 px) zeigen die Tabs „Ausfüllen · Signieren · Notiz · Text ändern · Mehr“ in 12 px (`--text-xs`, Caption der Type-Ramp); „Ausfüllen“, „Text ändern“ und „Mehr“ passen ungekürzt, unter 375 px bekommt „Text ändern“ etwas mehr Breite (gemessen fett bei 320/360/390, nichts umbrochen oder abgeschnitten). Die Kurzwörter stehen zentral als `short` in `src/ui/tools.ts`. „Signieren“ und „Notiz“ stecken nicht im vollen Namen, deshalb hängt der Accessible Name auf dem Handy das sichtbare Wort an den vollen Namen an („Unterschreiben (Signieren)“, „Kommentieren (Notiz)“, `phoneTabName`) – der volle Wortlaut bleibt, Sprachsteuerung findet das gesehene Wort (WCAG 2.5.3). Auf dem Computer unverändert (volle Namen, keine aria-label). Die Tab-Leiste steht auf dem Handy im DOM nach Seite und Fußzeile: App rendert `ToolTabs` nach `.app-footer` in `.tab-dock` (`display: contents`, Klasse `toolbar` für dieselben Stile, `inert` wie die Kopfleiste), in der Kopfleiste nur auf breiteren Schirmen – nie doppelt im Accessibility-Baum. Fokus 390: Datei → Suchen → Unterzeile → Seiten → Details → Exportieren → Tabs. Smoke-Helfer `topBar` umfasst Kopfleiste und Tab-Dock, `task(name)` findet Tabs über den vollen Namen; editor-layout-smoke prüft Schrift, Platz, Namen, Reihenfolge und `inert`. Bekannte Grenze: Wer genau beim Überschreiten von 640 px auf einem Tab steht, verliert den Fokus (Neuaufbau an der anderen Stelle, wie beim Handy-Export seit T22.7).

### T23.5 Kommentare, Touch-Ziele, Fokus (`/impeccable adapt`, `polish`)
- Kommentar-Vorschau unter etwa 80 % Zoom und auf Touch nur bei Auswahl/Hover, sonst nur der Pin.
- Touch-Ziele ≥ 44 px: Notiz-Knöpfe „Kommentar löschen“/„Fertig“, Zoom ±, „Details“, „Was passiert genau?“, Unterschrift „Löschen“; sichtbarer Pin größer als 12 px.
- Offenes Kommentar-Popover in der Fokus-Reihenfolge direkt nach seinem Pin (bzw. Fokus hinein beim Öffnen und zurück beim Schließen).
- Sprungmarke zum Folien-Panel (und zur Statuszeile) für lange Dokumente; Panel-Eintrag beim Tippen nicht „Textfeld „““ (leer sinnvoll benennen).
- Umgesetzt (T23.5): Die Notiz neben dem Pin erscheint erst ab 80 % Zoom; darunter steht nur der Pin, die Notiz zeigt sich bei Hover, auf Touch nie daneben, sondern beim Antippen im Popover (Screenreader unverändert: Pin-Name mit Text, Vorschau `aria-hidden`). Der Pin ist sichtbar mindestens 16 px, auf Touch 20 px, seine Trefferfläche mindestens 24 px, auf Touch 44 px. Auf Touch (`pointer: coarse` oder ≤ 640 px) sind „Kommentar löschen“/„Fertig“, Zoom −/+, „Breite“, „Details“, „Was passiert genau?“ und „Löschen“ der Unterschriftsfläche 44 px hoch bzw. breit; am Computer bleibt es dichter, aber nie unter 24 px (Notiz-Knöpfe 32 px). Damit die Zoom-Zeile auf dem Handy bis 320 px passt, ist „Breite“ unter 400 px nur ein Icon. Das offene Notiz-Popover steht in der Fokus-Reihenfolge direkt nach seinem Pin: Tab vom Pin geht hinein, Umschalt+Tab zurück, Tab nach „Fertig“ schließt es und geht weiter, wohin Tab nach dem Pin ginge (auf dem Handy also vor „Exportieren“); Esc und Strg+Enter behalten den Text und geben den Fokus an den Pin zurück, Enter am Pin öffnet die Notiz zum Tippen, Löschen per Tastatur gibt den Fokus an das Nächste weiter. Zwei Skip-Links vor der Leiste, sichtbar bei Fokus: „Zum Folien-Panel springen“ (Panel-Überschrift, eingeklappt „Auf der Folie“, auf dem Handy der Folie-Zähler) und „Zur Statuszeile springen“. Einträge ohne Text heißen „Textfeld ohne Text“ (wie „Kommentar ohne Text“), „Bild“, „Stempel“, „Feld ausgefüllt“ statt leerer Anführungszeichen (Test zuerst). Smoke `comments-touch-smoke`.

### T23.6 Leisten und Handy-Layout (`/impeccable layout`, `adapt`)
- Zeichenleiste bei Platzmangel (1280/768 mit offenem Panel) an den Rand docken statt über den Seitenanfang; Formleiste auf dem Handy wie die Zeichenleiste oben.
- Schwärzen-Leiste auf 390 deutlich niedriger (≈ 230 px heute); nur ein schwerer gefüllter Knopf.
- Unterschriftsfläche auf dem Handy nutzt das Sheet (heute ≈ 120 px hoch, darunter leer); Vorschaugeist beim Setzen auf Touch.
- Datei-Menü auf 390 als Sheet; bei 768 mit offenem Panel die Seite größer; Fenster-Resize passt neu ein.
- Lange Dateinamen bei 1280/1440 möglichst ganz lesbar (z. B. Mitte kürzen statt Ende, Endung behalten).

### T23.7 Feinschliff, Tokens, Texte (`/impeccable polish`)
- Kontrast „Hier unterschreiben“ ≥ 4,5:1 über Token statt fest codiert; `.demo del` und rgba-Schatten auf Tokens.
- Token-Drift bei Radien und Schriftgrößen in `app.css` auf die Skala aus `DESIGN.md` (Fehlalarme laut Critique ausnehmen).
- Fertig-Satz so, dass er auch bei Browsern mit Speicherort-Frage stimmt.
- Kürzel-Übersicht: „Schließen“ oben erreichbar, Tabelle ohne breite Lücke, straggler „Strg.“ in der Einleitung.
- Überlauf-Abdeckung blendet den nächsten Absatz nicht ganz aus (keine blitzenden Ziffern am Rand).
- `user-select: none` für Leistenbeschriftungen; Sperr-Hinweis bleibt, solange Zeiger oder Fokus am Knopf ist, statt nach 4 s zu verschwinden.
- Andere Tabs sehen eine neu gemerkte Unterschrift ohne Neuladen; Strichbreite der Unterschrift wählbar (zwei Stufen), wenn es ohne neue Speicherung geht.

### T23.8 Abschluss
- Erneute `/impeccable critique`, Vergleich mit 30/40; `DESIGN.md` nachziehen; offene Punkte hier nachtragen.

## Nicht in T23

- Mehrfachauswahl auf der Seite (eigene Funktion, nicht als Vorschlag in der Critique ausgeführt).
- Allgemeine Hilfe über Kürzel-Übersicht und „Mehr dazu“ hinaus.

## Offene Punkte

(werden in T23.8 nachgetragen)
