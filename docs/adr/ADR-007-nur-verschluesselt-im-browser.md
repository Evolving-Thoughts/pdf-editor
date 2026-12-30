# ADR-007: Im Browser liegt Inhalt nur verschlüsselt, mit einem Schlüssel aus dem Passkey

Status: angenommen (2026-12-17, T39.1). Entscheidung des Nutzers.

Bis T39 lagen „Zuletzt bearbeitet“ und die gemerkte Unterschrift im Klartext in IndexedDB. Wer das Gerätekonto nutzt, konnte Steuerbescheide und Unterschriften lesen. Jetzt liegt alles, was Inhalt ist, nur versiegelt im Tresor (`src/core/vault/`); ohne Tresor speichert die App nichts.

- **Schlüssel aus einem Passkey (WebAuthn-PRF).** Ein Passkey geht selten verloren, weil Google, Apple, Microsoft und Passwortmanager ihn synchronisieren, und es gibt kein zusätzliches Pflichtpasswort. Ein Passwort (PBKDF2 aus WebCrypto, keine WASM-Bibliothek, damit es auch offline ohne zusätzlichen Download geht) nur, wo der Browser aus einem Passkey keinen Schlüssel machen kann oder der Passkey beim Einrichten nicht zustande kommt: Hängt der Dialog des Geräts oder wird er abgelehnt, bietet der Einrichten-Dialog „Stattdessen ein Passwort nehmen“ an. Ein Tresor hat genau einen Weg; ein Passwort als zweiter Rückfall neben dem Passkey wurde nicht gebaut, weil es wieder ein Passwort wäre, das man verlieren kann.
- **Kein Server.** Die WebAuthn-Challenge wird nicht geprüft: Der Passkey schützt keine Anmeldung, er gibt nur nach Fingerabdruck, Gesicht oder PIN das Geheimnis für den Schlüssel heraus.
- **Der Schlüssel lebt nur im Tab** und ist nicht exportierbar. Nach dem Neuladen ist der Tresor gesperrt, die App aber sofort nutzbar.
- **Verlust ist hinnehmbar**, Klartext nicht: Geht der Passkey verloren, löscht „Tresor zurücksetzen“ alles, und man gibt seine Angaben neu ein.
- **Eingerichtet wird auf Anfrage, nicht erzwungen.** Gefragt wird erst, wenn etwas gemerkt werden soll: „Jetzt speichern“, „Auf diesem Gerät merken“ bei der Unterschrift, „Eigene Angaben“ und „Zuletzt bearbeitet“ im Dateimenü. Die Startseite und ein unverändertes Dokument sprechen nicht vom Tresor, solange es keinen gibt; nach der ersten Änderung sagt die Speicherzeile „Nicht gespeichert“ mit „Jetzt speichern“. Ausnahme: Liegen Altdaten im Klartext, nennt die Startseite sie. Ein Nein ist eine Wahl und keine Fehlermeldung. Ein Dialog beim Öffnen jedes PDFs hätte die Arbeit unterbrochen.

## Folgen

- Jeder neue dauerhafte Speicher geht über den Tresor (`items.ts` für kleine Einträge). Unverschlüsselt bleiben nur Bedien-Einstellungen ohne Inhalt (Liste in `docs/unumkehrbare-aktionen.md`, Punkt 4).
- Ein Passkey braucht einen Hostnamen: Unter einer IP-Adresse (`http://127.0.0.1`) gibt es keinen Passkey, dort bleibt nur das Passwort. Die Smokes rufen den Dev-Server deshalb als `localhost` auf.
- Speichern ist asynchron verschlüsselt; eine IndexedDB-Transaktion endet am ersten `await`. Deshalb wird erst gelesen, was schon liegt, dann versiegelt und dann in einer Transaktion geschrieben.
- Mehrere Tabs teilen eine Datenbank. Einrichten, Zurücksetzen und der Umzug der Altdaten prüfen deshalb im schreibenden Schritt selbst, was liegt (Review Codex 1–3, 5–7): Einrichten nur ohne Tresor, Zurücksetzen nur den Tresor, nach dem gefragt wurde, der Umzug schreibt nie über einen Tresor-Eintrag und löscht Klartext nur, wenn er noch so ist, wie er umgezogen wurde. Was dabei nicht passt, bleibt und wird genannt statt überschrieben.
