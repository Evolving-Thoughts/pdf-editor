# ADR-001: Der Export schreibt die Folie als echten PDF-Inhalt

Status: angenommen, nachgetragen am 2026-12-08 (die Entscheidung gilt seit dem MVP und wird in `src/core/pdf/exportPdf.ts` zitiert).

Beim Export werden Textfelder als auswählbare PDF-Textobjekte mit eingebetteter Schrift geschrieben, Zeichnungen und Formen als Vektorpfade, Bilder als Bildobjekte. Die Seite wird dafür nicht als Bild neu gezeichnet. So bleibt der Text der exportierten Datei markier-, durchsuch- und vorlesbar, die Datei bleibt klein und scharf. Die Alternative, jede bearbeitete Seite als Bild zu schreiben, wäre einfacher gewesen, hätte aber genau das verloren. Ausnahme ist der Rückfall aufs Bild beim Schwärzen (ADR-005).
