# SPECS.md — Spinnenland

## 1. Ziel & Leitplanken
- **Ziel:** Kleines, spielbares Voxel-/Bau-Spiel im Browser für 5-Jährige, entwickelt mit Google Antigravity (`agy`).
- **Kein Schaden / kein Tod:** Keine HP, kein Game-Over, kein Frust-Reset.
- **Keine Text-Menüs:** Bedienung über Icons, Farbkacheln und visuelle Zustände (Ghost, Badges).
- **Mouse-Over-Tooltips:** Alle Schaltflächen, Kacheln und Symbole zeigen beim Überfahren mit der Maus erklärende Tooltips (für Desktop/Eltern, ohne Text-Menüs einzuführen).
- **Kein Mod-System:** Fester, reduzierter Funktionsumfang.
- **Netzwerk:** Lokales LAN-Multiplayer mit einem Host-Gerät, Raum-Code/QR-Code und Save-Export am Ende.

## 2. Architektur & Plattformen
- **Client (Browser, WebGL/Three.js + TypeScript):**
  - Läuft auf Desktop, Android und iPhone/iPad.
  - Auslieferung wahlweise über GitHub Pages (Einzelspieler / direkter Browser-Start) oder direkt über den lokalen Webserver des LAN-Hosts (Multiplayer).
  - Spielerfigur: ca. 1,2 Blockhöhen, sichtbar im Default, halbtransparentes Ausblenden bei blockierter Sichtlinie.
  - **Höhlen-/Sichtlinien-Cutaway:** Blöcke zwischen Kamera und Figur (z. B. Höhlendächer/-wände) werden halbtransparent und für Klicks durchlässig dargestellt.
  - Figuren blockieren **keinen** Bauplatz.
  - Inkrementelles Chunk-Meshing (baut bei Änderungen gezielt nur betroffene Chunks inkl. Nachbarrand neu).
- **Host (lokaler Begleitprozess):**
  - Zielplattformen für Hosting: Linux, macOS, Windows (aktuell gebündeltes Node.js-Skript `host/dist/server.mjs` mit HTTP + WebSocket + LAN-IP/QR-Code; perspektivisch einzelnes Node.js- oder Go-Binary).
  - Der Host stellt über seinen eingebauten lokalen HTTP-Webserver den gebauten Browser-Client direkt im LAN bereit und teilt die Beitritts-URL (LAN-IP, Port, Raum-Code) als Link sowie als Terminal- und SVG-QR-Code.
  - Mitspieler (Desktop, Android, iPhone/iPad) öffnen diesen Link bzw. QR-Code direkt vom lokalen Host, sodass HTTP und WebSocket über dieselbe lokale Origin laufen (keine Mixed-Content-Blockade wie bei `https://` → `ws://`).
  - **iOS/iPhone ist strikt nur Client** (kein verlässlicher LAN-Host).
  - Autoritative Server-Ticks (`15 Hz`): „wer zuerst am Server ankommt, gewinnt“ bei Konflikten.
  - **Reconnect:** Disconnectete Spielerfigur bleibt bis zum Reconnect eingefroren (optionales Aufräumen nur nach explizitem Host-Eingriff/Session-Ende).

## 3. Steuerung & Modi
- **Grundprinzip:** Alle Aktionen sind direkt mit Single-Click/Hold möglich (kein extra Modus-Umschalter nötig).
- **Desktop vs. Mobil:**
  - Auf Desktop schaltet das Modus-Symbol oben links den **Luanti-Blick-Modus** (Pointer Lock / Mouse-Look mit Fadenkreuz) ein/aus; `Esc` beendet den Modus und gibt den Zeiger zurück.
  - Zusätzliche Touch-Steuerkreuze/Aktionsbuttons werden **nur auf mobilen Touch-Geräten** angezeigt (inkl. Automatik-Fallback in den Einfach-Modus bei wiederholt blockierten Aktionen oder Inaktivität).
- **Tastatur & Maus:**
  - `W`/`S` (bzw. `↑`/`↓`) gehen vorwärts/rückwärts entlang der **aktuellen Orientierung der Figur**; `A`/`D` (bzw. `←`/`→`) gehen weiche **Links-/Rechts-Kurven** (mit sanftem Wall-Sliding, kein Raster-Zwang). `S`/`↓` läuft rückwärts, ohne Figur oder Kamera umzudrehen.
  - Rechte Maustaste wird abgefangen (kein Browser-Kontextmenü).
  - **Mausrad** (sowie `+`/`-`) zoomt die Kamera direkt; `1–9` wählen Hotbar-Slots, `0`/`` ` ``/`Esc` kehren zum Zeiger zurück, `[`/`]` wechseln durchs Inventar.
- **Kamera:** Umschaltbar zwischen Follow-Cam (schwenkt beim Laufen sanft schräg oben hinter die Figur, mit Reset) und freier Kamera.
- **Click-to-Move:**
  - Klick auf nicht-interagierbare Blöcke oder weiter entfernte Stellen startet Bewegung bis Hindernis.
  - 1-Block-Hürde: automatisches Hochsteigen/Springen.
  - Schlucht (Kante): Stopp am Rand; **Doppelklick** löst Sprung aus.
  - Leiter: Klettern **nach oben und unten** (inkl. Einstieg von oben in eine Leiter unter den Füßen).
  - **Im Sprung:** Klicks haben keinen Effekt (ausgenommen im Wasser/Ballon).
- **Interaktion vs. Abbauen (vereinheitlicht über Klick vs. Halten):**
  - **Kurzer Klick** auf interagierbare Objekte/Entities (Spinne, Ballon, Seidenball, Gummibaum, Leiter in Reichweite) → Interaktion.
  - **Halten** (`450 ms` mit radialem Fortschrittsring) auf beliebige Blöcke oder platzierte Ballons → Abbauen bzw. Ballon einsammeln.
  - Kein separater Interagieren/Abbauen-Umschalter mehr nötig; Auto-Tool-Badge zeigt automatisch das passende Werkzeug.
- **Platzieren (1-Button-Ablauf):**
  - Gegenstand klicken → Platz klicken (im definierten Radius) → platzieren.
  - Einheitliche Zielberechnung für Ghost-Vorschau und Klick-Platzierung (kein Umleiten angrenzender Blöcke unter die Figur).
  - Belegte Plätze werden abgelehnt und als roter Ghost dargestellt.
  - **Pillar-Kollision:** Bei „Block exakt im eigenen Fuß-Voxel“ nur bei freier Kopffreiheit direkt unter den Füßen anheben und Figur nach oben schieben, sonst ablehnen.
  - **Treppen & Leitern nach unten bauen:** Automatisches Kanten-Runtersnappen (`feetY - 1`) sowie expliziter Abwärtsbau-Umschalter (`↘`) neben dem Aktionsmodus.
- **Einfaches Planschen & Waten (kein Tauchmodus):**
  - Kein Unterwasser-Overlay, kein Tauch-Modus und keine separaten Hoch/Tauchen-Buttons (`swim-pad`).
  - Klick auf Wasser oder Laufen mit `WASD` watet ganz normal durch flache Gräben (sanfte Wategeschwindigkeit `WADE_SPEED = 3.2`, leichtes Plätschern beim Einstieg).
  - In tieferen Becken (`2+` Blöcke) treibt die Figur ruhig an der Wasseroberfläche und steigt mühelos auf `1` Block höheres trockenes Ufer aus.
  - Doppelklick / `Space` im Wasser macht einen normalen fröhlichen Hüpfer ans Ufer; kein Ertrinken, kein Fallschaden.
- **3D-Ballonflug:**
  - Smooth geglättete 60-FPS-Geschwindigkeitsphysik mit gleichzeitigem horizontalen und vertikalen Fliegen (kein Aussteigen durch `WASD`); die **Körperausrichtung bleibt beim Fliegen fix** (reine Bewegungsrichtung).
  - Hoch-/Runtersteigen und Landen funktionieren immer; für **horizontale Bewegung in der Luft** braucht die Figur einen von der eigenen Spinne gewebten **Seiden-Fächer** (`silk_fan`, `1× Seide`). Ohne Fächer sind die horizontalen Pfeile ausgegraut und das Spinnen-Icon pulsiert als Hinweis.
  - Statt mit den Beinen zu zappeln, bleiben die Beine ruhig und die Figur fächert mit den Armen und dem 3D-Seiden-Fächer in der Luft.
  - Im Ballon erscheinen ruhige, per Pointer-Capture gehaltene kamera-relative Pfeil-Icons nahe der Figur (horizontal, höher, tiefer/landen, absteigen), zusätzlich Tastatur (`WASD`/Pfeile, `E`/`Space` hoch, `Q`/`Shift` runter).
  - Sanftes automatisches Landen/Absteigen bei Bodenkontakt.
- **HUD-Komfort & Feedback:**
  - Prozedurales Web-Audio mit Stummschalt-Icon.
  - **Miniatur-Figur-Customizer:** Das Design-Icon zeigt die eigene aktuelle Figur in klein; beim Klicken klappt ein Icon-Panel auf mit **sprechenden Kategorie-Symbolen** (T-Shirt, Hose, Gesicht — auch ohne Lesen sofort verständlich) für Pulloverfarbe, Hut-/Hosenfarbe, Hautton, Hut-Stil (`cap`, `crown`, `beanie`, `ears`, `none`) und Gesicht (`smile`, `glasses`, `blush`, `star`).
  - Spinnen-Icon mit `0/1` (vor Adoption) bzw. farbigem Evolutions-Punkt (nach Adoption) zum Öffnen des Spinnen-Panels.
  - **Mouse-Over-Tooltips** für alle Schaltflächen, Hotbar-Kacheln, Crafting-Rezepte, Werkzeuge, Customizer-Optionen, Spinnen-Befehle und Steuerpfeile (nur für Mauszeiger, ohne Text-Menüs).

## 4. Welt, Ressourcen & Crafting
- **Block-/Rohstofftypen (reduziert):** Luft, Gras, Erde, Sand, Stein, Wasserquelle (`water`), fließendes Wasser (`water_flow`), Gummibaum (liefert Gummi), Bäume allgemein (liefern Holz), Leiter.
- **Wasserphysik (Sprudelquellen-Modell):**
  - Wasser kommt **ausschließlich** aus animierten **Sprudelquellen** (`water`, max. `8`) — steingefasste Springbrunnen-Blöcke mit aufsprudelnder Wassersäule und bogenförmigen Tröpfchen.
  - Jede Sprudelquelle besitzt ein festes **Wasser-Budget** (`32` Blöcke, deterministische Gravity-First-BFS), sodass schmale gebaute Gräben/Kanäle weit und gleichmäßig gefüllt werden, während tiefe Gruben oder Höhlen niemals unkontrolliert überfluten.
  - Einströmendes Wasser fällt zuerst nach unten (und verbraucht dort sein Budget), bevor es sich ebenmäßig ausbreitet; Dämme lenken das Budget sofort um, das Entfernen der Quelle trocknet ihren Kanal sauber aus.
  - Einheitliche flache Kanaloberfläche (`0.78` Blockhöhe) ohne hässliche Stufenkanten; Sleep-on-Equilibrium (0 CPU im Ruhezustand).
- **Starterwelt (`48×48×24`, `3×3` Chunks):** Deterministischer Seed-Generator mit zentraler Bauwiese, 1-Block-Terrasse, Mini-Schlucht, Aussichtsklippe mit Leiter, begehbarer Starter-Höhle, **Sprudelquellen-Becken mit sandigem Starter-Kanal** und Plansch-Pfütze (östlich der Wiese), Holz-/Gummibäumen und 3 Welt-Spinnen.
- **Crafting:** Inventar-gestützte Rezept-Vorschläge (nur gültige Kacheln aktiv; nicht verfügbare Kacheln gedimmt, aber für Tooltips hoverbar), Auto-Tool-Auswahl je nach Anwendung.
- **Ballons:**
  - Gummi-Ballon: Basis-Auftrieb/Traglast/Fluggeschwindigkeit.
  - Seide-Ballon: höherer Auftrieb, höhere Maximalhöhe & schnellere Fluggeschwindigkeit.
  - **Keine Geysire** im Scope.

## 5. Spinnen & Begrenzungen
- **Persönliche Spinne (farbig wachsend: Lavendel → Türkis → Gold → Regenbogen):**
  - Jeder Spieler darf maximal **1** persönliche Spinne besitzen.
  - **Spielen & Streicheln** entwickelt die Spinne sichtbar weiter und wechselt ihre Farbe über 4 Stufen (auf Stufe 3 mit animiertem Regenbogen-Leuchten).
  - Klare, kompakte Optionen: **Folgen / Warten**, **Seiden-Fächer weben** (`1× Seide → Seiden-Fächer` ab Stufe 0, schaltet horizontale Luftsteuerung im Ballon frei), **Spinnen-Hüpfer** (Extra-Sprung ohne Fallschaden, ab Türkis) und **1× Seide → Seide-Ballon spinnen** (ab Gold).
  - **Mitfliegen am Seidenfaden:** Wenn die Spinne im Modus `Folgen` mit dem Ballon mitfliegt, wirft sie einen sichtbaren Seidenfaden zur Figur und hängt leicht pendelnd darunter.
- **Welt-/Netz-Spinnen:** Nicht spielergebunden; sitzen im Netz und werfen periodisch Seidenbälle ab.
- **Seidenball-Limit:** Harte Obergrenze für Seidenbälle in der Nähe einer Spinne (Radius + Max-Anzahl), damit kein Spam/Overdraw entsteht; überschüssige Bälle werden nicht erzeugt bzw. älteste recycelt.

## 6. Speicher- & Ladeformat (`spinnenland-save`)
- **Format:** JSON (`.spinnenland.json`) mit `format: "spinnenland-save"`, `version: 1` und Palette-Mapping für Chunk-RLE-Daten.
- **Inhalt:** Welt-Seed, Chunk-Größe, Palette, RLE-Chunks, optionales `waterLevels`-Mapping (abwärtskompatibel), Spieler-Looks & Positionen, persönliche/Welt-Spinnen, Seidenbälle, Ballons.
- **Host-Save-Verhalten:**
  - Periodisches Autosave in Temp-Datei (`.tmp`).
  - Sauberes Ende schreibt finalen Snapshot und räumt Temp-Datei auf.
  - Absturz-Erkennung beim Neustart bietet Wiederherstellung des neueren Autosaves an.

## 7. Festgelegte v1-Werte, Ausbaupunkte & Nicht-Ziele
- **Festgelegte v1-Konstanten (`shared/src/constants.ts`):**
  - Welt: `48×48×24` (`CHUNK_SIZE = 16`, `3×3` Chunks), `PLAYER_HEIGHT = 1.2`, Tick-Rate `15 Hz`.
  - Aktionsradien: Platzieren/Abbauen/Interagieren `4.5`, Seidenball-Einsammeln `1.2`.
  - Eingabe: Hold-to-Mine `450 ms`, Doppelklick-Fenster `350 ms`, Auto-Fallback nach `5` blockierten Aktionen in `15 s` oder `20 s` Inaktivität nach Fehlschlag.
  - Spinnen/Seide: max. `1` persönliche Spinne, Cooldown `8 s`, max. `5` Seidenbälle im Radius `6.0` (global `40`).
  - Wasser/Autosave: max. `8` Sprudelquellen (`water`), Budget `32` Blöcke pro Quelle, `WADE_SPEED = 3.2`, Autosave alle `15 s`.
- **Verbleibende Ausbaupunkte (nach v1):**
  - Eigenständiges Single-Executable-Binary für den LAN-Host (Node SEA / Go).
  - Ballon-Traglast als echte Transport-Mechanik für Blöcke/Objekte sowie Einsammeln/Abbauen platzierter Ballons im Abbau-Modus.
  - LAN-Save-Import und Crash-Recovery-Auswahl als Icons direkt im Browser-HUD.
  - Freie Kamera: echtes Panning weg von der Figur und 2-Finger-Pinch-Zoom auf Touchgeräten.
  - Praxistest auf Android & iPhone/iPad.
- **Nicht-Ziele:** Keine Mods, keine Text-Menüs, keine Schadens-/Kampfmechanik, keine Geysire.
