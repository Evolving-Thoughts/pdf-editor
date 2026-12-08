---
version: 1
slug: "src-ui-app-tsx"
primary_target: "src/ui/App.tsx"
related_targets: []
---

# Surface brief: Editor-App (ganze Oberfläche)

**Scope:** Redesign der gesamten App-Oberfläche (Start, Editor, Handy, Export, Schwärzen, Text ändern). Modus Operate, Genre Quiet mit Vertrauen. Ersetzt den alten Look (Vite-Template, Lila), behält Funktionen, Befehlsstapel und ehrliche Texte.
**Audience/Job:** Privatleute füllen aus, unterschreiben, exportieren; Büro kommentiert, schwärzt, korrigiert Originaltext.
**Referenz-Sketch:** docs/design/mischung.html (gewählte Mischung; alle Varianten im Artifact „PDF-Editor Richtungen“).
**Offen:** Produktname; „Folie abheben“, Befehlskürzel für Werkzeuge, Nachrücken, Etwas enger setzen, Zeichen aus anderen Seiten (dieselbe Schrift, Umrissvergleich) sind neue Funktionen; Handy mit fünf Einträgen unten prüfen.

## Direction contract

THESIS: Bearbeiten auf einer Folie über dem unveränderten Original; beim Export entsteht ein echtes PDF mit eingeschriebenen Änderungen. Vorhandener Text wird wirklich geändert, mit ehrlichen Grenzen und Auswegen statt Sackgassen. Verweigert die graue Werkzeugwand mit 27 gleichrangigen Knöpfen.
OWN-WORLD: Kühler heller Grund, obere Leiste als volle Graphit-Petrol-Fläche, Folien-Türkis für aktive Werkzeuge, Folienkanten und Hauptaktion; vorgemerkte Schwärzung als feines Kreuzmuster in Petrol, angewendet volles Schwarz; Rot nur für endgültiges Schwärzen. Figtree für die Oberfläche, Strich-Icons wie in der Bordkarte.
STORY: Start erklärt Original → Folie → fertiges PDF und „Text wirklich ändern“; man öffnet, füllt aus, unterschreibt, sieht jede Änderung auf der Folie und schreibt sie beim Export fest.
FIRST VIEWPORT: Oben Leiste: Datei-Menü links; Mitte Ausfüllen, Unterschreiben, Kommentieren | Text ändern | Mehr; rechts Suche, Zoom (−, %, +, Breite), Rückgängig/Wiederholen, Exportieren. Links Seitenleiste im festen Maßstab, Mitte Dokument, rechts einklappbares Panel „Auf der Folie“, unten Lokal-Status.
FORM: Mischung aus gewürfelter Richtung „Kuvert“ (Aufbau, Schwärzungsmuster), Impeccables Favorit „Klarsichtfolie“ (Konzept, Palette) und Herausforderer „Bordkarte“ (Icons); seed:9a73a190ea6c4cbe
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
