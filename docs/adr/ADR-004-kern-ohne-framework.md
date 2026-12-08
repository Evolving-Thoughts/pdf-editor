# ADR-004: Der Kern kommt ohne Framework aus

Status: angenommen, nachgetragen am 2026-12-08 (zitiert in den Kopfzeilen von rund 30 Dateien unter `src/core/`).

Alles unter `src/core/` ist ohne React geschrieben und importiert nichts aus `src/ui/`. Zustand mit Ablauf (Dokument-Sitzung, Ansichten, Export, Folie abheben) liegt dort als Objekt mit ausdrücklichem Zustand und `subscribe`, die Oberfläche abonniert ihn nur. Zugriffe auf Browser und PDF.js gehen über schmale Zugänge, die Tests durch Ersatz austauschen. So lässt sich die Logik mit Vitest prüfen, ohne Komponenten zu rendern. Die Alternative, Ablauf in React-Hooks und Komponenten zu halten, hätte jeden Test an den Browser gebunden.
