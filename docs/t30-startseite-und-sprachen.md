# T30: Startseite auf breiten Bildschirmen, Deutsch und Englisch

Stand 2026-12-08. Wunsch des Nutzers, umgesetzt nach T29 auf demselben Zweig.

## T30.1 Startseite auf breiten Bildschirmen

**Warum:** Auf breiten Bildschirmen (ab etwa 1440 px) standen die Ablagefläche „PDF hierher ziehen“ und „Zuletzt bearbeitet“ als schmaler Streifen am rechten Rand, weit weg vom Text. In der Mitte blieb eine große leere Fläche.

**Was:**
- Ab 1440 px stehen beide Spalten als eine zentrierte Gruppe mit Maximalbreite nebeneinander (Text bis 720 px, Öffnen-Spalte 520–600 px).
- Die Öffnen-Spalte wird eine Karte mit Rahmen, `--radius-lg` und `--shadow-1`.
- Die Ablagefläche wird höher (340 px, leer mindestens 380 px).
- Ab 2200 px werden Spalten, Überschrift und Ablagefläche noch etwas größer.
- Unter 1440 px (1180, 900, Handy) bleibt alles wie vorher.

**Fertig, wenn:** Screenshots bei 1280, 1440, 1920 und 2560 px und auf dem Handy zeigen: Bei 1280 px und auf dem Handy sieht es aus wie vorher, ab 1440 px stehen die Inhalte zentriert beieinander, und nichts läuft waagrecht über.

## T30.2 Deutsch und Englisch für die ganze App

**Warum:** Die App soll auch für Menschen nutzbar sein, die kein Deutsch lesen.

**Entscheidungen:**
- Die erste Sprache kommt aus dem Browser: `de*` ergibt Deutsch, alles andere Englisch.
- Ein Umschalter DE/EN in der Kopfzeile oder Hilfe speichert die Wahl in localStorage. `<html lang>` folgt der Sprache.
- Keine neue Abhängigkeit. Ein typisiertes Wörterbuch hat Deutsch als Referenz, und TypeScript meldet fehlende Schlüssel.
- Texte aus Kernmodulen (Rückgängig-Namen, Sperrgründe, Prüfmeldungen, Dialogtexte) werden Schlüssel mit Parametern (ADR-004). Der Kern liefert keine fertigen Sätze.
- Exportname: EN `-redacted`/`-edited`, DE `-geschwärzt`/`-bearbeitet`.
- Übersetzt werden auch Hilfe, Tooltips, Ansagen für Bildschirmleser, Fehler, Startseite sowie Titel und Beschreibung in `index.html`.
- Englisch kurz und ruhig, mit denselben Begriffen wie in CONTEXT.md. Dort steht zu jedem Begriff die englische Entsprechung.

**Tests:**
- Ein Test prüft, dass DE und EN dieselben Schlüssel haben.
- Ein Smoke schaltet auf EN und prüft Startseite, Leiste und einen Dialog.
- Die bestehenden Smokes bleiben deutsch.
