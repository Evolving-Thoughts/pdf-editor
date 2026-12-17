# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Privatleute**: füllen Formulare, Anträge und Verträge aus, unterschreiben und korrigieren sie, meist gelegentlich und ohne PDF-Fachwissen.
- **Büro und Selbstständige**: arbeiten regelmäßig mit Dokumenten. Sie kommentieren, schwärzen, korrigieren Text und exportieren Tabellen.

## Product Purpose

Ein PDF-Editor, der PDFs vollständig im Browser bearbeitet: Text, Formen, Bilder und Kommentare hinzufügen, Seiten organisieren, schwärzen, komprimieren, Tabellen extrahieren und vorhandenen Originaltext korrigieren. Er ist erfolgreich, wenn jemand ein Dokument fertig bearbeitet und exportiert, ohne es irgendwo hochzuladen.

## Positioning

- **Alles bleibt lokal**: kein Upload-Dienst, kein Konto. PDFs und ihr Bearbeitungsstand („Zuletzt bearbeitet“) bleiben im Browser auf diesem Gerät, und nur **verschlüsselt** (T39.1).
- **Originaltext ändern**: Der vorhandene Text im PDF wird wirklich korrigiert, statt ihn nur mit einer neuen Textbox zu überdecken.

## Operating Context

- Statische Web-App, veröffentlicht auf GitHub Pages; kein Server.
- Echte, oft fremde PDFs: Formulare, gescannte Dokumente, große Dateien, verschlüsselte PDFs.
- Bearbeitete PDFs werden unter „Zuletzt bearbeitet“ lokal gespeichert, **verschlüsselt im Tresor** (AES-GCM; Schlüssel aus einem Passkey über WebAuthn-PRF, ein Passwort nur, wo der Browser das nicht kann). Ohne Tresor speichert die App nichts. Geht der Schlüssel verloren, sind die gespeicherten Daten weg; die PDF-Dateien selbst nicht.
- Eine Unterschrift kann man auf Wunsch in diesem Browser merken (getrennt von „Zuletzt bearbeitet“, ebenso **verschlüsselt im Tresor**, jederzeit löschbar); ohne Häkchen wird nichts gespeichert. Sie ist ein Bild der Unterschrift, keine digitale Signatur.

## Capabilities and Constraints

- Werkzeuge: Textboxen (verschieben, kopieren, drehen), Formen, Bilder, Kommentare, Wasserzeichen, Schwärzen, Suche, Seitenverwaltung, Zuschnitt, Komprimierung, Tabellenexport, Originaltext-Korrektur, Passwortschutz.
- Die Originaltext-Korrektur lehnt Seiten ab, die sie nicht sicher ändern kann (z. B. Formular-PDFs, gedrehte oder zugeschnittene Seiten), und sagt warum.
- Technik: React, TypeScript, Vite, PDF.js, pdf-lib. Der Kern bleibt framework-frei (ADR-004), alle Änderungen laufen über den Befehlsstapel (ADR-002).
- Die Oberfläche gibt es auf Deutsch und Englisch (seit T30); sie folgt der Sprache des Browsers und lässt sich umschalten.

## Evidence on Hand

- QA- und Feature-Dokumentation in `docs/` (z. B. `T13-QA-RESULTS.md`, `t16-source-text.md`).
- Keine Testimonials, Nutzerzahlen oder Pressestimmen vorhanden; diese dürfen nicht erfunden werden.

## Product Principles

1. Daten verlassen nie das Gerät; jede Funktion muss ohne Server auskommen.
2. Ehrlich über Grenzen: lieber klar ablehnen und begründen als ein Dokument still verfälschen.
3. Gelegentliche Nutzer kommen ohne Einarbeitung zurecht, Vielnutzer werden nicht ausgebremst.
4. Jede Bearbeitung ist rückgängig zu machen.

## Accessibility & Inclusion

- Sprachen: Deutsch und Englisch.
- Muss auf dem Handy nutzbar sein (bis 390 px Breite).
- Tastaturbedienung und Screenreader-Unterstützung sind Pflicht.
