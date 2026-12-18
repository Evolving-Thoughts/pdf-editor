# T39: Neue Funktionen aus dem Vergleich mit anderen PDF-Programmen

Stand 2026-12-17. Grundlage: Vergleich mit BentoPDF, Acrobat, PDF24, Smallpdf, iLovePDF, PDF Expert, PDFgear, Stirling-PDF und die Entscheidungen des Nutzers dazu. Diese Spec legt fest, was gebaut wird und in welcher Reihenfolge; jedes Ticket bekommt vor dem Bau seine eigene, ausführliche Übergabe (Muster: `docs/t36-uebergabe/`).

Voraussetzung für T39.4: T38 („Text ändern“ lockern, `docs/t38-text-aendern-lockern.md`), damit neue Formularfelder „Text ändern“ nicht mehr für das ganze Dokument sperren.

## Warum

Die App hat echte Alleinstellungsmerkmale (Originaltext ändern im Browser ohne Upload, Schwärzen mit Gegenprüfung, ehrliche Prüfung vor dem Export, ein Dokument in einem Arbeitsgang). Im Alltag fehlen ihr aber Dinge, die Privatleute und Büros von anderen Programmen kennen: starre Formulare ausfüllen, Scans vom Handy, Upload-Grenzen von Portalen, Weitergeben vom Handy, Kopien schützen. Alles muss ohne Server gehen (PRODUCT.md, Prinzip 1).

## Entscheidungen des Nutzers

- **Nichts liegt unverschlüsselt im Browser.** Das gilt für alles, was die App dauerhaft speichert: „Zuletzt bearbeitet“, gemerkte Unterschrift, gemerkte eigene Angaben. Die bestehenden unverschlüsselten Speicher werden umgestellt.
- Der Schlüssel soll aus etwas kommen, das man nicht verliert (Passkey, möglichst über das Konto synchronisiert). Geht er doch verloren, ist das hinnehmbar: Angaben gibt man neu ein, gespeicherte PDFs sind dann weg. Lieber das als unverschlüsselt.
- Formularfelder werden **automatisch vorgeschlagen**, sodass man sofort ausfüllen kann; das Werkzeug zum Setzen und Korrigieren von Hand ist dasselbe. **Scans gehören dazu**: Sobald „Text erkennen“ läuft, werden auch Felder vorgeschlagen.
- Zurückgestellt, nicht verworfen: **HEIC-Bilder** (iPhone) und **PDF/A-Export**. Bei der nächsten Planung wieder vorlegen.

## Tickets und Reihenfolge

| Ticket | Inhalt | hängt ab von |
|---|---|---|
| T39.1 | Verschlüsselter Speicher (Tresor) und Umstellung der bestehenden Speicher | – |
| T39.2 | Offline als App (PWA) | – (sinnvoll nach T39.1) |
| T39.3 | Eigene Angaben merken und einsetzen | T39.1 |
| T39.4 | Formularfelder vorschlagen, setzen, ausfüllen (digital und Scan) | T38 |
| T39.5 | Sensible Daten zum Schwärzen vorschlagen | – |
| T39.6 | Auf eine Zielgröße komprimieren | – |
| T39.7 | Teilen statt Herunterladen | – |
| T39.8 | Wasserzeichen | – |
| T39.9 | Formulare reduzieren und Metadaten bereinigen beim Export | – |
| T39.10 | Mit dem Handy scannen, gerade rücken | – (T39.4 nutzt es für Scans) |
| T39.11 | Seiten als Bild speichern (optional) | – |
| T39.12 | Beim Schwärzen Anfangsbuchstaben stehen lassen | – (passt zu T39.5) |

**Vorgabe des Nutzers**: Alles (T38 und T39) auf einem Branch, `claude/text-aendern-lockern`, mindestens ein Commit pro Änderung, ein Sammel-PR. Deshalb laufen die Tickets nacheinander in einem Checkout, nicht parallel. Reihenfolge: T39.5 mit T39.12, T39.8, T39.6, T39.7, T39.9, T39.11, T39.10, T39.4, dann T39.1, T39.2, T39.3. Pro Ticket nur Typecheck und die betroffenen Tests; volle Suiten, Smokes und `verify` laufen einmal am Ende.

T39.1 betrifft eine unumkehrbare Aktion und T39.3 baut darauf. Annahme bis zur Klärung: Passkey bevorzugt, Passwort nur, wo der Browser keinen Schlüssel aus einem Passkey ableiten kann; kein zusätzliches Pflichtpasswort.

---

## T39.1 Verschlüsselter Speicher (Tresor)

**Verhalten**
- Beim ersten Speichern (Zuletzt bearbeitet, Unterschrift merken, Angaben merken) richtet der Nutzer einmal den Schutz ein: bevorzugt mit einem **Passkey** (Fingerabdruck, Gesicht, Geräte-PIN; der Schlüssel wird über die WebAuthn-PRF-Erweiterung abgeleitet), wo der Browser das nicht kann, mit einem **Passwort**. Der Dialog sagt in einem Satz, was bei Verlust passiert.
- Danach liegt jeder gespeicherte Inhalt nur verschlüsselt im Browser (AES-GCM über WebCrypto, eigener Zufallswert pro Eintrag). Auch Name, Seitenzahl und Vorschaubild in der Liste „Zuletzt bearbeitet“ sind Inhalt und verschlüsselt.
- Beim nächsten Besuch ist der Tresor gesperrt. Die App ist sofort nutzbar; erst wer „Zuletzt bearbeitet“ öffnet oder speichern will, entsperrt (ein Fingerabdruck bzw. das Passwort). Entsperrt bleibt er bis zum Schließen des Tabs; „Sperren“ ist jederzeit möglich.
- **Schlüssel verloren** (Passkey gelöscht, Passwort vergessen): „Tresor zurücksetzen“ löscht nach Rückfrage alle verschlüsselten Einträge und richtet neu ein.
- **Umstellung**: Bestehende unverschlüsselte Einträge werden beim Einrichten verschlüsselt und die Klartexte danach gelöscht. Wer nicht einrichtet, behält bis dahin den alten Stand, es kommt aber nichts Neues unverschlüsselt dazu. Scheitert die Umstellung eines Eintrags, bleibt er im alten Zustand und die App sagt welcher; nie halb verschlüsselt.

**Zustand (Präventionsmodus)**: ein Typ `Vault = none | locked | unlocking | open | failed(reason)` statt verteilter Flags; Speichern ist nur in `open` möglich, jeder andere Zustand antwortet mit einem Grund.

**Unumkehrbar**: Abschnitt 3 und 4 in `docs/unumkehrbare-aktionen.md` werden neu geschrieben (Zurücksetzen löscht alles, Umstellung löscht Klartexte). Tests und Blick des Nutzers vor dem Merge.

**Offene Fragen**: Passwort-Ableitung (PBKDF2 aus WebCrypto mit hoher Rundenzahl oder Argon2 als WASM); ob ein Passkey zusätzlich ein Passwort als Rückfall bekommt; welche Browser PRF heute können (vor dem Bau prüfen).

**Fertig, wenn**: In den Browser-Speichern (IndexedDB, localStorage) findet ein Test nach dem Speichern keinen Klartext (Name, Text der PDF, Unterschriftsbild); Entsperren, Sperren, Zurücksetzen und Umstellung sind als Smoke abgedeckt; Hilfe, PRODUCT.md und Startseite sagen „verschlüsselt“.

**Umgesetzt** (`src/core/vault/*`, `src/core/persistence/*`, `useVault`, `VaultDialog`, `tests/core/vault/*`, `vault-smoke`, ADR-007): AES-GCM-256 mit eigenem IV pro Eintrag, jeder Eintrag an seinen Ort gebunden (AAD). Schlüssel aus dem Passkey über PRF und HKDF-SHA-512; Passwort (PBKDF2-SHA-512, 210 000 Runden) nur, wo `getClientCapabilities()` kein PRF meldet oder der Passkey keins liefert. Offene Fragen entschieden: PBKDF2 statt Argon2 (keine WASM-Abhängigkeit), kein Passwort als zweiter Rückfall neben dem Passkey. Abweichungen: Der Zustand hat zusätzlich `checking` (Lesen der Einstellungen beim Start). Eingerichtet wird auf Angebot (Startseite, Dateimenü, Speicherzeile, „Jetzt speichern“, „Unterschrift merken“), nicht erzwungen beim Öffnen eines PDFs; wer ohne Tresor ein geändertes Dokument verlässt, wird gefragt. Altdaten werden beim Einrichten oder Entsperren verschoben (Eintrag für Eintrag, Klartext erst nach dem Zurücklesen gelöscht); ohne Tresor nennt die Startseite sie und bietet „In den Tresor legen“ und „Löschen …“. Entwürfe aus Datenbank-Version 3 (vor der Seitenidentität) werden genannt, aber nicht verschoben. Ein Passkey braucht einen Hostnamen: unter `http://127.0.0.1` gibt es nur das Passwort.

## T39.2 Offline als App (PWA)

**Verhalten**: Manifest und Service Worker; die App lässt sich installieren und startet ohne Netz, auch mit Texterkennung (OCR-Daten werden beim ersten Gebrauch oder auf Wunsch vorab gespeichert, mit Größenangabe). Eine neue Version wird erst nach Rückfrage geladen, nie mitten in der Arbeit.

**Fertig, wenn**: Smoke lädt die App, schaltet das Netz ab, lädt neu, öffnet, bearbeitet und exportiert ein PDF; Lighthouse-PWA-Prüfung ohne Fehler; Update-Ablauf getestet.

**Umgesetzt** (`pwa/sw.js`, `pwa/plugin.ts`, `public/manifest.webmanifest`, `src/core/pwa/appUpdate.ts`, `useAppUpdate`, `tests/core/pwa/appUpdate.test.ts`, `pwa-smoke`): Manifest mit relativen Pfaden (`start_url`/`scope` `./`), Icons 192/512 und maskierbar (`scripts/make-app-icons.mjs`). Der Service Worker entsteht beim Build mit der Liste aller Dateien aus `dist` (ohne `ocr/`) und hält sie in `pdf-editor-app-<Version>`; Navigationen bekommen das gespeicherte `index.html`, alles unter dem Pfad der App kommt aus dem Cache, sonst aus dem Netz. Die Daten der Texterkennung (16 MB) kommen beim ersten Gebrauch in `pdf-editor-ocr-<Stand>`. Ein neuer Service Worker wartet (kein `skipWaiting` beim Installieren): ohne offenes Dokument übernimmt er sofort, mit offenem zeigt die Speicherzeile „Neue Version bereit · Neu laden“, und „Neu laden“ fragt wie ein Dokumentwechsel. Die Version davor bleibt eine Runde, damit ein anderer Tab noch seine nachgeladenen Teile findet. Nur im Produktions-Build. Abweichungen: „OCR-Daten auf Wunsch vorab speichern, mit Größenangabe“ fehlt noch (nur beim ersten Gebrauch). Statt der Lighthouse-PWA-Prüfung (seit Lighthouse 12 entfernt) prüft `pwa-smoke` Manifest, Icons, Steuerung durch den Service Worker, Cache-Inhalt, Update-Ablauf und Offline-Öffnen, -Bearbeiten und -Exportieren. Der Smoke bedient `dist` selbst (unter dem Pfad, für den gebaut wurde), statt `vite preview`, damit er eine neue Version vortäuschen und das Netz wirklich abschalten kann.

## T39.3 Eigene Angaben merken und einsetzen

**Verhalten**: Eine kleine Liste eigener Angaben (Name, Anschrift, Geburtsdatum, E-Mail, Telefon, IBAN, frei benannte weitere), gespeichert nur im Tresor (T39.1). Beim Ausfüllen eines Feldes oder Textfelds schlägt die App passende Angaben vor (nach Feldname und Beschriftung, siehe T39.4); ein Klick setzt sie ein. Nichts wird ohne Klick eingesetzt.

**Fertig, wenn**: Angaben speichern, entsperren, in ein echtes Formularfeld und in ein Textfeld einsetzen, löschen; Test, dass ohne geöffneten Tresor nichts gespeichert wird.

**Umgesetzt** (`src/core/profile.ts`, `DetailsDialog`, `DetailSuggestions`, `tests/core/profile.test.ts`, `details-smoke`): Die Angaben liegen als ein versiegelter Eintrag `profile` im Tresor; ohne offenen Tresor wirft Speichern `VaultClosedError` und es wird nichts geschrieben, gesperrt wird nichts angeboten. „Eigene Angaben …“ steht im Dateimenü und auf der Startseite neben „Tresor sperren“. Arten: Name, Vorname, Nachname, Straße, PLZ, Ort, Anschrift, Geburtsdatum, E-Mail, Telefon, IBAN und frei benannte. Welche Art ein Feld will, liest `kindFor` aus Name und Beschriftung (deutsche und englische Wörter); „Name“ bietet auch Vor- und Nachnamen an, eine frei benannte Angabe passt, wenn ihre Bezeichnung in der Beschriftung steht. Angeboten wird unter einem leeren Textfeld im Fokus: echte Formularfelder (ohne Passwortfelder), Felder aus T39.4 und Textfelder (dort alle Angaben). Ein Klick setzt ein, als ein Rückgängig-Schritt; ohne Klick nichts. Abweichung: Im Textfeld erreicht man die Liste nur mit Maus oder Finger, nicht mit Tab (der Fokus bleibt im Textfeld); in Formularfeldern geht beides. Felder aus T39.4 sind im Smoke nicht eigens geprüft, nur echte Formularfelder und Textfelder.

## T39.4 Formularfelder vorschlagen, setzen, ausfüllen

**Verhalten**
- Auf Seiten ohne echte Felder sucht die App **Linien, Kästchen und Unterstrich-Felder** neben Beschriftungen („Name: ____“, „□ ja □ nein“) und zeigt sie als Vorschläge direkt auf der Seite. Man kann sofort hineinschreiben; ein Vorschlag, in den man schreibt, wird ein echtes Feld.
- Werkzeug „Formularfeld“: Textfeld und Ankreuzfeld per Ziehen setzen, verschieben, Größe ändern, löschen, benennen. Dasselbe Werkzeug korrigiert Vorschläge; „Alle übernehmen“ und „Alle verwerfen“ für die Vorschläge einer Seite.
- Export schreibt **echte AcroForm-Felder** (mit Darstellung, damit sie in jedem Programm sichtbar sind); auf Wunsch reduziert (T39.9).
- **Digitale PDFs**: Linien und Rechtecke aus den Zeichenbefehlen der Seite. **Scans**: Nach „Text erkennen“ im selben Schritt Linien und Kästchen im Seitenbild suchen; die erkannten Wörter liefern die Beschriftungen.
- Feldnamen aus der Beschriftung („Name“, „Geburtsdatum“), daraus die Vorschläge in T39.3.
- Ehrlich: Die App sagt, wie viele Felder sie gefunden hat, und dass Vorschläge zu prüfen sind.

**Offene Fragen**: Bildanalyse für Scans (eigener kleiner Linien- und Kästchensucher oder eine Bibliothek wie OpenCV.js, mehrere MB); Feldtypen über Text und Ankreuzfeld hinaus (Datum, Auswahl) erst später.

**Fertig, wenn**: Für mindestens drei echte starre Formulare (darunter ein Scan) werden die Felder in Tests gefunden (Trefferquote festhalten); exportierte Felder lassen sich in einem zweiten Programm (pdf.js-Formularansicht im Test) ausfüllen; „Text ändern“ bleibt auf diesen Seiten nutzbar (T38).

**Umgesetzt** (`src/core/formFields/*`, `src/core/pdf/addedFields.ts`, `FieldView`, `useFieldSuggestions`, `form-fields-smoke`):
- Formularfelder sind ein eigenes Seitenobjekt (`FieldOverlay`, Art `field`): verschieben, Größe ändern, über Seiten tragen, eine Vierteldrehung der Seite tauscht die Seiten und lässt das Feld aufrecht. Jede Änderung ist ein Befehl, Tippen während eines Besuchs im Feld ist ein Schritt. Der Export schreibt echte AcroForm-Felder mit Darstellung (Helvetica, Drehung der Seite, Namen eindeutig: „Name 2“). `tests/core/formFields.test.ts` füllt sie mit pdf-lib aus, liest die Widgets mit pdf.js und öffnet die Datei wieder als Formular-PDF.
- Suche ohne Bibliothek, mit eigenem Code wie in T39.10: Digitale Seiten liefern ihre Linien und Rechtecke aus den Zeichenbefehlen, einschließlich Form-XObjects (`vectors.ts`). Bei Scans mit erkanntem Text liefert das Seitenbild nach einer Otsu-Schwelle die waagerechten und senkrechten Linien; Textzeilen fallen über die Dicke heraus (`maskFromPicture`). Aus der Linienmaske werden geschlossene Flächen (Kästchen, Zellen) und Schreiblinien. Die Beschriftung links, darüber oder im Zellkopf gibt den Namen. Dazu kommen Unterstrich- und Punktreihen aus dem Seitentext, Inhaltsverzeichnis-Punkte ausgenommen.
- Vorschlags-Sitzung als ausdrücklicher Zustand je Seite (`searching | ready | failed`, `suggestionSession.ts`): Gesucht wird, sobald eine Seite zu sehen ist. Eine späte Antwort für ein anderes Dokument oder einen alten Stand wird verworfen, Verworfenes kommt nicht wieder. Eine neue Fassung der Seite (Text erkannt, Text geändert) sucht neu.
- Trefferquote (`tests/core/formFieldRecall.test.ts`, Felder der echten Formulare entfernt und wiedergefunden; als Untergrenze im Test):

| Formular | gefunden | Vorschläge richtig |
|---|---|---|
| kg1 (Kindergeld, digital) | 69/92 (75 %) | 63/68 (93 %) |
| dod_character (große freie Felder) | 6/12 (50 %) | 2/5 (40 %) |
| fw9 (IRS W-9) | 12/23 (52 %) | 12/16 (75 %) |
| kg1 als Scan (150 dpi, verrauscht) | 67/92 (73 %) | 61/76 (80 %) |

**Abweichungen und offen**:
- Den Scan-Fall belegt kg1 als gerendertes, verrauschtes Bild (plus ein synthetischer 200-dpi-Scan in `formFieldSuggestions.test.ts`). Ein echt fotografiertes Formular liegt nicht unter den Fixtures.
- Einen Vorschlag „korrigiert“ man, indem man ihn übernimmt und das Feld dann mit dem Werkzeug verschiebt oder seine Größe ändert. Nach Rückgängig kommt der übernommene Vorschlag nicht zurück.
- Nur Text und Ankreuzfeld, kein Datumsfeld. Große freie Flächen ohne Linien (dod_character) werden kaum vorgeschlagen.
- Zeichen außerhalb der Standardschrift werden im exportierten Feld zu „?“, ohne Hinweis vorab. Die Liste der Schwärzen-Folgen nennt Felder nicht, die ein angewendeter Bereich entfernt.
- Die Suche läuft im Hauptthread (pro Seite meist unter 100 ms, Scans auf etwa 150 dpi verkleinert). In signierten Dokumenten und auf Seiten mit eigenen Feldern oder XFA gibt es keine Vorschläge; das Werkzeug selbst bleibt dort wie die anderen nutzbar.
- Taste N statt F, weil F frei bleiben soll (`tests/ui/shortcuts.test.ts`).

## T39.5 Sensible Daten zum Schwärzen vorschlagen

**Verhalten**: „Sensible Daten finden“ im Schwärzen-Werkzeug durchsucht das Dokument ohne KI nach:
- Angaben mit Prüfziffer: IBAN (Modulo 97), Kreditkarte (Luhn), Steuer-ID, Sozialversicherungsnummer, Personalausweis- und Passnummer;
- festen Formaten: E-Mail, Telefonnummer, BIC, Postleitzahl mit Ort, Straße mit Hausnummer, Datum;
- Werten neben Beschriftungen wie „Name“, „Geburtsdatum“, „geb.“, „Anschrift“, „Kundennummer“;
- Namen, die der Nutzer einmal eingibt (alle Vorkommen).
Treffer werden **vorgemerkte Schwärzungen, an Text gebunden**, nach Art gruppiert und einzeln oder gruppenweise abwählbar. Die App sagt, nach welchen Arten sie gesucht hat und dass Namen nur gefunden werden, wenn man sie angibt. Gescannte Seiten ohne Text: Hinweis auf „Text erkennen“.

**Auffindbarkeit (Nachtrag des Nutzers)**: „Suchen und alle Treffer schwärzen“ gibt es schon (Suchfenster, „Alle Treffer schwärzen (n)“), der Nutzer kannte es aber nicht. Das Schwärzen-Werkzeug bekommt deshalb einen eigenen Einstieg „Wörter suchen und schwärzen …“, der das Suchfenster öffnet, und „Sensible Daten finden“ sitzt daneben. Beide enden im selben Ablauf: Treffer werden vorgemerkt, man prüft sie und wendet dann an.

**Fertig, wenn**: Property-Tests für die Prüfziffern (gültige werden gefunden, eine geänderte Ziffer nicht); Testdokument mit allen Arten, Trefferliste stimmt; bestehende Schwärzen-Garantien (Gegenprüfung, Anschnitt) unverändert, `src/core/redaction/*` unberührt.

## T39.12 Anfangsbuchstaben stehen lassen (Nachtrag des Nutzers)

**Warum**: Bei Juristen ist es üblich, von einem Namen den ersten Buchstaben stehen zu lassen („Herr M.“). Heute schwärzt die App bei einem Treffer im Wort immer das ganze Wort.

**Verhalten**
- Beim Schwärzen aus der Suche, aus „Sensible Daten finden“ (Namen) und aus einer Textauswahl wählt man: **ganzes Wort** (wie heute) oder **Anfangsbuchstaben stehen lassen**. Die Wahl gilt für alle Treffer des Vorgangs und bleibt für das nächste Mal gemerkt (keine Dokumentdaten, nur die Einstellung).
- Der Bereich beginnt genau an der Grenze zwischen erstem und zweitem Zeichen und endet am Wortende; ein Bindestrich-Name („Müller-Lüdenscheidt“) behält je Teil den Anfangsbuchstaben.
- Diese gewollte Grenze im Wort ist **kein Anschnitt**: Die Warnung „schneidet ein Wort an“ und die Rückfrage vor dem Export kommen dafür nicht, für alle anderen Bereiche weiter wie bisher. Die Gegenprüfung prüft, dass unter dem Bereich nichts übrig ist und außerhalb nur der erste Buchstabe steht.
- Ehrlich: Der Hinweis sagt, dass die Länge des Balkens die Länge des Namens verrät.

**Hinweis**: Die Erkennung von Anschnitt und die Gegenprüfung liegen in `src/core/redaction/*`. Der Nutzer hat diese Funktion ausdrücklich gewünscht; die Übergabe für das Ticket muss trotzdem genau benennen, was dort geändert wird, und es braucht seinen Blick vor dem Merge (unumkehrbare Aktion Nr. 1).

**Fertig, wenn**: Test schwärzt „Mustermann“ mit stehendem „M“ und findet in der exportierten Datei nur „M“, kein weiteres Zeichen unter oder neben dem Bereich; Bindestrich-Namen getestet; die Anschnitt-Warnung kommt für diese Bereiche nicht, für einen gezogenen Bereich mitten im Wort weiter.

## T39.6 Auf eine Zielgröße komprimieren

**Verhalten**: Im Export „Höchstens … MB“ (Vorschläge 1, 2, 5, 10 MB). Die App probiert Stufen (Bildauflösung, JPEG-Qualität) und nimmt die beste, die passt; geht es nicht, sagt sie die kleinste erreichbare Größe und was dafür nötig wäre (z. B. Seiten als Bild). Nie still unter eine Lesbarkeitsgrenze.

**Fertig, wenn**: Test mit einem großen Scan-PDF erreicht die Zielgröße; Test, bei dem sie unerreichbar ist, bekommt die ehrliche Meldung; Dauer bleibt mit Fortschritt und Abbrechen bedienbar.

**Umgesetzt** (`src/core/pdf/targetSize.ts`, Größe „Auf eine Zielgröße bringen“ im Export-Dialog, `tests/core/targetSize.test.ts`): Fünf Stufen von 2400 px/0,9 bis zur Lesbarkeitsgrenze 1200 px/0,6 (ein A4-Scan behält etwa 100 dpi). Zuerst die Grenze: passt selbst sie nicht, sagt der Dialog die kleinste Größe und warum (Bilder schon an der Grenze, oder Inhalt, den die App nicht verkleinert) und dass nur weniger Seiten helfen; die kleinste Fassung lässt sich trotzdem herunterladen. Sonst sucht er binär die mildeste passende Stufe, höchstens vier Durchläufe, im Export-Worker mit Fortschritt pro Durchlauf und Abbrechen. MB heißt hier 1 000 000 Byte wie bei Portalen; der Export-Dialog zeigt Größen deshalb jetzt in MB/kB statt MiB/KiB. Abweichung: Als Ausweg nennt der Dialog weniger Seiten (Extrahieren), nicht „Seiten als Bild“, weil Bilder einer Seite meist größer sind als ihr Text.

## T39.7 Teilen statt Herunterladen

**Verhalten**: Wo der Browser Dateien teilen kann (Web Share API mit Dateien), bietet der Export „Teilen …“ neben „Herunterladen“; sonst nur Herunterladen. Dieselbe Export-Freigabe wie beim Herunterladen (Schwärzen, Passwort).

**Fertig, wenn**: Der Teilen-Weg ruft die Freigabe genauso auf wie der Download (Test); Smoke mit nachgebildetem `navigator.share`.

**Umgesetzt** (`src/core/exportDelivery.ts`, `requestStart` in `exportFlow.ts`, `exportGate` in `exportClearance.ts`, `tests/core/exportDelivery.test.ts`, `share-smoke`): „Teilen …“ steht neben „PDF herunterladen“, wo `navigator.canShare({ files })` eine PDF annimmt, und nur dort, wo der Hauptknopf herunterlädt (ohne Optimierung oder nach dem Vorbereiten). Beide Knöpfe gehen durch dieselbe Funktion. Ein geschlossenes Teilen-Menü (`AbortError`) lässt die Datei vorbereitet im Dialog, ohne Fehler. Hat das Vorbereiten so lange gedauert, dass der Browser das Teilen ohne neuen Tipp ablehnt (`NotAllowedError`), wartet die Datei ebenso und der Dialog bittet um einen weiteren Tipp.

## T39.8 Wasserzeichen

**Verhalten**: Text (z. B. „Nur zur Vorlage bei …“, mit Datum auf Wunsch), Schrägstellung, Größe, Farbe, Deckkraft; alle oder gewählte Seiten. Liegt bis zum Export als Teil der Folie (wie Seitenzahlen, Kopf- und Fußzeile), beim Export fest in die Seiten geschrieben. Hinweis, dass ein Wasserzeichen sich mit Aufwand entfernen lässt; wer das verhindern will, exportiert die Seiten als Bild.

**Fertig, wenn**: Rückgängig, Export und erneutes Öffnen getestet; Wasserzeichen sperrt Text ändern nicht für die ganze Seite (nur, wo es den Absatz überdeckt, wie andere Folie).

**Umgesetzt** (`src/core/watermark.ts`, `WatermarkDialog`, `tests/core/watermark.test.ts`, `watermark-smoke`): Ein Textfeld pro Seite mit `watermark`, Farbe und Deckkraft, auf dem Weg der Seitenzahlen. Abweichungen: Das Wasserzeichen sperrt *gar keinen* Absatz, weil eine schräge Zeile über die Seitenmitte sonst fast alle sperren würde; es liegt über allem und Text ändern verschiebt es nicht. Auf der Seite ist es nicht wählbar (es läge sonst über Formularfeldern und Text), nur im Dialog. Der Hinweis nannte Schwärzen statt „als Bild exportieren“, solange es T39.11 nicht gab; seit T39.11 nennt er beides.

## T39.9 Formulare reduzieren und Metadaten bereinigen

**Verhalten**: Zwei Schalter im Export. *Formulare reduzieren*: Feldinhalte werden fester Seiteninhalt, die Felder verschwinden. *Metadaten bereinigen*: Autor, Programm, Erstell- und Änderungsdatum, XMP und Dokument-ID werden entfernt; was bleibt, zeigt der Dialog. Die Prüfung vor dem Export nennt beides.

**Fertig, wenn**: Test liest die exportierte Datei und findet keine Felder bzw. keine der entfernten Angaben; Feldwerte sind nach dem Reduzieren sichtbar.

**Umgesetzt** (`src/core/pdf/exportCleanup.ts`, `src/core/exportChoices.ts`, Gruppe „Aufräumen vor dem Weitergeben“ unter „Weitere Einstellungen“, `tests/core/exportCleanup.test.ts`): Reduzieren zeichnet die sichtbare Erscheinung jedes Widgets (bei Kästchen den Zustand aus `/AS`) nach PDF 32000 12.5.5 in die Seite, entfernt die Widgets und das ganze AcroForm (eigene Umsetzung statt `form.flatten()` von pdf-lib, das Widgets auf der Seite stehen lässt und `Matrix`/`BBox` nicht beachtet); Felder ohne Erscheinung bekommen vorher eine wie beim Export. Der Schalter erscheint nur, wenn die Prüfung Felder findet. Bereinigen entfernt Info-Wörterbuch, XMP (auch an Seiten, Bildern, Schriften), `PieceInfo`, `LastModified` und die Dokument-ID. Was bleibt (Seiteninhalt, Kommentare mit Verfassernamen aus dem Original, Lesezeichen, Anhänge, Felder, Dateiname), nennt die Prüfung in einer eigenen Zeile. Abweichung: Mit Passwort schreibt die Verschlüsselung eine neue Dokument-ID; die Prüfung sagt das. Kommentar-Verfasser des Originals bleiben (genannt, nicht entfernt).

## T39.10 Mit dem Handy scannen

**Verhalten**: „Scannen“ öffnet die Kamera (auf dem Handy die Rückkamera), erkennt die Blattkanten, rückt perspektivisch gerade und lässt die Ecken von Hand nachziehen; mehrere Seiten nacheinander; Ergebnis als neues PDF oder als eingefügte Seiten. Danach wird „Text erkennen“ angeboten (und damit T39.4). Gerade rücken gibt es auch für schon vorhandene schiefe Scan-Seiten.

**Offene Fragen**: Bibliothek für Kantenerkennung (Größe, Lizenz); iPhone-Safari und Android-Chrome sind Pflicht-Prüfoberflächen.

**Fertig, wenn**: Test mit schief fotografierten Beispielbildern (Kanten gefunden, Ergebnis gerade); Smoke mit nachgebildeter Kamera; geprüft in WebKit.

**Umgesetzt** (`src/core/scan/*`, `ScanDialog`, `CornerEditor`, `StraightenDialog`, `tests/core/scanFindSheet.test.ts`, `tests/core/scanSession.test.ts`, `scan-smoke`): Eigener Kantensucher statt OpenCV.js (das wären rund 8 MB WASM/JS für eine Handvoll Funktionen; eigener Code: ein paar hundert Zeilen, keine neue Lizenz). Graustufen, Weichzeichnen, Schwelle nach Otsu, alles Dunkle am Bildrand ist Unterlage, die größte übrige Fläche ist das Blatt; ihre Hülle, das größte Viereck darin, jede Ecke über an die Kanten gelegte Geraden verfeinert. Für vorhandene Scan-Seiten misst er die Schräglage der Zeilen (Projektionsprofil, ±10°). Rechnung im Worker (`scan.worker.ts`), auf 400 px verkleinert etwa 30 ms für ein 1920×1080-Bild, Ecken auf wenige Pixel genau. Seiten werden JPEG (Qualität 0,8), 200 dpi bei A4 als Obergrenze, nie mehr, als das Bild hergibt; das Blatt rastet auf A4 oder Letter ein, wenn es um weniger als 7 % abweicht. Die Kamera wird erst auf „Kamera verwenden“ angefragt (Rückkamera); ohne Kamera, ohne Erlaubnis oder ohne https nennt der Dialog den Grund und nimmt ein Foto (Dateiauswahl ohne `capture`, damit das Handy Kamera und Fotos anbietet). Einfügen geht über `PagesSession.insert` (ein Rückgängig-Schritt), danach öffnet auf Wunsch „Text erkennen“ mit genau diesen Seiten. „Gerade rücken“ in der Seitenverwaltung ersetzt eine Seite durch ihr gerades Bild (`straightenPage`, ein Rückgängig-Schritt), lehnt geschwärzte Seiten und Seiten mit Formularfeldern ab. Die Bildbausteine (`raster.ts`, `geometry.ts`: Schwelle, Regionen, Hülle, Geraden) sind für die Linien- und Kästchensuche von T39.4 gedacht.

## T39.11 Seiten als Bild speichern (optional)

**Verhalten**: Export einzelner oder aller Seiten als PNG oder JPG in wählbarer Auflösung; mehrere Seiten als ZIP. Mit Folie oder ohne.

**Fertig, wenn**: Test prüft Bildgröße und Anzahl.

**Umgesetzt** (`src/core/pageImages.ts`, `rasterizeExport` in `loadPdf.ts`, „Speichern als: Seiten als Bilder“ unter „Weitere Einstellungen“, `tests/core/pageImages.test.ts`, `page-images-smoke`): Die Export-PDF entsteht im Export-Worker wie sonst (ohne Folie: ohne Seitenobjekte), PDF.js rendert sie im Hauptfenster Seite für Seite auf weißem Papier; Seiten: alle oder eine Liste wie „1, 3-5“; PNG oder JPG (Qualität 0,92); 72, 150 oder 300 dpi, gedeckelt auf 16 Megapixel und 8192 px Kante. Mehrere Bilder kommen als ZIP über `fflate` (schon im Projekt, `zipSync`, ungepackt gespeichert). Abweichungen: kein Passwort (Bilder haben keins) und kein Teilen für Bilder (ein ZIP nimmt das Teilen-Menü oft nicht an). Der Hinweis beim Wasserzeichen nennt jetzt „Seiten als Bilder“.

---

## Zurückgestellt

- **HEIC** (iPhone-Fotoformat): braucht einen eigenen Decoder (ca. 1 MB), betrifft nur Dateien, die vom iPhone auf andere Rechner kopiert wurden.
- **PDF/A**: regelkonform im Browser aufwendig (Schriften, Farbprofile); darf nur angeboten werden, wenn das Ergebnis geprüft konform ist.
- Bewusst nicht: KI-Chat und Zusammenfassen, Unterschriften bei anderen anfordern (brauchen Server), Umwandler für Office-Formate.
