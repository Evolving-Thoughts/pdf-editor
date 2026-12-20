# ADR-009: Verdrahtung im Kern, ausdrücklicher Zustand, eine Regel statt Kopien

Status: angenommen (2026-12-08, T29; ergänzt T32 bis T34). Übernommen aus den Ticket-Dokus T29 bis T34, die danach entfernt wurden.

Die Verdrahtung, die früher in `App.tsx` und großen Komponenten steckte und nur die Browser-Smokes prüften, liegt in Modulen unter `src/core/` (ADR-004). Die Oberfläche übersetzt DOM-Ereignisse in Eingaben und zeigt Zustand.

- **Kein neuer Test-Stack.** Kein jsdom, keine Testing Library. Kernmodule laufen ohne React und werden über ersetzbare Zugänge (gespielter Seitentext, Worker, Maße, Sperren) mit Vitest getestet; die Smokes bleiben.
- **Ausdrücklicher Zustand.** Module mit Abläufen über Zeit bekommen einen Zustandstyp (Union mit `kind`) statt verstreuter Flags (Skill `implicit-state-machines`). Vorbilder: `exportFlow.ts`, `documentSession.ts`, `foilLift.ts`, `draftClaims.ts`.
- **Eine Regel statt Kopien.** Wo zwei Stellen dasselbe verschieden beantworteten, gilt eine Regel; jede sichtbare Änderung dadurch wurde einzeln entschieden (unten).
- **Drei Rechteck-Typen mit Markenfeld** (`src/core/rects.ts`): `PageRect` (Seitenpunkte, y nach oben), `PageTextRect` (Textpunkte, y nach unten, wie PDF.js den Text liefert; Entscheidung des Nutzers) und `ScreenRect`. Die Geometrie-Typen der Schwärzen-Engine bleiben absichtlich doppelt (ADR-005).
- **Die Auswahl bleibt in App** (T32.3): Ihre Übergänge sind rein im Kern (`selectionAfter`), App übernimmt Ergebnisse nur an einer Stelle (`settle`). Ein eigener Store brächte kaum Zeilen weniger, aber einen weiteren Abonnement-Weg.

## Bewusst gewähltes Verhalten

- **V1** Einzelobjekte ziehen erst ab 3 px; ein Klick mit Zittern verschiebt nichts und legt keinen Schritt an. Pfeiltasten 1 Punkt, mit Shift 10.
- **V2** Schwärzungen tragen ihre Herkunft: Aus Textauswahl oder Suche bleiben sie auf ihrer Seite, auch beim Ziehen über den Rand; von Hand gesetzte wechseln die Seite; eine Gruppe wechselt nur, wenn alle Mitglieder dürfen.
- **V3** „Auf Seite verschieben“ für von Hand gesetzte Bereiche auch am Handy.
- **V4** Die Bild-Leiste ist die gemeinsame schwebende Leiste: am Handy als Blatt über der Tab-Leiste, am Desktop dem Drehgriff ausweichend.
- **V5** Der Fokus nach einer Aktion folgt einer Regel (`focusGoalOf`), wartet, bis das Ziel gezeigt ist, und scrollt nie.
- **V6** Beenden von „Text ändern“ bricht Analyse, Fragment-Prüfung und Glyphensuche ab; die Analyse einer Seite bleibt im gemeinsamen Zwischenspeicher für das nächste Öffnen.
- **E1** Datei öffnen während „Text ändern“ mit offenen Entwürfen fragt „Verwerfen“/„Abbrechen“; Abbrechen lässt alles, wie es war.
- **E2** „Zuletzt bearbeitet“ / „Recent PDFs“ statt „Entwürfe“.
- **E3** Gedrehte Formen, Striche und Kommentar-Nadeln sperren Seitenzahlen über ihre Fläche.
- **E4** Tippen außerhalb des Dokuments (z. B. in der Suche) lässt „Gespeichert“ stehen; „Nur ganze Wörter“ umschalten springt zum ersten Treffer.
- Scheitert der Aufbau der Seiten, bleibt die Seitenfläche leer wie während des Aufbaus, damit keine veralteten Seiten bearbeitbar wirken.
- Ein Bild, das bei abgehobener Folie ankommt, legt die Folie wieder auf und wird gesetzt (Vorgabe des Nutzers, `imageArrival`).
