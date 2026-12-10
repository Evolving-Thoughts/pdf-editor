# ADR-002: Jede Änderung am Dokument geht über den Befehlsstapel

Status: angenommen, nachgetragen am 2026-12-08 (seit dem MVP, zitiert in `src/core/commands.ts` und `src/core/editorStore.ts`).

Jede Änderung an Folie oder Dokument ist genau ein Befehl auf einem Stapel mit unbegrenztem Rückgängig und Wiederholen. Eine Aktion des Nutzers ergibt einen Befehl und damit einen Rückgängig-Schritt, auch wenn sie mehrere Dinge ändert (etwa eine Gruppe verschieben). Module im Kern berechnen das Ergebnis, der Aufrufer schickt es als einen Befehl ab. Die Alternative, Zustand direkt zu ändern und Rückgängig pro Funktion zu bauen, führt zu Lücken: Was nicht über den Stapel geht, lässt sich nicht zurücknehmen. Ausgenommen sind Entwürfe in Text ändern (ADR-006).
