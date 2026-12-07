---
name: PDF-Editor
description: PDFs im Browser bearbeiten – auf einer Folie über dem unveränderten Original.
colors:
  ground: "#e3e9ea"
  canvas: "#ecf1f1"
  surface: "#f5f8f8"
  paper: "#ffffff"
  line: "#d3dddf"
  line-soft: "#e6eded"
  line-strong: "#b9c8ca"
  ink: "#13252b"
  ink-soft: "#3d5157"
  muted: "#55686d"
  shell: "#12343b"
  shell-raised: "#1d4952"
  shell-deep: "#0d282e"
  on-shell: "#eaf5f5"
  on-shell-soft: "#a9c6c8"
  foil: "#0f8b8d"
  foil-ink: "#0a6567"
  foil-button: "#0b6f71"
  foil-button-hover: "#095e60"
  on-foil: "#ffffff"
  foil-wash: "#e1f2f2"
  selection: "#bfe5e5"
  focus-on-shell: "#7fd3d4"
  redact-applied: "#111111"
  final-red: "#b42318"
  warn: "#8a5a00"
  warn-wash: "#fdf0c8"
  pin: "#0b6f71"
typography:
  display:
    fontFamily: "'Figtree Variable', system-ui, 'Segoe UI', sans-serif"
    fontSize: "44px"
    fontWeight: 650
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "'Figtree Variable', system-ui, 'Segoe UI', sans-serif"
    fontSize: "28px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  title:
    fontFamily: "'Figtree Variable', system-ui, 'Segoe UI', sans-serif"
    fontSize: "20px"
    fontWeight: 650
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  body:
    fontFamily: "'Figtree Variable', system-ui, 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "tnum"
  label:
    fontFamily: "'Figtree Variable', system-ui, 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 500
  small:
    fontFamily: "'Figtree Variable', system-ui, 'Segoe UI', sans-serif"
    fontSize: "13px"
  caption:
    fontFamily: "'Figtree Variable', system-ui, 'Segoe UI', sans-serif"
    fontSize: "12px"
  mono:
    fontFamily: "ui-monospace, Consolas, monospace"
    fontSize: "13px"
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "14px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
components:
  shell-bar:
    backgroundColor: "{colors.shell}"
    textColor: "{colors.on-shell}"
    height: "56px"
    padding: "0 12px"
  bar-button:
    textColor: "{colors.on-shell}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    height: "44px"
    padding: "0 11px"
  bar-button-hover:
    backgroundColor: "{colors.shell-raised}"
  bar-task-active:
    backgroundColor: "{colors.foil-wash}"
    textColor: "{colors.shell}"
    rounded: "{rounded.md}"
  task-segment:
    backgroundColor: "{colors.shell-deep}"
    rounded: "{rounded.lg}"
    padding: "3px"
  button-primary:
    backgroundColor: "{colors.foil-button}"
    textColor: "{colors.on-foil}"
    rounded: "{rounded.md}"
    height: "44px"
    padding: "0 15px"
  button-primary-hover:
    backgroundColor: "{colors.foil-button-hover}"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    height: "44px"
  button-final-redaction:
    backgroundColor: "{colors.final-red}"
    textColor: "{colors.paper}"
    rounded: "{rounded.sm}"
  dialog:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink-soft}"
    rounded: "{rounded.xl}"
    padding: "24px 26px 20px"
  foil-panel:
    backgroundColor: "{colors.paper}"
    width: "296px"
  phone-tab-bar:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink-soft}"
    typography: "{typography.caption}"
    height: "68px"
---

# Design System: PDF-Editor

<!-- Aus dem gebauten Stand erzeugt (T21.9, 2026-12-04; nachgezogen in T22.1–T22.7 und T23.1–T23.8) nach .claude/skills/impeccable/reference/document.md, Scan-Modus.
     Quelle der Wahrheit für Werte: src/ui/tokens.css (Tokens), src/index.css (Grundstile), src/ui/app.css (Komponenten),
     src/ui/Icon.tsx (Icons), src/ui/tools.ts (Werkzeuge, Kürzel). Weicht diese Datei vom Code ab, gilt der Code – dann
     diese Datei nachziehen. Die qualitativen Namen (North Star, Farbnamen, Regeln) stammen aus dem Direction-Contract
     .impeccable/surfaces/src-ui-app-tsx.md; die Rückfragen aus Schritt 3 von document.md konnten im Agentenlauf nicht
     gestellt werden. -->

## Overview

**Creative North Star: "Folie über dem Original"**

Der Editor ist ein ruhiges Werkzeug (Modus Operate, Genre Quiet mit Vertrauen). Die Oberfläche erzählt eine einzige Idee: Alles, was man tut, liegt auf einer durchsichtigen türkisen Folie über dem unveränderten Original, und erst der Export schreibt es fest in ein echtes PDF. Daraus folgt die Farbe: Graphit-Petrol trägt den Rahmen (Leiste), Folien-Türkis markiert alles, was auf der Folie liegt oder gerade aktiv ist, das Papier bleibt weiß – auch im dunklen Schema.

Die Dichte ist mittel: eine Leiste mit drei benannten Aufgaben statt einer Werkzeugwand, Seitenleiste links, Dokument in der Mitte, Panel „Auf der Folie“ rechts, Lokal-Status unten. Ehrliche Grenzen sind Teil der Gestaltung: Gesperrte Knöpfe bleiben sichtbar und sagen beim Drücken warum; was nicht passt, bekommt Auswege statt einer Fehlermeldung.

Bewusst verworfen (Critique 2026-12-03 und Contract): die graue Werkzeugwand mit 27 gleichrangigen Knöpfen, das Vite-Template-Lila, Emoji als Icons.

**Key Characteristics:**
- Volle Graphit-Petrol-Leiste (56 px), darin ein dunkles Segment für die drei Aufgaben Ausfüllen · Unterschreiben · Kommentieren.
- Folien-Türkis für aktive Werkzeuge, Folienkanten, Auswahl, Fokus und die eine Hauptaktion „Exportieren“.
- Figtree als einzige UI-Schrift, tabellarische Ziffern.
- Strich-Icons (24er-Raster, Strich 1,75, runde Enden), keine Emoji.
- Vorgemerkte Schwärzung als Petrol-Kreuzmuster, angewendet volles Schwarz, Rot nur für den endgültigen Schritt.

## Colors

Kühle, leicht grünstichige Neutraltöne mit einem einzigen Akzent (Folien-Türkis) auf einem Graphit-Petrol-Rahmen.

### Primary
- **Folien-Türkis** (`--acc`, #0f8b8d): Folienkanten, aktive Zustände, Fokusring (`--focus`), Caret, Drop-Rahmen der Startseite.
- **Folien-Tinte** (`--acc-ink`, #0a6567): Türkis als Text und Icon auf hellem Grund (Links, „Mehr dazu“, aktive Tabs, aktuelle Menüzeile).
- **Folien-Knopf** (`--acc-btn`, #0b6f71; Hover `--acc-btn-hover` #095e60): Fläche der Hauptaktion – „Exportieren“, „PDF öffnen“, „‹Datei› herunterladen“, „Folie wieder auflegen“. Text darauf `--on-acc` (#fff).
- **Folien-Hauch** (`--wash`, #e1f2f2) mit Kante `--edge` (rgba(15,139,141,.5)): gedrückte Leistenknöpfe, gewählte Export-Option, Folien-Icons im Panel, Ablagefläche.
- **Auswahl** (`--select` #bfe5e5, `--select-strong` #7fd3d4): Textauswahl (`::selection`), starke Markierung.

### Secondary
- **Graphit-Petrol** (`--shell` #12343b; erhöht `--shell2` #1d4952 für Hover; tief `--shell3` #0d282e für das Aufgaben-Segment): die obere Leiste und der Scrim-Ton (`--scrim` rgba(18,52,59,.42)). Text darauf `--on` (#eaf5f5), leiser `--on2` (#a9c6c8); Fokus auf der Leiste `--focus-on-shell` (#7fd3d4). Dunkel `--shell` #17414a, `--shell2` #1f4d56, `--shell3` #0d2a30: Die Leiste ist dort heller als die Arbeitsfläche (mindestens 1,5:1 zu `--canvas`, im Kontrast-Test), damit die volle Leistenfläche auch im dunklen Schema die Identität trägt (T25.6; vorher #0b2227 auf #0e1c20, 1,06:1). Weil sie damit heller ist als `--wash`, nehmen gedrückte Leistenknöpfe dort `--select`.

### Tertiary
- **Endgültig-Rot** (`--red`, #b42318; Hauch `--red-wash`): nur „Jetzt endgültig schwärzen“, „Entwurf löschen“ im Bestätigungsdialog, Lösch-Hover und echte Fehler (Speichern fehlgeschlagen, Export-Fehler).
- **Grenze-Bernstein** (`--warn` #8a5a00, `--warn-wash` #fdf0c8): ehrliche Grenzen, die kein Fehler sind – „Passt nicht“ in Text ändern, offener Entwurf, Hinweis auf vertrauliche Inhalte im Schwärzen-Dialog, Textfragment-Kennzeichnung.

### Neutral
- **Grund** (`--ground` #e3e9ea): Fläche hinter der Startseiten-Erklärung.
- **Arbeitsfläche** (`--canvas` #ecf1f1): Hintergrund der App und hinter den Seiten.
- **Fläche** (`--surf` #f5f8f8): Code, leise Kästen (Export-Zusammenfassung), Hover in Listen.
- **Papier** (`--paper` #fff): Panels, Menüs, Dialoge, Tab-Leiste. Die PDF-Seite selbst ist immer #fff.
- **Linien** (`--line` #d3dddf, leise `--line2` #e6eded, kräftig `--line-strong` #b9c8ca für Feldränder und Hover).
- **Tinte** (`--ink` #13252b Text und Überschriften, `--ink2` #3d5157 Fließtext und Icons, `--mut` #55686d Nebeninfo). Leiser Text steht auch auf `--wash` (gewählter Folien-Eintrag, eingeschaltete Karte im Kürzel-Dialog `#shortcuts-toggle-note`); dort hält `--mut` mit Luft mindestens 5:1 (Kontrast-Test, dunkel `--mut` #9fb4b8 statt #8fa6aa, vorher 4,64:1, T25.6).

### Auf der Seite
Markierungen über dem weißen PDF-Papier haben eigene `--on-page-*`-Tokens, die im dunklen Schema gleich bleiben. Vollständig (T25.6): `--on-page-acc` #0f8b8d (Kanten, Griffe, Rahmen auf Papier) und `--on-page-acc-strong` #0b6f71 (kräftige Linie, gewählter Rahmen), `--on-page-edge` rgba(15,139,141,.5) (Auswahlkante), `--on-page-foil-edge` (feine Folienkante je Bearbeitung), `--on-page-foil-tone` (Folienton), `--on-page-tint` rgba(15,139,141,.07) (leichter Ton unter einem Absatz bei Hover/Fokus in „Text ändern“; auch die gewählte Export-Option), `--on-page-wash` #e1f2f2 (Grund der Notiz-Vorschau und des Folienblatts im Siegel), `--on-page-ink` / `--on-page-mut` (Text auf Papier), `--on-page-select` (Textauswahl), `--on-page-found` / `--on-page-found-current` (Suchtreffer), `--on-page-warn` (gestrichelte Bernstein-Kante gesperrter Absätze), `--on-page-warn-wash` (Überlauf-Schraffur), `--on-page-warn-chip` / `--on-page-warn-ink` (Etikett „Schneidet Text an“), `--on-page-note` (Hinweis beim Ziehen), `--on-page-red-wash` / `--on-page-red-strong` (Rot auf Papier: Hauch bzw. fehlende Glyphe in „Text ändern“), `--on-page-redact-line` und daraus `--on-page-redact-pending` (Kreuzmuster vorgemerkter Schwärzung), `--pin` (Kommentar-Pins). Einzeln beschrieben (z. B. `--on-page-ink` #13252b für die Notiz-Vorschau am Kommentar-Pin, `--on-page-mut` #55686d für leisen Text auf weißem Papier – „Hier unterschreiben“ auf der Unterschriftsfläche und das Gestrichene im Startseiten-Beispiel, 5,9:1 in beiden Schemata (T23.7, im Kontrast-Test), `--on-page-foil-edge` rgba(15,139,141,.3), `--on-page-foil-tone` rgba(15,139,141,.045) für den leichten Folienton über bearbeiteten Seiten, `--on-page-found` / `--on-page-found-current` für Suchtreffer, `--pin` #0b6f71 für Kommentar-Pins, `--on-page-redact-pending` für das Kreuzmuster, `--on-page-warn-wash` für den schraffierten Überlauf in „Text ändern“, `--on-page-warn-chip` #fdf0c8 / `--on-page-warn-ink` #8a5a00 für das Etikett „Schneidet Text an“ an einer vorgemerkten Schwärzung (T24.1), `--on-page-note` #fff als Grund des Hinweises beim Ziehen „An ganze Wörter angepasst · Alt zieht frei“).

**Inhaltsfarben** sind keine UI-Tokens, sondern Startwerte für das, was man ins Dokument schreibt: Form-Kontur `#2455c7` (Editor und Seitenverwaltung), Marker `#ffe34d` (Fallback `#ffff00` für alte Zeichnungen), Unterschriftstinte `#1f3c8a` oder Schwarz, die festen Stempelfarben in `stamps.ts`. Sie bleiben im dunklen Schema gleich (sie landen so im PDF); Detektor-Funde `design-system-color` dazu sind erwartet.

### Folie über der Seite
Seiten mit Einträgen auf der Folie tragen ein Folienblatt (`.page[data-foil]::before`, 6 px größer als die Seite): Kante `--foil-sheet-edge` (= `--acc`, auf `--canvas` und `--ground` mindestens 3:1 in beiden Schemata, im Kontrast-Test), darüber der Folienton, oben rechts eine umgeschlagene Ecke (Maske plus Lasche `.foil-grip`). Einzelne Bearbeitungen behalten die feine Kante. Alles nur im Editor, nie im Export.

### Schwärzen außerhalb der Seite
`--redact-pending-line` (hell rgba(11,111,113,.55), dunkel rgba(121,212,213,.6)) und daraus `--redact-pending` sind das Kreuzmuster vorgemerkter Schwärzung auf UI-Flächen (Icon des Eintrags im Panel, Muster-Probe in der Schwärzen-Leiste), im dunklen Schema heller, damit es auf `--paper` lesbar bleibt; auf der Seite gilt `--on-page-redact-pending`. `--redact-applied` #111 ist die angewendete Schwärzung.

### Gezeichnete Blätter
Die Blätter der Startseiten-Schritte (`.steps-drawing`) und das Siegel im Fertig-Dialog (`.export-seal`) nutzen gemeinsame Tokens in `tokens.css` (T25.6, vorher doppelt als rohe Werte in `app.css`): `--paper-sheet` #fff, `--paper-edge` #9fb0b3, `--paper-text` #cfd8da (Textzeilen), `--paper-ink` #3d5157 (geschriebene Zeilen, fertiges Blatt), `--paper-signature` #1f3c8a (Unterschrift), `--paper-redaction` #000 (Schwärzungsbalken im Siegel – Schwarz wie im exportierten PDF). Papier bleibt Papier: im dunklen Schema gleich.

### Aliase
Ältere Namen bleiben als Aliase, damit bestehende Regeln der Palette folgen, und sind keine eigenen Farben: `--text` = `--ink2`, `--text-h` = `--ink`, `--bg` = `--paper`, `--border` = `--line`, `--code-bg` = `--surf`, `--accent` = `--acc`, `--accent-bg` = `--wash`, `--accent-border` = `--edge`, `--shadow` = `--shadow-pop`, `--sans` / `--heading` = `--font-ui`, `--mono` = `--font-mono`. Neue Regeln nehmen die Hauptnamen.

### Dunkles Schema
Folgt `prefers-color-scheme: dark` und überschreibt nur Tokens: `--ground` #0b171a, `--canvas` #0e1c20, `--surf` #15262b, `--paper` #1a2c31, `--line` #2c434a, `--line2` #22373d, `--line-strong` #456169, `--ink` #e4eff0, `--ink2` #b8cacd, `--mut` #9fb4b8, `--shell` #17414a (`--shell2` #1f4d56, `--shell3` #0d2a30), `--acc` #2bb3b5, `--acc-ink` #79d4d5, `--acc-btn` #0b6f71 (Hover `--acc-btn-hover` #0d7c7e), `--wash` #133d40, `--select` #1c5859, `--select-strong` #2b8486, `--red` #fb7c73, `--warn` #f0b44c, `--warn-wash` #3a2c0c, dazu dunklere Schatten und `--scrim`. Maßgeblich ist `src/ui/tokens.css`. Alle Text-/Flächenpaare sind in `tests/ui/contrast.test.ts` für beide Schemata geprüft (4,5:1 Text, 3:1 UI).

### Named Rules
**The One Foil Rule.** Türkis heißt „liegt auf der Folie oder ist gerade aktiv“. Pro Bildschirm gibt es genau eine gefüllte Türkis-Fläche als Hauptaktion; alles andere Türkis ist Kante, Hauch oder Text.

**The Red Is Final Rule.** Rot steht für Endgültiges und echte Fehler, nie für eine Grenze, die einen Ausweg hat. „Passt nicht“ ist Bernstein, nicht Rot.

**The White Paper Rule.** Die PDF-Seite bleibt in jedem Schema weiß; Markierungen darauf nutzen die `--on-page-*`-Tokens.

## Typography

**Body Font:** Figtree Variable (selbst gehostet über `@fontsource-variable/figtree`, Fallback system-ui, Segoe UI, sans-serif)
**Label/Mono Font:** ui-monospace, Consolas (nur Code und Quelltext-Ansichten)

**Character:** Eine freundliche, klare Grotesk mit runden Formen; Gewicht 650 für Überschriften gibt Halt, ohne laut zu werden. Ziffern sind überall tabellarisch (`font-variant-numeric: tabular-nums`), außer im Seiteninhalt, damit Editor und Export gleich laufen.

Schrift-Tokens: `--font-ui` ('Figtree Variable', system-ui, 'Segoe UI', sans-serif) für alles in der Oberfläche, `--font-mono` (ui-monospace, Consolas, monospace) für Code und Werte; Größen `--text-headline` … `--text-xs`, Zeilenhöhe `--leading` 1.5.

### Hierarchy
- **Display** (650, 44px, 1.1, −0,03em; 40px ≤ 900 px, 32px auf dem Handy): „Deine PDF verlässt dieses Gerät nicht.“ – nur auf der Startseite.
- **Headline** (650, 28px / `--text-headline`, 1.2): `h1`.
- **Title** (650, 20px / `--text-title`, 1.25): `h2`, Dialogtitel, Panel-Überschriften.
- **Body** (400, 15px / `--text-base`, 1.5): Grundschrift.
- **Label** (500–600, 14px / `--text-label`): Leistenknöpfe, Hauptaktion (600).
- **Small** (13px / `--text-sm`): Statuszeile, Panel-Leertexte, Beschreibungen.
- **Caption** (12px / `--text-xs`): Kürzel (`kbd`), Optionsbeschreibungen, Seitenmarken. Untergrenze für UI-Text.

Seit T23.7 liegen alle UI-Größen in `app.css` auf dieser Rampe (vorher 12,5/13,5/14,5/15,5/16/17/18/22 px): 13,5 → 14 für Beschriftungen und Knöpfe, sonst 13; 12,5 → 12 für Beschreibungen unter einer Option, sonst 13; 14,5 → 15; Zwischenüberschriften 17/18/22 → 20 (Title). Der Einleitungssatz der Startseite steht in 20/1,4 (Handy 15). Bewusst außerhalb: Display-Stufen 40/32 px (oben), 16 px am unsichtbaren iOS-Eingabefeld in „Text ändern“ und im Export-Namensfeld auf Touch (verhindert das Zoomen), 48 px getippte Unterschrift. Seit T24.7 stehen alle Größen der Rampe als Token (`--text-headline`, `--text-title`, `--text-base`, `--text-label`, `--text-sm`, `--text-xs`), keine rohen px mehr in `app.css`/`index.css`.

### Schriften im Seiteninhalt
Getrennt von der UI-Schrift: Textfelder auf der Seite wählen aus eingebetteten Inhaltsschriften (`src/ui/fonts.css`, nur von `TextboxView` und `fontStacks.ts` geladen, damit Editor und Export gleich setzen): Noto Sans, Noto Serif, Carlito, Lato, EB Garamond, Roboto Mono; dazu Caveat für die getippte Unterschrift und Arial für nachgebaute PDF-Formularfelder (`.native-widget`). Sie gehören zum Dokument, nicht zur Oberfläche – Detektor-Funde `design-system-font`/`overused-font` dazu sind erwartet.
- **Größe eines neuen Textfelds (T25.5):** Ein Klick mit „Ausfüllen“ übernimmt die Größe des Texts, auf oder neben dem er landet (`surroundingFontSize` in `src/core/textboxes.ts`): zuerst eine Zeile auf Klickhöhe, auch weit daneben (das Etikett vor einer Lücke, bis 20 Zeilenhöhen), sonst die nächste Zeile bis 1,5 Zeilenhöhen darüber oder darunter; auf halbe Punkte gerundet, Kleingedrucktes mindestens 6 pt, über 36 pt (Überschriften) nicht. Die Größe steht in der Textleiste und bleibt änderbar; hat man in diesem Dokument eine Größe von Hand gewählt (`TextSizeSource` `chosen`), gilt sie für neue Felder. Ohne Text in der Nähe gilt die zuletzt verwendete Größe (Start 14 pt). Die Schriftart bleibt die gewählte: PDF-Schriften lassen sich nicht zuverlässig einer eingebetteten Inhaltsschrift zuordnen. Enter-Setzen (Mitte der Seite) übernimmt keine Größe.

### Named Rules
**The 12-Pixel Floor.** UI-Text ist mindestens 12 px, ohne Ausnahme. Die Handy-Tab-Leiste hält ihn mit kurzen Namen (T23.4, `--text-xs`) bis 320 px.

## Layout

- **Desktop (ab 1280 px):** eine Leiste in einer Zeile – links Dateimenü mit Dateiname, Mitte Aufgaben-Segment | Text ändern | Mehr | zuletzt benutztes Mehr-Werkzeug (Werkzeuge mit eigener Leiste – Schwärzen – belegen ihn nicht; in „Text ändern“ bleibt sein Platz leer stehen, T24.5), rechts Suche, Zoom (−, %, +, Breite), Rückgängig/Wiederholen, Exportieren. „Mehr“ steht immer als Wort da (1280–1439 px nur das Wort, ab 1440 und in der zweiten Zeile mit „···“; nur unter 761 px, wo alle Aufgaben nur Icons sind, auch „Mehr“), Tooltip „Weitere Werkzeuge: Formen, Stift, Schwärzen, Tabelle und mehr“ (T25.6).
- **Zuletzt-Platz und Dateiname (T25.6):** Zwischen 1280 und 1799 px teilen sich Dateiname, Aufgaben und rechte Gruppe jeden Pixel. Die Aufgaben stehen deshalb direkt hinter dem Dateinamen statt mittig; der Zuletzt-Platz (44 px, Icon mit dem Wort „Zuletzt“ darunter, T26.12) belegt nichts, solange auf diesem Gerät noch kein Mehr-Werkzeug benutzt wurde, und wächst beim ersten Füllen in den freien Raum rechts – links davon bewegt sich nichts. Der Dateiknopf bekommt den Platz, der bei gefülltem Zuletzt-Platz bleibt (`max-width: min(320px, 100vw − --bar-rest)`, `--bar-rest` je Bereich gemessen mit `qa-artifacts/t25/probe-rest.mjs`: 1081 / 1162 / 1267 px), daher kürzt ihn auch das erste Füllen nicht. Ein leerer Platz, der dem Dateinamen gehört hätte, müsste ihm beim ersten Füllen wieder genommen werden – das wäre der Sprung, den es nicht geben soll. Ab 1800 px steht das Werkzeug mit Namen und „Zuletzt“ davor (168 px, auch leer reserviert – dort hat der Dateiname ohnehin seine Höchstbreite) und die Aufgaben stehen mittig. In der zweiten Zeile (≤ 1279 px) ist der Platz reserviert (die Zeile hat Raum), der Dateiknopf teilt die erste Zeile nur mit der rechten Gruppe (`--bar-rest` 472 px, 768 px → 296 px). 1440–1599 px: „Breite“ als Icon und „Exportieren“ ohne Icon, damit der Name sein letztes Wort öfter behält; 1280–1439 px dichter (Abstände, Dateiknopf 8 px Innenabstand). Längere Dateinamen werden gemessen gekürzt (T23.6/T24.7/T26.11, `shortenName` in `src/ui/fileNameParts.ts`, Stufen als Typ `NameFit`): erst ganz; dann ein lesbarer Anfang (mindestens 10 Zeichen), „…“ und das letzte Wort ganz mit Endung („Mietvertrag Woh… endgültig.pdf“); reicht das nicht, weicht der Anfang ganz und so viele letzte Wörter wie passen bleiben („…2026 endgültig.pdf“, „…Wohnung Garten.pdf“); ist auch das zu eng, fällt „.pdf“ weg und steht nur im Tooltip („…endgültig“); erst zuletzt nur der Anfang. Nie „….pdf“ und nie ein Bruchstück des letzten Worts. Gekürzt wird im Font der Leiste (`shortenStart`, Mess-`span`), so steht „…“ direkt vor dem nächsten Teil. Ein Leerzeichen vor dem letzten Wort bleibt hinter „…“. 66-Zeichen-Name („Mietvertrag Wohnung Gartenstraße 12 – Nachtrag 2026 endgültig.pdf“): 1440 „Mietvertrag Woh… endgültig.pdf“, 1280 „…2026 endgültig.pdf“, 768 „Mietvertrag Wohnu… endgültig.pdf“, 390 „Mietvertrag Wohnung Gar… endgültig.pdf“. Der volle Name bleibt Tooltip und Accessible Name. Darunter Seitenleiste links (feste Skala), Dokument, Panel „Auf der Folie“ rechts (296 px, einklappbar auf 56 px, ab 1400 px standardmäßig offen, Zustand pro Gerät in localStorage), Fußzeile mit Lokal-Status.
- **Ab 1600 px** stehen die Kürzel als `kbd` neben den Aufgaben; darunter ist dafür kein Platz, der Tooltip zeigt sie aber als `kbd`, solange Einzeltasten an sind (ebenso am Zuletzt-Werkzeug und an Symbol/Stempel; ab Werk aus, T26.5; auf Touch-Geräten ohne Taste, T26.12), `aria-keyshortcuts` bleibt, und „Mehr“ zeigt jede Taste im Menü (T25.6).
- **≤ 1279 px:** Werkzeuge in eigener zweiter Zeile (seit T22.2); Menüs öffnen rechtsbündig. **≤ 760 px:** nur Icons in der Leiste.
- **≤ 900 px Startseite:** eine Spalte (max. 688 px), Ablagefläche vor der Erklärung.
- **Handy (≤ 640 px):** Kopfzeile 56 px (Menü + Dateiname, Lupe), darunter helle Zeile 48 px (Folie-Zähler, Zoom, Verlauf), feste Tab-Leiste unten 68 px (`--tabbar-h`, plus safe-area) mit fünf Einträgen Ausfüllen · Signieren · Notiz · Text ändern · Mehr (12 px; unter 375 px bekommt „Text ändern“ etwas mehr Breite). Die Kurzwörter stehen als `short` in `src/ui/tools.ts`; der Accessible Name behält den vollen Namen und enthält das sichtbare Wort („Unterschreiben (Signieren)“, „Kommentieren (Notiz)“, `phoneTabName`, WCAG 2.5.3), auf dem Computer bleibt alles wie gehabt. Die Tab-Leiste steht im DOM nach Seite und Fußzeile (App rendert `ToolTabs` in `.tab-dock`, `display: contents`, nur auf dem Handy; nie doppelt), damit die Fokus-Reihenfolge der sichtbaren folgt: Datei → Suchen → Unterzeile → Seiten → Details → Exportieren → Tabs. Seitenleiste ausgeblendet, Seite beim Öffnen auf Breite eingepasst (390 px → 62 %). Menüs werden Sheets: Dateimenü (mit Entwurfsliste, T23.6), „Mehr“, Picker und Folie als Bottom-Sheet über der Tab-Leiste, mit Scrim; Esc gibt den Fokus an den Auslöser zurück. Das Folien-Sheet kommt nicht aus einem Tab: Unter seinem Scrim ruhen die Tabs (abgedunkelt, `inert`), ein Tipp dorthin schließt nur das Sheet. „Folie abheben“ schließt das Sheet, das Original liegt frei und das Banner „Folie wieder auflegen“ bekommt den Fokus; Auflegen gibt ihn an den Folie-Zähler zurück. Ein anderer Tab oder ein Werkzeug (auch per Taste) schließt das Sheet; ein Fokus darin geht an den gewählten Tab (T25.4). Mit `viewport-fit=cover` sind die Safe-Area-Abstände echte Werte: die Tab-Leiste hält Abstand zum Home-Indikator, quer bleibt die Kamera-Aussparung frei. „Exportieren“ steht in Daumenreichweite rechts in der Speicherzeile direkt über den Tabs (ausgeblendet, solange ein Sheet offen ist; die angedockte Suche steht darüber und lässt ihn frei, T26.8); auf dem Handy wird der Knopf in der Fußzeile gerendert statt in der Leiste, damit die Fokus-Reihenfolge der sichtbaren folgt (nach dem Speicherstatus, T22.7). **Suche angedockt (T26.8):** Die Suche dockt auf allen Breiten unten an den Arbeitsbereich an, wie die Suchleiste eines Browsers, und die Seiten enden über ihr (`--search-h`, von `SearchWindow` gemessen): sie deckt keine Zeile, keine Notiz in der Spalte und nie den aktuellen Treffer ab, der Treffer wird im freien Teil gezeigt. Breit (ab 1024 px): eine Zeile Feld (bis 280 px) · Trefferzahl · Pfeile · „Nur ganze Wörter“ · leiser Hinweis „Sucht in Seitentext und Textfeldern“ · Schließen; gibt es Treffer, darunter „Diesen Treffer schwärzen“, „Alle Treffer schwärzen (N)“ und der Satz zu Treffern in längeren Wörtern. Schmal (768, Handy): eine Zeile mit „Weitere Suchoptionen“ (···, `aria-expanded`), Feld, Trefferzahl, Pfeilen und Schließen, je 44 px; „Nur ganze Wörter“ und „Treffer schwärzen“ klappen darunter auf. Vorher lag am Desktop ein 300-px-Fenster oben rechts über der Spalte und dem Seitenrand (T25.1), am Handy ein dreizeiliges Sheet.
- **Abstände:** 4er-Skala `--space-1` … `--space-6` (4, 8, 12, 16, 24, 32). Trefferflächen mindestens 44 px (Leistenknöpfe, Tabs, Dialogknöpfe, unsichtbare 44×44-Fläche um Kommentar-Pins auf Touch). Wo der Zeiger fein ist, darf es dichter sein, aber nie unter 24 px (WCAG 2.5.8). Auf Touch (`pointer: coarse` oder ≤ 640 px) sind auch Zoom −/+ und „Breite“, „Details“, „Was passiert genau?“, „Löschen“ auf der Unterschriftsfläche und die Notiz-Knöpfe 44 px (T23.5); damit die Zoom-Zeile bis 320 px passt, ist „Breite“ unter 400 px nur ein Icon (Name „An Breite anpassen“ bleibt). **Auf der Seite (T25.4, `src/core/touchTargets.ts`):** „Textfeld verschieben“ und „Textfeld drehen“ bleiben sichtbar 22 px, haben auf Touch aber eine unsichtbare 44-px-Fläche, die vom Textfeld weg wächst (wie die Pins); die Griffe stehen neben dem Feld, wo dort kein Text und keine Tinte liegt, sonst unter, sonst über seiner Ecke (`handlePlaces`) – ein Formular-Label links vom Feld („Name:“) bleibt lesbar. Seit T26.10 gilt das auch für gedrehte Felder (die Plätze werden gedreht auf der Seite geprüft, `spotOnPage`), Tinte heißt alles, was die Seite zeichnet (Formularlinien, Zeichnungen; `pageInk` liest dafür die Leinwand der Seite), und neben einem niedrigen Feld enden die Griffe auf seiner Grundlinie, damit sie nicht auf der Linie darunter liegen. Absatz-Treffer in „Text ändern“ wachsen auf Touch unsichtbar auf 44 px hoch und – bei sehr kurzen Zeilen wie „Name:“ – 44 px breit (`touchReach`), und zwar in freies Papier: Ein Absatz nimmt, was ihm fehlt, zuerst auf der Seite ohne Nachbarn; in einer Lücke zwischen zwei Absätzen geht der niedrigere vor (eine Überschrift vor dem Absatz), der höhere behält, was übrig bleibt, und wer schon 44 px hat, braucht nichts. Ein Treffer liegt nie auf der Zeile oder dem Treffer eines anderen Absatzes (sonst wäre der Nachbar nicht mehr zu treffen); eine Lücke schmaler als 44 px wird bis zur Hälfte gefüllt, damit zwischen zwei Zeilen kein Loch bleibt. In wirklich dichtem Text ohne Lücke bleibt eine Überschrift deshalb unter 44 px. Ein allein stehender Absatz ist bei 62 % 44 px hoch. „Folie wieder auflegen“ im Banner bleibt eine 36-px-Pille mit 44-px-Fläche. Die Lösch-Knöpfe im Folien-Panel (`.foil-remove`) sind auf Touch 44 px (T26.7). **Textleiste am Handy (T26.10):** Unter 641 px ist die Leiste eines Textfelds keine schwebende, umbrechende Leiste mehr, sondern eine Zeile als Sheet über der Tab-Leiste (`FloatingBar dock`, `.minibar[data-docked]`), genau so hoch wie die Speicherzeile (49 px) und an ihrer Stelle – sie deckt keine Zeile der Seite und nicht das Feld ab; „Exportieren“ wartet so lange darunter. Ist die Bildschirmtastatur offen, steht sie auf der Tastatur (`visualViewport`, `--keyboard-inset`). Reihenfolge: Schriftart als Kurzwahl (das Auswahlfeld schrumpft und öffnet die Systemauswahl), Fett, Kursiv, Unterstrichen, Größe (der Picker öffnet nach oben), gegebenenfalls Drehung, Mülleimer rechts außen. Alle Knöpfe der Leiste lassen den Fokus im Feld (`keepsFocus`: `pointerdown` ohne Standardaktion), die Tastatur bleibt offen; nach einer Größe aus der Liste kehrt der Cursor ins Feld zurück, wenn schon Text darin steht (bei einem leeren Feld bliebe sonst beim nächsten Klick außerhalb nichts übrig). Alle Bedienelemente von Leiste, Zoomzeile, Tabs, Fußzeile, Textleiste und Größen-Picker misst `touch-targets-smoke` auf 390 mit Touch, nicht nach Namen – so fällt ein Spezifitätskonflikt wie `.minibar .style-toggle` (B/I/U waren 26 px) sofort auf.
- **Layout-Tokens:** `--tabbar-h` 68 px (Handy-Tab-Leiste, an `.app`, plus `env(safe-area-inset-bottom)`; der App-Inhalt hält darüber Abstand), `--foil-panel-w` 296 px (≤ 1180 px 272 px, an `.editor-body`; `fitForPanel` liest ihn zum Einpassen), `--bar-dock-h` (setzt `useMovableBar` am Workspace: höchste Höhe der angedockten Leiste seit dem Andocken, sonst 0; `.pages` rückt um diese Höhe nach unten, Fallback 60 px), `--bar-rest` (Platz der Leiste ohne Dateiknopf, s. o.).
- **Sprungmarken (T23.5):** Mit offenem PDF stehen vor der Leiste zwei Skip-Links, sichtbar erst bei Fokus (Papier-Chip oben links, 44 px): „Zum Folien-Panel springen“ (Panel-Überschrift; eingeklappt der Knopf „Auf der Folie“; auf dem Handy der Folie-Zähler) und „Zur Statuszeile springen“ (Speicherzeile, danach „Details“ und auf dem Handy „Exportieren“). Jede Seite ist ein Tab-Stopp, ohne sie lägen Panel und Statuszeile bei langen Dokumenten weit hinten.
- **Seitenleiste und Seiten per Tastatur (T24.7):** Die Seitenleiste hat einen Tab-Stopp (roving tabindex) auf der Seite, die gerade am meisten zu sehen ist; Pfeile/Pos1/Ende wandern, Enter springt. Eine mit Pfeilen erreichte Seite behält den Stopp nur, solange dieselbe Seite im Bild ist – ein Klick, ein Sprung oder Scrollen gibt ihn an die sichtbare Seite zurück. „Text ändern“, Tabelle, Text erkennen und Enter-Setzen starten auf der sichtbaren Seite. Jede Seite bleibt ein eigener Tab-Stopp („Text von Seite N, markierbar“): Er ist der Tastaturweg zum Markieren/Kopieren (Strg+A) einer Seite, der Anker, auf welcher Seite Enter etwas setzt, und hält die Ergänzungen einer Seite in der Reihenfolge direkt dahinter; lange Wege kürzen Sprungmarken und die Seitenleiste ab. Tab auf eine Seite rollt sie ins Bild, daher wandert der Stopp der Seitenleiste beim Durchtabben mit.
- **Schwebende Leisten** (Zeichnen, Formen) haben eine Ausgangsposition (`BarHome` in `src/core/barPosition.ts`: neben der Seite | angedockt | Ecke): neben der Seite, wenn Platz ist (kompakt als Spalte bei offenem Panel; dort nur Punkte als Griff, „Leiste ziehen“ bleibt Name und Tooltip); im schmalen Arbeitsbereich (≤ 640 px, also Handy und 768 mit offenem Panel) angedockt als Streifen oben über die ganze Breite, die Seite beginnt darunter (Höhe gemessen, `--bar-dock-h`) – beide Leisten, das untere Seitendrittel ist der Platz zum Unterschreiben (T23.6: auch die Formleiste, sie holt die bearbeitete Form ins Bild). Passt neben der Seite nicht einmal die Spalte (1280 mit offenem Panel), docken beide Leisten ebenso oben statt über dem Seitenanfang (T23.7: auch die Formleiste; auf dem Desktop stehen ihre Zeilen dann nebeneinander, ≈ 180–230 statt 330 px). Für den Platz zählt nur die Höhe des Streifens selbst, nicht die der Leiste vor dem Andocken. Verschoben bleiben sie, „Position zurücksetzen“/Pos1 führt zurück. **Formleiste wie die Zeichenleiste (T24.3):** Griff, eine Zeile mit „Rechteck:“ und Swatch-Pickern (Füllung als Quadrat, Kontur als Ring, Stärke als Strich; Popover mit Menü-Muster: Pfeile, Esc und Wahl führen zum Picker zurück), dahinter „Mehr“ (Winkel, 90°-Drehen, Leiste an ihren Platz); „Element löschen“ leise oben rechts wie „Zeichnung löschen“. Sie steht schon beim Wählen eines Form-Werkzeugs (stellt dann den Stil der nächsten Form ein). **Einheitlich und ohne Seitensprung (T25.2):** Die Formleiste hat dieselben Formen wie die Zeichenleiste – neben der Seite, als Spalte (112 px: Punkte als Griff, zwei Picker je Zeile ohne Pfeil, „Element löschen“ als Icon), wo nur sie passt (1440 mit offenem Panel, 1280), sonst angedockt. Angedockt sind beide eine Zeile mit dem Griff darin (44-px-Punkte links, Optionen, „löschen“ rechts), ≈ 58 px statt 106 (Handy-Stift vorher 158). Ist der Streifen zu schmal für alle Farbpunkte (Handy, 768 mit Panel, Container unter 530 px), werden Stiftfarbe und Strichstärke zu Pickern wie in der Formleiste („Stiftfarbe (Tinte)“, „Strichstärke (Mittel · 2 pt)“); unter 640 px steht „löschen“ nur als Icon, unter 400 px entfällt das Etikett „Stift:“/„Rechteck:“ (der Tab ist ja gedrückt). Beim Andocken, Lösen und beim Erscheinen der Schwärzen-Leiste nimmt der Scroll die Höhe mit (`useSteadyContent`, `followContent` in `src/core/steadyScroll.ts`): Der gelesene Text bleibt auf dem Bildschirm stehen; der Seitenanfang liegt dann unter der Leiste und erscheint beim Hochscrollen darunter.
- **Element-Leisten** (Textbox-Minileiste, Kommentar-Notiz) halten 8 px Abstand zum Rand des sichtbaren Bereichs; auf Touch sind alle Bedienelemente der Minileiste 44 px groß, die Leiste bricht eher um, als den Bildschirm zu verlassen.

## Elevation & Depth

Hybrid: Flächen sind flach und durch Töne und 1-px-Linien getrennt; Schatten gibt es nur für Dinge, die über etwas liegen (Seite über der Arbeitsfläche, Menüs, Dialoge, Banner). Schatten haben immer Versatz und weiche Unschärfe, getönt im Tinte-Petrol-Ton.

### Shadow Vocabulary
- **Leise** (`--shadow-1`: `0 1px 2px rgba(19,37,43,.08), 0 2px 6px -2px rgba(19,37,43,.12)`): Miniaturen, kleine Karten.
- **Schwebend** (`--shadow-pop`: `0 4px 10px -4px rgba(19,37,43,.18), 0 18px 40px -20px rgba(19,37,43,.35)`): Menüs, Popover, Lift-Banner.
- **Seite** (`--shadow-page`: `0 1px 2px rgba(19,37,43,.1), 0 10px 28px -14px rgba(19,37,43,.28)`): PDF-Seiten.
- **Dialog** (`--shadow-dialog`: `0 2px 6px rgba(19,37,43,.12), 0 30px 70px -24px rgba(18,52,59,.6)`): modale Dialoge, mit `--scrim`.
- **Sheet** (`--shadow-sheet`: `0 -12px 32px -16px rgba(19,37,43,.4)`): Sheets, die auf dem Handy von unten kommen (Auswege in „Text ändern“).
- **Knopf** (`--shadow-knob`: `0 1px 2px rgba(19,37,43,.25)`): der Knopf eines Schalters. Seit T23.7 stehen in `app.css` keine eigenen rgba-Schatten mehr.

### Named Rules
**The Lift Means Above Rule.** Ein Schatten heißt „liegt darüber und geht wieder weg“. Panels und Leisten im Raster bekommen keinen Schatten, sondern eine Linie.

## Shapes

Weich, aber nicht verspielt: `--radius-xs` 4 px (kbd, kleine Marken), `--radius-sm` 6 px (Felder, Standardknöpfe), `--radius` 8 px (Leistenknöpfe, Hauptaktion, Export-Optionen), `--radius-lg` 10 px (Aufgaben-Segment, Ablagefläche, Folie-Schalter-Karte), `--radius-xl` 14 px (Dialoge, Sheets oben). Innere Ecken unter einer 1-px-Kante nehmen `calc(var(--radius) - 1px)`. Außerhalb der Skala nur zwei bewusste Fälle: Pillen mit halber Höhe (Schalter 36×22, Lift-Banner 22 px, Folie-Zähler, Handy-Pille „Folie · N“ 44 px hoch mit 22 px, Seitenmarke in der Seitenleiste, Icon-Pille der Handy-Tabs 44×28) und 2-px-Papierecken (Seiten-Miniaturen, Markierungen auf der Seite, Fokus-Umrisse); Kleinstmarken mit halber Höhe (Bearbeitungsmarken neben dem Thumbnail, Strichproben im Unterschrift-Dialog) runden mit 1–2 px. Seit T23.7 stehen alle übrigen Radien in `app.css` als Token. Gestrichelte Linien bedeuten „noch nicht fest“: Ablagefläche, vorgemerkte Schwärzung (1,5 px gestrichelt), Textfragmente.

**Icons:** ein Satz in `src/ui/Icon.tsx` (`<Icon name size? />`, viewBox 24, Strich 1,75, runde Enden und Ecken, `aria-hidden`), Herkunft `docs/design/mischung.html` („Bordkarte“). Namen: type, sign, comment, chevron-down, chevron-up, chevron-left, chevron-right, search, undo, redo, download, upload, lock, check, file, close, more, redact, info, retext, eye, jump, layers, plus, minus, menu, device, panel, trash, warning, select, arrow-up, arrow-down, rect, ellipse, line, arrow, marker, pen, eraser, image, symbol, stamp, table, ocr, back, move, fit-width. Neue Icons im selben Strich ergänzen, nie Emoji oder Unicode-Zeichen als Icon. Ausnahme mit Absicht: die Schriftschnitt-Knöpfe zeigen die Buchstaben **B**, *I*, U (Name „Fett“, „Kursiv“, „Unterstrichen“) – die übliche typografische Konvention.

## Components

### Shell-Leiste
- **Charakter:** ruhiger dunkler Rahmen, der das Dokument hell wirken lässt.
- **Knöpfe:** transparent auf `--shell`, 44 px hoch, Radius 8 px, 14px/500; Hover `--shell2`; gedrückt/aufgeklappt `--wash` mit `--edge`-Innenkante und Shell-Text (dunkel: `--select` mit `--ink`, weil die Leiste dort heller ist als `--wash`).
- **Aufgaben-Segment:** `--shell3`, 3 px Innenabstand, Radius 10 px. „Text ändern“ steht abgesetzt mit feiner Kontur (`.outlined`).
- **Exportieren:** einzige gefüllte Fläche (`--acc-btn`, 600, Icon download). Gesperrt verliert er die Füllung (nur Kontur), damit der Knopf, der die Sperre löst (z. B. „Schwärzung anwenden …“), der einzige schwere bleibt (T23.6).
- **Gesperrt:** `aria-disabled` statt `disabled`, Deckkraft .42; Drücken oder Kürzel zeigt den Grund als dunkle Sprechblase (`--ink` auf `--paper`, 13 px, Pfeil, `--shadow-pop`). Sie bleibt, solange der Zeiger auf dem Knopf ruht oder er Tastaturfokus hat (T23.7), sonst (Tippen, Kürzel für ein Werkzeug anderswo) 4 s; Esc schließt zuerst nur die Sprechblase. **Tooltips (T26.12)** haben dasselbe Gesicht, kleiner und ohne ×: eine Blase für die ganze App (`TooltipLayer`, Zustand `TipState` in `src/ui/tooltip.ts`), die jeder Knopf mit `data-tip` (Satz) und `data-tip-key` (Taste, nur bei eingeschalteten Einzeltasten) bekommt, statt `title`. Sie erscheint bei Zeigerruhe nach 500 ms (weiter zum Nachbarknopf sofort), bei Tastaturfokus sofort, auf Touch nach 500 ms langem Druck (der Druck löst dann nichts aus; 1,5 s nach dem Loslassen geht sie). Ein Klick, Esc, Tippen oder Scrollen schließt sie, bis Zeiger und Fokus den Knopf verlassen haben; Esc geht trotzdem weiter an Dialog oder Werkzeug. Solange sie steht, ist sie per `aria-describedby` verknüpft (die eigene `aria-description` des Knopfs kommt als Kopie mit, ein Tipp, der nur den Namen wiederholt, nicht). Sie steht unter dem Knopf, am unteren Rand darüber, in Leisten außerhalb der Leiste, in Menüs und der Seitenleiste daneben; sie nimmt keine Zeigerereignisse (verschluckt keinen Klick), bleibt aber stehen, solange der Zeiger auf ihr ist. Bei offenem Menü oder Popover keine Tipps außerhalb davon, ebenso nicht neben einer Sperr-Sprechblase. Nicht auf der Seite selbst (Pins, Textstellen in „Text ändern“, Ziehfläche eines Textfelds): dort bleibt `title`, damit nichts den Text verdeckt. Leistenbeschriftungen sind nicht markierbar (`user-select: none` an Leiste, Zeichen-/Formleiste, Schwärzen-Leiste; Felder darin ausgenommen). Sie verdeckt nie die Knöpfe, die die Sperre lösen (`data-hint-keep-clear`, z. B. „Vormerkungen verwerfen“ / „Schwärzung anwenden …“): liegt sie darüber, rückt sie darunter und zeigt auf sie. Jedes Antippen oder Klicken schließt sie (×-Zeichen), ebenso Blur und Esc.

### Knöpfe
- **Primär:** `--acc-btn`, Text `--on-acc`, Hover `--acc-btn-hover`, mind. 44 px.
- **Sekundär:** `--paper` mit 1-px-`--line`, Radius 6 px, Hover-Kante `--line-strong`.
- **Endgültig:** `--red`-Fläche, nur „Jetzt endgültig schwärzen“ und „Entwurf löschen“.
- **Dialog-Aktionen:** rechtsbündig, Abbrechen links daneben; auf dem Handy untereinander, Hauptaktion oben, volle Breite.
- **Fokus:** 2-px-Ring `--focus` mit 2 px Abstand (auf der Leiste `--focus-on-shell`).

### Felder und Auswahl
- `--paper`, 1-px-`--line-strong`, Radius 6 px, `accent-color: --acc-btn` für Radio/Checkbox, Caret `--acc`. Ausnahme Unterschrift (Tinte, Linie): eigene Radios, 18 px, Ring 2 px `--mut` (≥ 3:1 auf `--paper` in beiden Schemata), gewählt Ring und 8-px-Punkt `--acc` – der native Ring verschwand im dunklen Dialog fast (T25.6); bei `forced-colors` wieder nativ.
- **Export-Optionen:** Karten mit 1-px-Linie, gewählt mit `--wash`-Fläche und Türkis-Kante.
- **Schalter:** 36×22-Pille, aus `--line-strong`, an `--acc-btn`.

### Menüs und Sheets
- Helle Popover (`--paper`, `--shadow-pop`) mit Menü-Muster (Pfeile, Pos1/Ende, Esc zurück, Buchstabe wählt). Jede Mehr-Zeile: Icon, Name, `kbd`-Kürzel (auf Touch-Geräten ausgeblendet).
- **„Mehr“ in Gruppen (T26.12):** Formen · Einfügen · Zeichnen · Seiteninhalt, je mit leiser Überschrift (12 px, 600, `--mut`) und Trenner dazwischen (`role="group"`, benannt nach der Überschrift; `MORE_GROUPS` in `src/ui/tools.ts`). Reihenfolge und Einträge wie vorher, nichts entfernt; eine weitere Gruppe (etwa „Ansicht“ mit dem Zoom am Handy) kommt über `MORE_GROUPS` dazu, ohne das Menü umzubauen.
- Auf dem Handy als Sheets mit `--scrim`.

### Panel „Auf der Folie“ (Signature)
- Liste aller Bearbeitungen (Textfeld, Unterschrift oder Zeichnung, Kommentar, Form, Bild, Originaltext geändert, Schwärzung vorgemerkt) mit Seite, Sprung und Entfernen; Kopf mit Zähler. Einträge ohne Text zeigen nie leere Anführungszeichen: „Textfeld ohne Text“, „Kommentar ohne Text“, „Bild“, „Stempel“, „Feld ausgefüllt“. Beim Tippen nennt der Eintrag schon den getippten Text (T24.6, `TypedText` als `store.typed`, ohne Befehl pro Taste; nur `TypedFoilPanel` folgt jeder Taste). Lange Kommentare stehen mit ihrer ganzen Notiz im Eintrag: zwei Zeilen, ganz, sobald der Eintrag gewählt ist oder den Tastaturfokus hat (T24.7, `FoilItem.whole`).
- Karte „Folie abheben – Original ansehen“ (Schalter), erst ab dem ersten Eintrag (T26.7; auch bei geschwärzten Seiten und solange die Folie abgehoben ist): reine Ansicht, Bearbeitungen gleiten mit der Folie weg (`--foil-lift`, `--dur-long`), Banner „Du siehst das Original. Bearbeiten ist aus.“ mit „Folie wieder auflegen“, Esc legt auf. Solange die Folie abgehoben ist, ist „Folie wieder auflegen“ die einzige gefüllte Fläche; „Exportieren“ wird leise (`data-quiet`, bleibt bedienbar), weil der Export die Folie enthält, die gerade nicht zu sehen ist (T24.6).
- Griff an der Seite (Signature-Moment): die umgeschlagene Ecke des Folienblatts ist ein echter Knopf (44 × 44 px Trefferfläche, Name „Folie abheben“ bzw. „Folie wieder auflegen“, Etikett bei Hover/Fokus). Er schaltet denselben Zustand wie der Schalter (eine Wahrheit, `LiftState`); beim Zeigen hebt sich das Blatt 2 px/3 px an, beim Abheben wandert der Griff mit dem Blatt.
- **Eingeklappt (T25.6):** ein Reiter mit Kante (`.foil-expand`, 48 px auf 56 px Leiste): Icon, das Wort „Folie“ und der Zähler – vorher nur Icon und Zahl, das wie ein loses Abzeichen wirkte. Name bleibt „Auf der Folie: N Änderungen“.
- **Reihenfolge:** Einträge stehen in Lesereihenfolge (Seite, dann von oben nach unten), nicht nach Art gruppiert – geprüft in T25.6 und bewusst so: Die Folie liegt als ein Blatt über den Seiten; die Liste folgt der Seite wie die Marken der Seitenleiste und der Sprung, das Feld und die Unterschrift daneben stehen beieinander, und die Art zeigt das Icon. Eine Gruppierung nach Art würde Zusammengehöriges auf derselben Seite trennen; wer nur Kommentare sucht, bräuchte eher einen Filter (offen). Getrennt bleiben nur „Offen · nicht im Export“ und „Im Export“, weil das ein Unterschied im Ergebnis ist, nicht in der Art.
- Leerer Zustand (T26.7): links eine kleine Zeichnung wie auf der Startseite (Blatt mit Zeilen, darüber die gestrichelte Folie mit einem wartenden Feld; Papier bleibt weiß, `.foil-empty-drawing`), rechts der Satz.
- Kein dauerhafter Fuß: Der Export-Satz steht nur im leeren Zustand („… erscheint hier und wird erst beim Export fest in eine neue PDF geschrieben.“); mit Einträgen sagen die Gruppen „Offen · nicht im Export“ / „Im Export“ und der Export-Dialog, was in die Datei kommt.
- Breite über `--foil-panel-w` (296 px, ≤ 1299 px 272 px). **Die Seite bleibt stehen (T26.7):** Öffnet oder schließt sich das Panel, rücken die Seiten um die Hälfte dessen nach rechts, was das Panel einnimmt, höchstens so weit, dass die Seite ganz zu sehen bleibt (`pageShift`, `usePageShift` folgt der Breite des Panels Bild für Bild über `--page-shift`). Bei 1280 bleibt die Seite so genau stehen (vorher 120 px Sprung), die Notizen gehen in den Streifen. Hätte die mittig stehende Seite mit offenem Panel eine Notiz-Spalte (1440), geht die Seite wie bisher in die Mitte: die Spalte ist den Weg wert. Zwischen 641 und 1023 px gibt die Seitenleiste ihren Platz an das offene Panel ab (sie kommt beim Schließen zurück); so bleibt die Seite bei 768 px groß (89 % → 77 % statt 52 %). Öffnen auf schmalen Desktops passt die Seite in den verbleibenden Platz ein, wenn sie vorher passte oder höchstens 100 % hatte; die Lesestelle (dieselbe Stelle derselben Seite oben) bleibt. Schließen gibt diesen Zoom zurück, solange er nicht verändert wurde.
- **Zoom (T25.6):** 25–300 % in Schritten von 25 Prozentpunkten (`MIN_ZOOM` 0,25 in `src/core/viewerState.ts`, vorher 50 %); 25 % zeigt mehrere Seiten untereinander als Überblick. Ein eingepasster Wert zwischen den Stufen geht beim letzten Schritt nach außen auf 25 %, nie darunter.
- **Einpassen (T23.6):** `ZoomFit` in `src/core/zoomFit.ts` – eingepasst (beim Öffnen: so breit wie Platz ist, höchstens 100 %; „Breite“: immer so breit wie Platz ist) oder von Hand gesetzt (−/+). Ändert sich der Platz (Fenster, Panel, Seitenleiste), wird eine eingepasste Seite neu eingepasst, sobald die Größe 160 ms ruht; ein von Hand gesetzter Zoom bleibt. „Text ändern“, Seitenverwaltung und Tabelle passen nicht neu ein.

### Dialoge
- `<dialog>` mit `showModal`, `--paper`, Radius 14 px, `--shadow-dialog`, linksbündig. Ein Kernsatz oben, Details in `<details>` („Was passiert genau?“, „Was wurde geprüft?“).
- Bestätigungsdialog (`ConfirmDialog`): Fokus startet auf „Abbrechen“, Esc bricht ab, Fokus geht zurück zum Auslöser.

### Unterschreiben
- **Einstieg:** „Unterschreiben“ öffnet ohne gemerkte Unterschrift direkt die Unterschriftsfläche, mit gemerkter ein kleines Menü (Vorschau + „Gespeicherte Unterschrift setzen“, „Neue Unterschrift“, „Gespeicherte Unterschrift löschen …“ mit eigenem Bestätigungsdialog). Der Freihandstift heißt „Stift“ und steht unter „Mehr“.
- **Fläche:** modaler Dialog, auf dem Handy volles Sheet (quer mehr Platz, Hinweis „Mehr Platz: Handy quer halten.“). Hochkant füllt die Fläche die freie Höhe des Sheets (höchstens so hoch wie breit, 390 px: ≈ 350 statt 120 px); die Einheiten folgen der Fläche (600 breit, Höhe gemessen), damit Striche rund bleiben (T23.6). Die Strichbreite (siehe „Strich“) wächst beim Skalieren mit. Tabs „Zeichnen“ / „Tippen“ (Name in Caveat), die Fläche ist Papier (#fff in beiden Schemata) mit gestrichelter Kante und Grundlinie (#b8c4c7, Papier-Grau wie die gezeichneten Blätter, in beiden Schemata gleich). Tinte Dunkelblau `#1f3c8a` oder Schwarz; im dunklen Schema stehen Tinten-Punkte und Strichproben auf einem Stück Papier (weißer Ring bzw. Chip, ≥ 3:1 zum Grund), die Tinte selbst bleibt. Ein Klick auf „Tippen“ setzt den Fokus ins Namensfeld (Pfeiltasten bleiben in der Tab-Liste); das Feld ist so hoch wie die Zeichenfläche und „Strich“ behält beim Tippen seinen Platz (unsichtbar, `inert`), damit der Dialog nicht springt. „Auf diesem Gerät merken“ ist aus, darunter ehrlich: unverschlüsselt in diesem Browser, wie Entwürfe. „Setzen“ ist die Hauptaktion; ohne Inhalt sagt es warum.
- **Setzen (Signature-Moment):** die bereite Unterschrift folgt blass mit gestrichelter Türkis-Box dem Zeiger, genau dort, wo ein Klick sie ablegt; auf Touch (`hover: none`) ruht sie blass in der Mitte des sichtbaren Teils der Seite (wo Enter sie setzen würde, folgt dem Scrollen), Tippen setzt sie dort, wo getippt wird (T23.6). Ein Banner unten sagt „Klicke auf die Seite …“ (Touch: „Tippe …“), Enter setzt in die Mitte. Danach ist sie ausgewählt: Eck-Griffe mit festem Seitenverhältnis (die Linie wächst mit), Drehen, Pfeile.
- **Speicher:** eigene IndexedDB `pdf-editor-signature` (getrennt von den Entwürfen), höchstens eine Unterschrift; Zustand `MemoryState` (lädt / keine / vorhanden / Fehler) in `src/core/signatureMemory.ts`, Fläche `PadState` in `src/core/signaturePad.ts`. Andere Tabs desselben Browsers sehen eine neu gemerkte oder gelöschte Unterschrift sofort (T23.7): `SignatureSignal` (Port im Kern) meldet nach erfolgreichem Speichern/Löschen über einen `BroadcastChannel` nur „geändert“, die anderen Tabs lesen die Unterschrift-DB neu; eine noch offene Fehlermeldung bleibt dabei stehen, ein Lesefehler ändert nichts.
- **Strich:** „Fein“ (4) oder „Kräftig“ (7 Einheiten von 600) neben der Tinte, nur beim Zeichnen (`PadLine` in `signaturePad.ts`); die Breite steckt in der Unterschrift selbst (`lineWidth`), keine weitere Speicherung, die Wahl gilt pro Fläche.
- **Fehler:** Abgelehntes Speichern ist ein Fehler (`role=alert`, „Verstanden“), die Unterschrift ist trotzdem gesetzt. Getippt geht nur mit Zeichen, die Caveat hat; sonst sagt die Fläche, welche fehlen, und schlägt Zeichnen vor.

### Schwärzen
- **Vorgemerkt:** Petrol-Kreuzmuster (`--on-page-redact-pending`, zwei 45°-Linien je 1 px auf 4 px), 1,5 px gestrichelte Petrol-Kante; Füllung Schwarz grau hinterlegt, Weiß weiß hinterlegt.
- **Angewendet:** volles Schwarz (`--redact-applied` #111) bzw. Weiß im PDF.
- **Leiste im Modus:** Muster-Swatch, „N Bereiche vorgemerkt“, Satz „Noch nicht entfernt. Zum Exportieren zuerst anwenden oder verwerfen.“, „Schwärzung anwenden …“ in Tinte als einzige gefüllte Fläche (der gesperrte Export nur mit Kontur); Export und Dokumentaktionen gesperrt mit Grund. Konstante Höhe (T25.2): Zustand und Hinweis sind ein fließender Satz von höchstens zwei Zeilen (voller Satz im Tooltip), daher ändert weder der erste Bereich noch ein Hinweis die Höhe; am Desktop eine Zeile (61 px), unter 1100 px mit den Kurzwörtern, so bleibt bei 768 der Platz über der Seite bei 174 statt 239 px. Auf dem Handy zwei Zeilen (≈ 100 statt 230 px, T23.6; zwei Satzzeilen immer reserviert): Zustand als ein fließender Satz, darunter Füllung, Papierkorb, „Verwerfen“, „Anwenden …“ – die Namen bleiben „Bereich entfernen“, „Vormerkungen verwerfen“, „Schwärzung anwenden …“. Kein Dauerstreifen über der Seite: der Hinweis auf Originaldatei und Entwürfe steht im Bestätigungsdialog und im Export-Dialog, sobald Seiten geschwärzt sind.
- **Einrasten (T24.1, Wörter T25.1):** Ein gezogener Rahmen, der Text berührt, wächst auf die getroffenen Zeilen und Wörter: senkrecht auf die volle Zeilenhöhe, waagerecht auf ganze Wörter und Zahlengruppen (`snapToText` in `src/core/textCover.ts`). Ein Wort sind Zeichen einer Zeile ohne Leerzeichen und ohne sichtbare Lücke (mehr als 0,15 Zeilenhöhen) dazwischen; eine Zahlengruppe sind benachbarte Wörter mit je einer Ziffer, eine Leerstelle (höchstens 0,6 Zeilenhöhen) auseinander auf derselben Zeile – „DE89 3704 0044 0532 0130 00,“ einer IBAN oder eine Telefonnummer wird als Ganzes geschwärzt, ein Tabellenwert in der Nachbarspalte nicht. Die Vorschau zeigt die eingerastete Fläche, den gezogenen Rahmen gestrichelt und „An ganze Wörter angepasst · Alt zieht frei“; mit Alt zieht man frei. Verschieben, Skalieren und Enter-Setzen bleiben frei. Vormerkungen zeigen ihre Abdeckung (ganz bedeckt: deckendere, durchgezogene Fläche; angeschnitten: Reichweite von „Zeile/Wort ganz abdecken“ und Etikett „Schneidet Text an“ bzw. „Endet mitten im Wort“; für Screenreader ein Satz je Bereich). **Das Etikett liegt nie auf einer Zeile (T26.8, `RedactionLabels`, `placeChips`):** in der Spalte rechts neben der Seite, wenn sie so breit ist wie das Etikett (ab 88 px, an den Notizen dort vorbei, feine gestrichelte Bernstein-Linie zur Reichweite), sonst auf freiem Papier rechts neben, über oder unter dem Bereich, sonst als 3-px-Randstrich in `--on-page-warn` am Seitenrand neben dem Bereich (die Worte trägt dann der Satz für Screenreader und der Dialog). Während der Bereich verschoben wird, wartet das Etikett.
- **Aus Text:** „Auswahl schwärzen“ (Tinte-Knopf am Ende einer Textauswahl, in der Tab-Reihenfolge direkt nach dem Text) und im Suchfenster „Diesen Treffer schwärzen“ / „Alle Treffer schwärzen (N)“. Alles nur vorgemerkt, ein Befehl pro Aktion; Treffer und Auswahl wachsen auf ganze Wörter und Zahlengruppen, nie auf Wortteile (Treffer in längeren Wörtern nennt das Suchfenster: „2 Treffer sind Teil längerer Wörter. Geschwärzt wird dann jeweils das ganze Wort.“). „Nur ganze Wörter“ lässt solche Treffer weg (pro Gerät gemerkt, `searchPreference.ts`; eine sichtbare Lücke zwischen zwei PDF-Textstücken gilt als Wortgrenze). „Diesen Treffer schwärzen“ ist der Knopf, „Alle Treffer schwärzen (N)“ die leisere Textaktion daneben. Treffer in Textboxen werden nicht geschwärzt und so benannt.
- **Bestätigung:** „Endgültig schwärzen?“, Kernsatz, darunter die Folgen für die betroffenen Seiten als kurze Liste ganzer Sätze (`.redaction-impact`, Teil der Dialogbeschreibung: was Teil des Bildes wird, welche Kommentare im Bereich entfallen – mit Nummer und Anfang, „Kommentar #2 „…“ liegt im geschwärzten Bereich und entfällt.“ (T24.4) –, welche erhalten bleiben), bei angeschnittenem Text „1 Bereich schneidet Text an.“ mit „Zeile ganz abdecken“, endet ein Bereich nur mitten in einem Wort oder einer Zahlengruppe „1 Bereich endet mitten in einem Wort.“ mit „Wort ganz abdecken“ (je ein Befehl, rückgängig), Bernstein-Hinweis (Originaldatei und Entwürfe), roter Knopf „Jetzt endgültig schwärzen“ sofort sichtbar; alles Weitere unter „Was passiert genau?“ – sechs kurze Punkte, jeder ein Satz oder zwei (ganze Seiten werden Bild, Kommentare, nur Vorgemerktes und die Suche, Ersatztext, was der Export weglässt, Rückgängig; T25.5). Fokus startet auf „Abbrechen“, keine „nicht mehr fragen“-Option.
- **Kommentare:** werden nie eingebrannt. Außerhalb der Bereiche bleiben sie echte Kommentare; berührt ihr Pin oder ihre Notiz (größte Vorschau bei 100 %) einen Bereich, entfallen sie.
- **Neuaufbau:** die alten Seiten bleiben samt Vormerkungen stehen, blass (Deckkraft .45, `--dur`), Hinweis „Seiten werden sicher als Bild neu aufgebaut …“; Stand und Ansicht wechseln danach in einem Schritt, nie eine leere Fläche. Der Export-Dialog nennt geschwärzte Seiten und Ergänzungen, die mit der Seite zum Bild wurden („1 Seite geschwärzt · 1 Ergänzung fest in die Seite übernommen“, T24.6/T25.5). Jede Seite merkt sich beim Anwenden, wie viele Bereiche Text anschnitten oder mitten in einem Wort endeten (`DocumentPage.cut`, unbekannt bei älteren Entwürfen); die Export-Prüfung meldet sie in einem Satz („… hat beim Schwärzen Text angeschnitten. Reste davon können lesbar bleiben.“, Bestätigung „Trotzdem so exportieren“ nötig, sonst kein Download) und sagt nach einem Schwärzen, was geprüft wurde und was nicht – nie „keine Probleme gefunden“ und nie „nichts angeschnitten“, solange ein Wortrest bleibt. War das Schwärzen der letzte Schritt, bietet sie „Schwärzen rückgängig machen und Text ganz abdecken“: Rückgängig, dann wachsen die Bereiche auf ganze Wörter (ein weiterer Befehl), die Schwärzen-Leiste sagt es, der Fokus steht auf „Schwärzung anwenden …“ (T25.1).

### Text ändern – Platz und Auswege
- **Im Editor-Rahmen:** Seitenleiste (Seiten mit offenen Änderungen tragen die Marke „offen“ in Bernstein in der Zeile unter dem Thumbnail, T25.3) und Leistenzoom bleiben; die Seite steht in derselben Fläche und Größe wie im Editor. Darüber ein schmaler Kopf auf `--paper`: „Text ändern“ (15 px, 650) mit einem Satz Anleitung in einer Zeile (bei 1440 mit offenem Panel ohne Umbruch, sonst ausgeglichen umbrochen), rechts „Text ändern beenden“; darunter „Mehr dazu“ (aufklappbar) und in derselben Zeile der Zustand des offenen Absatzes (Passt-Kästchen, Zeilen · pt). Die Zeile hat feste Höhe und bricht nie um (lange Meldungen enden mit „…“, voller Text im Tooltip und in der Statusmeldung), damit das Öffnen eines Absatzes die Seite nicht verschiebt. Eine Meldung im Kopf („Geprüft · passt …“, „Kommentar #1 … liegt jetzt neben dem Absatz“) gehört zum Absatz davor und verschwindet, sobald ein anderer Absatz geöffnet wird (T25.2); gilt sie genau der Stelle, die man dann öffnet (die freigeschobene Textstelle), bleibt sie stehen (T26.9). **Ohne Seitensprung (T26.9):** „Text ändern“ öffnet die Seite genau dort, wo das Dokument sie zeigte (0 px; vorher +89 px Desktop, +36 Handy), und beim Beenden steht das Dokument wieder genau so (vorher 12 px höher). Wie unter einer angedockten Leiste liegt am Dokumentanfang der Seitenanfang dann unter dem Kopf und kommt beim Hochscrollen hervor. Wächst oder schrumpft der Kopf („Mehr dazu“, Eingabefeld einer Textstelle, „Absätze werden erkannt …“ – das steht jetzt im Kopf statt über der Seite), nimmt der Scroll das mit (`useSteadyContent`); reicht die Seite dafür nicht, bekommt sie unten Raum (`--steady-tail`, gibt sich beim Hochscrollen zurück). Eine andere Seite (Seitenleiste, ‹ ›) beginnt oben. Ist der Kopf schmal (unter 560 px, z. B. 768 mit offenem Panel), stehen Titel und „Beenden“ in einer Zeile und die Anleitung wandert unter „Mehr dazu“.
- **Handy (T23.3):** Der Kopf ist eine feste Zeile (≈ 50 px): Seitenwechsel ‹ 2/3 › (je 44 px, „Vorherige Seite“/„Nächste Seite“, für Screenreader „Seite 2 von 3“ als Live-Region; dieselbe Steuerung wie die Seitenleiste), „Mehr dazu“, „Beenden“ (Name „Text ändern beenden“). Der Titel ist nur für Screenreader da (der Tab „Text ändern“ ist gedrückt); der Absatz-Zustand steht am Absatz (Platz-Fähnchen, Auswege-Sheet), im Kopf nur bei einem Problem ohne Sheet. Ein geöffneter Absatz wird auf seine Breite gezoomt (Leistenzoom, z. B. 62 % → 100 %), seine Schrift aber höchstens auf Lesegröße 16 px (T24.5, `READING_SIZE`/`paragraphZoomFor` in `src/core/paragraphZoom.ts`): eine Überschrift in 18 pt öffnet bei 88 % statt über 200 %. Seine Stelle auf dem Bildschirm bleibt. Beim Tippen folgt die Ansicht dem Cursor waagerecht (mit etwa 48 px Luft, höchstens bis zum Seitenrand); beim Verlassen kommen Zoom und waagerechte Lage von vorher zurück (`SideScroll`), außer man hat den Zoom inzwischen selbst geändert. Das Auswege-Sheet schiebt den Absatz über sich statt ihn zu verdecken (auch wenn er beim Tippen wächst); die Ablehnungskarte steht unter dem Absatz und wird ins Bild geholt. Das Fähnchen an einem offen gelassenen Absatz („Offen · 3 Zeilen zu lang“) ist einzeilig (12 px, Ellipse) und liegt nie auf Text (T25.3, siehe „Zustände neben der Seite“): auf dem Handy auf freiem Papier neben oder über dem Absatz, sonst nur als Randstrich am Seitenrand. Der Kopf zählt dieselben Zeilen wie das Sheet: „Passt nicht · 7 Zeilen, Platz für 4“ neben „Der Text ist 3 Zeilen zu lang“. Überlaufende Zeilen decken den Absatz darunter blass ab, auch wo er breiter ist als der eigene Absatz.
- **Ein Ort sagt „passt nicht“:** Beim Tippen führt das Auswege-Popover bzw. Sheet mit dem ganzen Satz; der Kopf nennt dann nur „Passt nicht · 3 → 6 Zeilen“. Nach dem Verlassen führt das Fähnchen am Absatz („Offen · …“); der Folien-Eintrag nennt nur Seite und Absatzanfang.
- **Gesperrte Absätze (T23.2):** Liegt eine Ergänzung oder eine vorgemerkte Schwärzung auf einem Absatz, ist nur dieser gesperrt: gestrichelte Bernstein-Kante (`--on-page-warn`), ein Schloss im Rand links davor (20 px, `--warn-wash`/`--warn`), bei Hover/Fokus das Etikett „Gesperrt · Kommentar darauf“ in Bernstein. Die Stellen der Ergänzungen bleiben als blasse Folien-Umrisse sichtbar (gestrichelt `--on-page-acc` auf `--on-page-foil-tone`, Schwärzung im Kreuzmuster), damit Sperre und Ursache zusammen zu sehen sind. Das Etikett nennt die Ergänzung („Gesperrt · Kommentar #1 darauf“, Nummer wie Pin und Panel) und steht mit Spalte neben der Seite immer dort (T25.3); ohne Spalte bei Hover/Fokus rechts neben der ersten Zeile, wenn das Papier dort Platz hat, sonst gar nicht (Schloss und Klick erklären die Sperre) – nie auf Text. Ein Klick öffnet die Ablehnungskarte neben dem Absatz (Schloss, Satz mit Grund und Namen der sperrenden Ergänzung, „Warum?“, Schließen 44 px; Esc zurück zum Absatz). Die Auswege führen zuerst zur Ursache: „Kommentar #2 neben den Absatz schieben“ (gefüllt, Fokus; ein Befehl, danach öffnet der Absatz sofort; Rückgängig legt den Kommentar zurück) und „Kommentar #2 zeigen“ (beendet „Text ändern“ wie „Beenden“, wählt den Kommentar, Notiz offen); „Stattdessen Textfeld darüberlegen“ ist der dritte, leise Weg. Das Auswege-Popover nennt bei „Nachrücken gesperrt“ die blockierende Ergänzung.
- **Grenze vor dem Modus:** Die Seitenleiste zeigt an jeder Seite die Zahl der Bearbeitungen (türkise Pille) und ein Schloss mit Wort, wenn „Text ändern“ dort Absätze sperrt („gesperrt“) oder die Seite geschwärzt ist („geschwärzt“, immer, nicht nur im Modus; Tooltip „Diese Seite ist genau geschwärzt, fest in der Seite: …“ bzw. „als Bild geschwärzt“, am Knopf „Seite n ist …“; `pageMark` in `src/ui/pageMarks.ts`, T26.12) – beide in der Zeile unter dem Thumbnail neben der Seitenzahl, nie auf dem Seitenbild (T25.3); rechts neben dem Thumbnail kleine Marken an der Höhe jeder Bearbeitung (türkis, offene Änderungen in Bernstein; nahe beieinander eine Marke, `editHeights` in `src/core/foil.ts`; „Originaltext geändert“ gilt der ganzen Seite und hat keine); ganz gesperrte Seiten (Formular, Drehung …) nur im Modus. Ist auf der sichtbaren Seite nichts änderbar, trägt der Leistenknopf „Text ändern“ ein 12-px-Schloss an der oberen rechten Ecke seines Symbols (als Plakette in der Knopffarbe; der Knopf wird nicht breiter und der Dateiname daneben nicht kürzer, T26.11) und nennt den Grund in Tooltip und Beschreibung; er bleibt bedienbar, andere Seiten gehen ja.
- **Markierungen erklären sich am Absatz:** Hover/Fokus zeigt ein kurzes Etikett („Absatz · anklicken und tippen“, „Nur diese Textstelle änderbar“; ohne Spalte neben den Zeilen nahe der ersten Zeile, höchstens 48 px entfernt, sonst keins – der Tooltip sagt es, T26.8); geänderte Absätze tragen daneben ihren Zustand („Offen · …“ in Bernstein, „Geändert · wird geprüft …“), übernommene „Geprüft · passt“. Kein Legendenkasten.
- **Überlauf:** Zeilen jenseits des Platzes werden an einer gestrichelten Bernstein-Kante abgeschnitten – blass, schraffiert, über einer halb deckenden Abdeckung in Seitenfarbe (60 %, T23.7), damit der nächste Absatz blass sichtbar bleibt statt ganz zu verschwinden; nie rot über den nächsten Absatz.
- **Folie:** offene Änderungen sind eine eigene Gruppe „Offen · nicht im Export“ (Bernstein) und zählen im Folienzähler; der Export-Dialog nennt sie als nicht im Export.
- Platz-Fähnchen „Noch etwa N Zeilen Platz · ca. M Zeichen“ bzw. „Keine Zeile mehr frei · ca. M Zeichen“, einzeilig wie das Offen-Fähnchen: in der Spalte neben der Seite, ohne Spalte rechts neben der ersten Zeile, wenn das Papier dort frei ist, sonst über dem Absatz (oder darunter), endend, wo die erste Zeile endet – also beim Caret, dem die Ansicht folgt (T24.7); findet sich kein freier Fleck, bleibt es weg (T25.3).
- **Zustände neben der Seite (T25.3):** „Gesperrt · …“, „Offen · …“, „Geändert · …“, „Geprüft · passt“ und das Platz-Fähnchen liegen nie auf Glyphen (`placeChips` in `src/core/pageMargin.ts`). Mit Spalte rechts neben der Seite (Platz ab 108 px, höchstens 280 px breit; lange Zustände dort zweizeilig) stehen sie dort auf Höhe der ersten Zeile, übereinander gestapelt, wo sie sich treffen (`stackMargin`); ein Randstrich direkt außen an der Seite markiert die Höhe des Absatzes, eine feine Linie führt zum Zustand, wenn er verschoben steht (Farbe nach Zustand: Bernstein offen/gesperrt, Türkis sonst). Ohne Spalte (Handy, 768 mit Panel) nehmen sie freies Papier rechts neben der ersten Zeile, darüber oder darunter, geprüft gegen alle Textzeilen der Seite und gegeneinander; ist nirgends Platz, bleibt nur der Randstrich am Seitenrand (seine Worte bleiben für Screenreader im Absatz-Zustand). Hinweise bei Hover („Absatz · anklicken und tippen“) stehen mit Spalte ebenfalls dort und entfallen an einem Absatz, der schon „Geprüft · passt“ trägt. Passt nicht: Bernstein-Kasten plus Auswege-Popover (Etwas enger setzen, Absätze darunter nachrücken, Als Textfeld darüberlegen, Kürzer formulieren), auf dem Handy als Sheet. Ergebnis „Geprüft · passt“.

### Statuszeile
- Fußzeile mit Geräte-Icon: „Automatisch gespeichert · 10:42 · nur auf diesem Gerät“ erst nach einer Änderung, direkt nach dem Öffnen „Automatisches Speichern ist aktiv“ (T24.6, `AutoSaveEvent.saved.changed`); auf dem Handy eine Zeile in 48 px, „nur auf diesem Gerät“ nur vorgelesen; „Details“ klappt den Unverschlüsselt-Hinweis auf. Fehler „Nicht gespeichert – …“ in einer `role=alert`-Region mit „Erneut versuchen“. Sonst nur „Felder hervorheben“ bei Formular-PDFs.
- **Dateimenü „Entwurf jetzt speichern“** (Strg+S): darunter ein Satz, der es abgrenzt – „Geschieht auch automatisch und bleibt auf diesem Gerät. Die PDF-Datei entsteht erst beim Exportieren.“
- **„Zeichnung löschen“** steht klein und leise am Ende der Zeichenleiste (Stift, Radierer; Lösch-Hover rot), nicht mehr in der Fußzeile über den Handy-Tabs. Ein Schritt, rückgängig zu machen.

### Kommentare
- Pin (Nummer, `--pin`, 20 pt mit dem Zoom, sichtbar mindestens 16 px, auf Touch mindestens 20 px; Trefferfläche mindestens 24 px, auf Touch 44×44, unsichtbar) auf der Seite allein; die erste Zeile der Notiz steht in der Spalte neben der Seite (T25.3, siehe unten). Für Screenreader trägt der Pin-Name den Text, Spalte und Hover-Vorschau bleiben `aria-hidden`.
- **Pins liegen frei (T26.6, `src/core/commentPins.ts`):** Zwei Pins liegen nie aufeinander. Wer einen Pin auf einen anderen setzt oder zieht, bekommt ihn am nächsten freien Platz daneben (`clearOfPins`, um die Pin-Größe ausgewichen, 2 pt Abstand; zoomt man heraus oder auf Touch, zählt der Pin, wie man ihn sieht, mit so viel Abstand, dass die 44-px-Fläche des einen nicht über dem Nachbarn liegt, `pinSpacing`). Liegt ein Pin auf Wörtern, zeichnet die Seite ihn an den Wortrand: über oder unter das Wort oder vor bzw. hinter die Zeile, höchstens sechs Pin-Größen weit, sonst bleibt er, wo er ist (`pinSpots`, Wortboxen der Seite wie beim Einrasten). Neben der Zeile sitzt seine Mitte knapp unter der Zeile, damit die Führungslinie zur Notiz unter den Wörtern läuft und nicht durch sie. Der Punkt des Kommentars bleibt (Export, Reihenfolge, Schwärzen zählen ihn): ein Punkt von 4 px in `--pin` mit feiner Linie (45 %) zum Pin zeigt ihn (`.comment-anchor`). Im Notiz-Popover steht unter dem Text „Neuer Kommentar daneben“ (leiser Knopf mit Plus, vor „Löschen“ und „Fertig“): setzt rechts unterhalb einen neuen Pin mit Abstand, der keinen anderen berührt, und öffnet seine Notiz zum Tippen (`besideComment`). Zeiger oder Fokus auf einem Pin heben seine Notiz in der Spalte hervor (Rahmen und Ring in `--pin`, Führungslinie durchgezogen), Zeiger auf der Notiz hebt den Pin hervor (Ring `--on-page-edge`); `NoteLink` in `src/ui/noteLink.ts`.
- **Notizen im Folienrand (T25.3):** Rechts neben der Seite steht eine Spalte (`pageMargin` in `src/core/pageMargin.ts`: 12 px Abstand zur Seite, 8 px zum Rand der Ansicht, für Notizen mindestens 120 px (`NOTE_COLUMN_MIN`, T26.7) und höchstens 200 px breit; bei 1440 mit Panel 178 px; immer eine Zeile je Notiz, abgeschnitten mit „…“). Jede Notiz (`.margin-note`: Nummer in `--pin`, erste Zeile auf `--on-page-wash`) steht auf Höhe ihres Pins; treffen sich zwei, rücken sie untereinander (`stackMargin`, 4 px Abstand, am Seitenende nach oben). Eine feine Führungslinie (1 px gestrichelt, `--pin` bei 32 %) läuft vom Pin waagerecht zur Seitenkante und weiter zur Notiz; bei Hover über die Notiz oder gewähltem Kommentar wird sie durchgezogen. Ein Klick auf die Notiz öffnet sie am Pin wie ein Klick auf den Pin (nur mit Auswahl- oder Kommentarwerkzeug); der Tastaturweg bleibt der Pin. Beim Abheben der Folie gleitet die Spalte mit dem Blatt weg. Die Zeichen- und Formleiste steht links neben der Seite (`homeLayout`), die Spalte rechts; sie kommen sich nicht in die Quere. Ohne Platz für die Spalte zeigt die Seite nur den Pin (`data-compact`, Vorschau bei Hover mit feinem Zeiger, T26.8: neben den Zeilen statt über ihnen – zuerst auf Höhe des Pins so nah wie die Zeile es zulässt, sonst in der nächsten freien Reihe darüber oder darunter, `besideText`), die Notizen stehen im Streifen unter der Seite (siehe unten); die Zoom-Schwelle von T23.5/T24.7 entfällt. Das Schwärzen zählt für das Entfallen weiter die Notiz-Box neben dem Pin (größte Vorschau bei 100 %), weil eine Notiz neben einer Schwärzung verraten kann, was dort stand.
- **Notiz-Streifen (T26.7, `src/core/notePlace.ts`):** Wo die Spalte keinen Platz hat (768 mit Panel, 1280 mit Panel, Handy, stark vergrößert) oder eine Seite mehr Notizen hat, als neben ihr Platz haben (24 px je Notiz plus 4 px Abstand, höher als die Seite), stehen die Notizen in einem Streifen unter der Seite (`NotePlace`: `column` / `strip` / `none`, pro Seite). Er beginnt 8 px unter der Folienkante (14 px unter der Seite), ist so breit wie das Folienblatt und hat eine Zeile je Notiz in Pin-Reihenfolge: Nummer in `--pin`, erste Zeile auf `--on-page-wash`, 32 px hoch, auf Touch 44 px. Die Seite reserviert seine Höhe auch, solange sie nicht gezeichnet ist (`VirtualPage below`), damit beim Scrollen nichts springt. Ein Tipp auf eine Zeile öffnet den Pin und holt ihn mit 48 px Luft in den sichtbaren Bereich (nur mit Auswahl- oder Kommentarwerkzeug); Zeiger oder Fokus auf dem Pin und der geöffnete Pin heben seine Zeile hervor (Ton in `--pin` und 3 px Kante links), Zeiger auf der Zeile hebt den Pin hervor (`NoteLink`). Wie die Spalte ist der Streifen `aria-hidden`; für Screenreader und Tastatur tragen die Pins die Notizen. Beim Abheben der Folie gleitet er mit dem Blatt weg. Viele Notizen wechseln bewusst in den Streifen statt die Spalte scrollen zu lassen: eine eigene Scroll-Fläche in der scrollenden Seite fängt Mausrad und Wischen ab, und weit von ihrem Pin verschobene Notizen erklären nichts mehr.
- **Notiz-Popover in der Fokus-Reihenfolge direkt nach seinem Pin:** Fokus auf den Pin öffnet die Notiz, Tab geht hinein (Textfeld, „Neuer Kommentar daneben“, „Löschen“, „Fertig“), Umschalt+Tab zurück zum Pin, Tab nach „Fertig“ schließt sie und geht dorthin, wohin Tab nach dem Pin ginge (`nextInTabOrder`, das Popover liegt als Portal am Ende des DOM). Esc und Strg+Enter behalten den Text und geben den Fokus an den Pin zurück; die Notiz ist dann zu und nicht mehr im Tab-Ablauf (`comments-touch-smoke`, T25.5); Enter oder Leertaste am Pin öffnet die Notiz zum Tippen. Knöpfe 32 px, auf Touch 44 px.

### Ende der Reise
- Nach dem Download bleibt der Export-Dialog offen und wird zum Fertig-Zustand (`ExportStep` `done`, endgültig, nur aus `saving` erreichbar; das Passwort wird dabei geleert): statt eines Häkchens das Siegel-Blatt (`.export-seal`: die Folie setzt sich und wird eingeschrieben, siehe Bewegung), Überschrift „Fertig – gespeichert als ‹Datei›“, darunter der Unterschied zum Original (geschwärzt: „Das Original „X“ bleibt unverändert und enthält die geschwärzten Inhalte noch. Gib nur die neue Datei weiter.“; bearbeitet bzw. unverändert entsprechend), dann „Dort, wo dein Browser Downloads ablegt[, mit Passwort geschützt]. Nichts wurde hochgeladen.“, Fokus auf „Schließen“ (T24.2).
- **Dateiname (T24.2):** Feld „Dateiname“ im Export-Dialog (44 px, 16 px auf Touch), vorbelegt mit `suggestExportName` (`src/core/exportName.ts`): „‹Name›-geschwärzt.pdf“ nach einem Schwärzen (mit „ä“ wie überall in der App; Dateisysteme, Browser und Mail tragen es, „-geschwaerzt“ wird weiter erkannt), „‹Name›-bearbeitet.pdf“ bei Änderungen, sonst der Originalname; nie doppelt angehängt. `checkExportName` normalisiert beim Verlassen und beim Export: leer → Vorschlag, `.pdf` ergänzt, `\/:*?"<>|` und Steuerzeichen → „-“, danach aufgeräumt (T26.11): keine doppelten Striche, kein Strich neben einem Leerzeichen oder am Rand („Mietvertrag- Weber-Hoffmann -final--“ → „Mietvertrag Weber-Hoffmann final.pdf“), höchstens 120 Zeichen. Unter dem Feld (`#export-name-fix`, `aria-live="polite"`, Zustand `NameCheck` in `src/ui/exportNameNotice.ts`: `typing` | `settled`) steht schon beim Tippen, was aus dem Namen wird: „„:“ und „/“ sind in Dateinamen nicht erlaubt. Die Datei heißt „Vertrag final.pdf“.“ (ebenso Zeilenumbrüche, zu lang, „Doppelte Striche und Striche neben Leerzeichen fallen weg.“ – Letzteres nur, wenn sonst nichts ersetzt wird). Nach dem Verlassen in der Vergangenheit („… wurden ersetzt.“), dazu „Das Feld war leer, deshalb steht wieder der Vorschlag darin.“ – ein leeres Feld ist beim Tippen ein Zwischenschritt und bleibt bis zum Verlassen ungesagt. Leerzeichen am Rand, Punkte am Ende und die ergänzte Endung bleiben ungesagt. Der Download-Knopf heißt „PDF herunterladen“ und steht am Desktop neben „Abbrechen“. Startfokus am Desktop im Namensfeld (Cursor am Ende), damit Name und Prüfergebnis in der Lesereihenfolge kommen (T25.5); auf Touch und ≤ 640 px die erste Größen-Option, damit das Handy nicht die Tastatur öffnet. Die Bestätigung ist eine Status-Region.

### Bewegung
- **Tokens:** `--ease` cubic-bezier(.16,1,.3,1) (exponentielles Ausrollen), `--dur-short` .12s (Deckkraft kleiner Hinweise), `--dur` .22s (Farb- und Zustandswechsel, Chevron-Drehung, Banner, Scrim, Panel ein-/ausklappen), `--dur-long` .45s (Folie abheben/auflegen, Folie setzt sich auf der Startseite). Weg: `--foil-lift` 12px −16px (Handy 0 −16px, dort ist neben der Seite kein Platz).
- **Reduzierte Bewegung:** `--ease` ease-out, Dauern .08s/.12s/.16s – weniger und sanfter, nicht aus; Farb- und Deckkraft-Rückmeldung bleibt.
- **Momente:** Startseite – die Folie legt sich einmal auf (`foil-settle`, 12 px von oben); Editor – Folie abheben, ein Moment für Schalter, Griff und Esc: das Folienblatt samt Griff gleitet um `--foil-lift`, wird blass (.5) und bekommt `--shadow-pop` (es liegt jetzt über der Seite), die Bearbeitungen gleiten mit und blenden aus, das Original blendet ein; Auflegen ist derselbe Weg zurück. Export fertig (`.export-seal`) – die Folie setzt sich auf ein kleines Blatt (`foil-settle`, `--dur-long`) und wird eingeschrieben: ihr gestrichelter Rand blendet in `--dur` aus, die Bearbeitungen (Schwärzung bzw. Eintrag und Unterschrift) bleiben auf dem Blatt; reduziert nur Deckkraft.
- **Panel:** Ein-/Ausklappen gleitet in der Breite (`--dur`), der Inhalt blendet ein; auf dem Handy fährt das Sheet 24 px hoch. Sonst keine Eingangsanimation auf Listen.
- **Reduziert:** kein Weg (kein Versatz, keine Breitenanimation), nur Deckkraft und Schatten in den kürzeren Dauern.

### Kürzel
- Einzeltasten (nicht in Eingaben, nicht bei offenem Dialog/Menü, nicht bei ausgewählter Text-/Symbolbox, nicht direkt nach einem Klick auf die Seite): T Ausfüllen, U Unterschreiben, K Kommentieren, E Text ändern, R Rechteck, O Ellipse, L Linie, P Pfeil, B Bild einfügen, H Symbol (Häkchen), G Stempel (Gummistempel), M Markieren, Z Stift (zeichnen), W Radierer (wegradieren), S Schwärzen, X Tabelle exportieren, D Text erkennen (durchsuchbar machen). Erneut drücken oder Esc → Auswahl. Strg/⌘+S speichert den Entwurf; Strg+Z/Y/F/C/V wie gewohnt.
- **Ab Werk aus (T26.5):** Einzeltasten gelten erst, wenn man sie im Kürzel-Dialog einschaltet (`pdf-editor.singleKeyShortcuts` = `on`; fehlend oder anderer Wert = aus). Eingeschaltet zeigt jeder Werkzeugwechsel per Taste über der Fußzeile kurz „Rechteck gewählt · Rückgängig“ (`ToolSwitchNote`, `ToolKeyHint` in `src/ui/toolKeyHint.ts`, `role="status"`, 4 s, bleibt bei Zeiger oder Fokus darauf; dunkle Blase wie die Sperr-Sprechblase, ohne Pfeil). „Rückgängig“ stellt das vorige Werkzeug her, solange das gewählte noch aktiv ist (Name „Rückgängig: zurück zu …“). Nach einem Druck auf die Seite warten Buchstaben 2 s (`KeyHold`), jeder weitere Buchstabe verlängert das: ein Wort, das kein Feld fand, wechselt kein Werkzeug; der Hinweis sagt dann „Kein Feld offen – Buchstaben wechseln gerade kein Werkzeug. Esc gibt sie frei.“ Esc, Tab oder ein Druck außerhalb der Seite geben sie sofort frei.
- Einzeltasten sind pro Gerät abschaltbar (WCAG 2.1.4, `localStorage` `pdf-editor.singleKeyShortcuts` als `SingleKeySetting` in `src/ui/shortcutPreference.ts`, Fehler → gilt bis zum Neuladen und der Dialog sagt das; andere Tabs folgen über das `storage`-Ereignis). Aus heißt: keine Buchstaben-Werkzeuge, kein „?“, keine `kbd` und kein `aria-keyshortcuts` an den Werkzeugen. Strg-Kürzel, Enter, Esc, Entf und Pfeile bleiben immer an.
- Enter setzt mit aktivem Werkzeug (Ausfüllen, Kommentieren, Formen, Markieren, Symbol, Stempel, Schwärzen, bereite Unterschrift) das Objekt in die Mitte des sichtbaren Teils der Seite, ausgewählt und fokussiert (Textfeld: Cursor im Feld, Kommentar: Notiz offen). Gilt, wenn der Fokus auf der Seite (bei aktivem Werkzeug fokussierbar, `aria-description`), einem Objekt ohne eigene Bedienelemente oder dem aktiven Werkzeugknopf liegt; nie in Eingabefeldern. Ein Befehl, rückgängig zu machen. Leertaste am aktiven Werkzeugknopf schaltet es weiterhin aus.
- Taste E öffnet „Text ändern“ mit dem Fokus auf dem ersten Absatz der gezeigten Seite (nicht erst durch die Leiste); per Klick bleibt der Fokus am Knopf (T25.5).
- In „Text ändern“ gelten dieselben Kürzel; Esc verlässt den Absatz (er wird geprüft), ein zweites Esc beendet den Modus. Strg+F, ein Werkzeug oder der Leistenknopf beenden ihn ebenso über „Text ändern beenden“ (erst prüfen, offene Änderungen erfragen).
- Kürzel-Übersicht („Tastenkürzel“, `ShortcutsDialog`): Taste „?“ und „Tastenkürzel …“ im Datei-Menü; Tabelle aus `SHORTCUT_GROUPS` in `src/ui/shortcuts.ts` (Werkzeuge aus `tools.ts`, keine zweite Liste), Schalter „Einzeltasten-Kürzel“ oben, Fokus startet am Schalter und geht beim Schließen zurück. „Schließen“ steht rechts neben dem Titel; Titel, Einleitung und Schalter bleiben stehen, nur die Tabellen scrollen (T23.7). Tasten rechtsbündig in einer 8-rem-Spalte direkt vor ihrer Wirkung (12 px Abstand statt einer breiten Lücke).

### Ton der Texte
- Deutsch, Du-Form, Alltagssprache; Knöpfe nennen ihre Handlung („Jetzt endgültig schwärzen“, „PDF herunterladen“, „Folie wieder auflegen“).
- Ein Kernsatz, Details aufklappbar. Grenzen ehrlich mit Grund und Ausweg („Der Text ist 2 Zeilen zu lang für den Platz darunter.“). Fachbegriffe übersetzt („Ohne Qualitätsverlust verkleinern“ statt „Struktur optimieren“/„Verlustfrei“, „fest in die Seite übernommen“ statt „eingebrannt“/„Teil des Seitenbilds“, „Text erkennen“ statt OCR – der Begriff steht nur im Tooltip). Fehler beim Öffnen nennen eine Ursache (leer, kein PDF, beschädigt; `src/core/pdf/openFailure.ts`), „Der bisherige Stand bleibt geöffnet“ nur, wenn einer offen ist. Leere Suche: „Nichts gefunden.“, bei Seiten ohne lesbaren Text mit Hinweis auf „Text erkennen“ (T24.6). Keine erfundenen Zahlen, Zitate oder Versprechen. Strings ganz lassen (spätere Übersetzungsschicht).

## Do's and Don'ts

### Do:
- **Do** neue Farben nur als Token in `src/ui/tokens.css` anlegen und das dunkle Schema dort mitpflegen; Kontrast in `tests/ui/contrast.test.ts` ergänzen.
- **Do** genau eine gefüllte Türkis-Hauptaktion pro Bildschirm verwenden (`--acc-btn`).
- **Do** Bearbeitungen auf der Seite mit der feinen Folienkante (`--on-page-foil-edge`, 1 px) kennzeichnen und bearbeitete Seiten mit dem Folienblatt (`--foil-sheet-edge`, `--on-page-foil-tone`) – nur im Editor, nie im Export.
- **Do** gesperrte Aktionen mit `aria-disabled` und einem Grund-Satz zeigen (`LockableButton`, `lockReason`), statt sie stumm `disabled` zu setzen.
- **Do** Dauer und Easing nur aus `--dur-short` / `--dur` / `--dur-long` und `--ease` nehmen.
- **Do** Trefferflächen ≥ 44 px und UI-Text ≥ 12 px halten.
- **Do** neue Icons in `Icon.tsx` im selben Strich (24er-Raster, 1,75, rund) zeichnen.

### Don't:
- **Don't** Rot für Grenzen mit Ausweg, Hinweise oder Dekoration verwenden – Rot ist endgültig oder ein Fehler.
- **Don't** die PDF-Seite im dunklen Schema einfärben.
- **Don't** Emoji oder Unicode-Zeichen als Icons einsetzen.
- **Don't** Werkzeuge wieder als gleichrangige Knopfreihe in die Leiste holen; seltene Werkzeuge gehören in „Mehr“ (mit Kürzel).
- **Don't** Schatten auf Flächen im Raster legen; Schatten heißt „schwebt darüber“.
- **Don't** Lila oder andere Fremdakzente aus der alten Oberfläche zurückbringen.
