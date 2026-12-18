# ADR-006: Entwürfe in Text ändern liegen außerhalb des Befehlsstapels

Status: angenommen (2026-12-08, T29). Ergänzt ADR-002.

Solange ein Absatz in Text ändern umgeschrieben wird, merkt sich die Text-ändern-Sitzung jeden Schritt in einem eigenen Entwurfsverlauf. Erst das Übernehmen eines geprüften Entwurfs ist ein Befehl auf dem Stapel (ADR-002). Ein halb getippter Absatz ist keine Änderung am Dokument: Läge jeder Tippschritt auf dem Befehlsstapel, wäre der Stapel voller Tippschritte, und das Dokument gälte als verändert, bevor ein Entwurf geprüft ist.

## Folgen

- Es gibt zwei Verläufe. Was „Rückgängig“ gerade meint (Entwurfsschritt oder Befehl), entscheidet allein die Text-ändern-Sitzung. Die Oberfläche fragt sie und setzt nichts aus Einzelflags zusammen (zuvor `historyStep` in `App.tsx`, einmal falsch, repariert in f9f4619).
- Verlässt der Nutzer Text ändern mit offenen Entwürfen, fragt die Sitzung vorher, ob sie verworfen werden.
- Offene Entwürfe werden trotzdem gespeichert, neben dem Dokument und nicht als Änderung an ihm (`sourceDrafts` im versiegelten Entwurf, 2026-12-18): Ein Tab, den das Handy wegräumt, verliert sie sonst. Beim nächsten Öffnen von Text ändern auf diesem Dokument kommen sie als offene Entwürfe zurück; bis dahin nennt der Export-Dialog sie wie offene. Wer beim Verlassen „verwerfen“ wählt, speichert sie nicht mehr mit.
