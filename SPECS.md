# SPECS.md — Spinnenland

## 1. Ziel & Leitplanken
- **Ziel:** Kleines, spielbares Voxel-/Bau-Spiel im Browser für 5-Jährige, entwickelt mit Google Antigravity (`agy`).
- **Kein Schaden / kein Tod:** Keine HP, kein Game-Over, kein Frust-Reset.
- **Keine Text-Menüs:** Bedienung über Icons, Farbkacheln und visuelle Zustände (Ghost, Badges).
- **Kein Mod-System:** Fester, reduzierter Funktionsumfang.
- **Netzwerk:** Lokales LAN-Multiplayer mit einem Host-Gerät, Raum-Code/QR-Code und Save-Export am Ende.

## 2. Architektur & Plattformen
- **Client (Browser, WebGL/Three.js + TypeScript):**
  - Läuft auf Desktop, Android und iPhone/iPad.
  - Auslieferung wahlweise über GitHub Pages (Einzelspieler / direkter Browser-Start) oder direkt über den lokalen Webserver des LAN-Hosts (Multiplayer).
  - Spielerfigur: ca. 1,2 Blockhöhen, sichtbar im Default, halbtransparentes Ausblenden bei blockierter Sichtlinie.
  - Figuren blockieren **keinen** Bauplatz.
- **Host (lokaler Begleitprozess):**
  - Zielplattformen für Hosting: Linux, macOS, Windows (einzelnes Node.js- oder Go-Binary mit HTTP + WebSocket + LAN-IP/QR-Code).
  - Der Host stellt über seinen eingebauten lokalen HTTP-Webserver den gebauten Browser-Client direkt im LAN bereit und teilt die Beitritts-URL (LAN-IP, Port, Raum-Code) als Link und QR-Code.
  - Mitspieler (Desktop, Android, iPhone/iPad) öffnen diesen Link bzw. QR-Code direkt vom lokalen Host, sodass HTTP und WebSocket über dieselbe lokale Origin laufen (keine Mixed-Content-Blockade wie bei `https://` → `ws://`).
  - **iOS/iPhone ist strikt nur Client** (kein verlässlicher LAN-Host).
  - Autoritative Server-Ticks (z. B. 10–20 Hz): „wer zuerst am Server ankommt, gewinnt“ bei Konflikten.
  - **Reconnect:** Disconnectete Spielerfigur bleibt bis zum Reconnect eingefroren (optionales Aufräumen nur nach explizitem Host-Eingriff/Session-Ende).

## 3. Steuerung & Modi
- **Umschaltbar:** 1-Button-Modus (Standard für 5-Jährige) und Mehrbutton-Modus.
- **Automatik-Fallback:** Bei erkannter nicht funktionierender Bedienung (z. B. wiederholt blockierte Ziele/Inaktivität) Wechsel in den Einfach-Modus.
- **Kamera:** Umschaltbar zwischen Follow-Cam (mit Reset) und freier Kamera.
- **Click-to-Move:**
  - Klick startet Bewegung bis Hindernis.
  - 1-Block-Hürde: automatisches Hochsteigen/Springen.
  - Schlucht (Kante): Stopp am Rand; **Doppelklick** löst Sprung aus.
  - Leiter: Klettern nach oben.
  - **Im Sprung:** Klicks haben keinen Effekt.
- **1-Button-Interaktion & Abbauen:**
  - Default: Interaktion (z. B. Tür, Tier).
  - Ohne Interaktion: Abbauen durch Halten.
  - Ein klares Modus-Symbol neben der Icon-Leiste zeigt an, ob bei Objekten mit beiden Optionen interagiert oder abgebaut wird (kein Konflikt mit Long-Press/Doppelklick).
- **Platzieren (1-Button-Ablauf):**
  - Gegenstand klicken → Platz klicken (im definierten Radius) → platzieren.
  - Belegte Plätze werden abgelehnt und als roter Ghost dargestellt.
  - **Pillar-Kollision:** Bei „Block unter Figur“ nur auf einen freien Slot direkt unter den Füßen anheben und Figur nach oben schieben, sonst ablehnen.

## 4. Welt, Ressourcen & Crafting
- **Block-/Rohstofftypen (reduziert):** Luft, Gras, Erde, Sand, Stein, Wasser, Gummibaum (liefert Gummi), Bäume allgemein (liefern Holz), Leiter.
- **Crafting:** Inventar-gestützte Rezept-Vorschläge (nur gültige Kacheln aktiv), Auto-Tool-Auswahl je nach Anwendung.
- **Ballons:**
  - Gummi-Ballon: Basis-Auftrieb/Traglast.
  - Seide-Ballon: höhere Traglast/leichter.
  - **Keine Geysire** im Scope.

## 5. Spinnen & Begrenzungen
- **Persönliche Spinne:** Jeder Spieler darf maximal **1** persönlich trainierte Spinne besitzen.
- **Welt-/Netz-Spinnen:** Nicht spielergebunden; sitzen im Netz und werfen periodisch Seidenbälle ab.
- **Seidenball-Limit:** Harte Obergrenze für Seidenbälle in der Nähe einer Spinne (Radius + Max-Anzahl), damit kein Spam/Overdraw entsteht; überschüssige Bälle werden nicht erzeugt bzw. älteste recycelt.

## 6. Speicher- & Ladeformat (`spinnenland-save`)
- **Format:** JSON (`.spinnenland.json`) mit `version`-Feld und Palette-Mapping für Chunk-RLE-Daten.
- **Inhalt:** Welt-Seed, Chunk-Größe, Palette, RLE-Chunks, Spieler-Looks & Positionen, persönliche/Welt-Spinnen, Ballons.
- **Host-Save-Verhalten:**
  - Periodisches Autosave in Temp-Datei.
  - Sauberes Ende schreibt finalen Snapshot und räumt Temp-Datei auf.
  - Absturz-Erkennung beim Neustart bietet Wiederherstellung des neueren Autosaves an.

## 7. Offene Punkte / Nicht-Ziele für v1
- Konkrete Zahlenwerte für Radius-Limits (Platzierung, Seidenball-Nähe, Cooldown) im ersten `agy`-Spike festlegen.
- Keine Mods, keine Text-Menüs, keine Schadens-/Kampfmechanik, keine Geysire.
