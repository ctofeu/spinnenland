# Spinnenland

Kleines, liebevolles Voxel-/Bau-Spiel im Browser für 5-Jährige — **ohne Schaden/Tod**, **ohne Text-Menüs**, **ohne Mods**, mit **Zero-Install Browser-P2P** (GitHub Pages + QR-Code) und optionalem **Offline-LAN-Host**.

Die vollständige Spezifikation befindet sich in [`SPECS.md`](SPECS.md).

## Direkt im Browser spielen

👉 **[https://ctofeu.github.io/spinnenland/](https://ctofeu.github.io/spinnenland/)**

1. **Alleine spielen:** Einfach öffnen und loslegen — keine Installation, kein Konto.
- **Browser-P2P-Multiplayer (`?p2p=<10-Zeichen>`):** Auf Gerät A oben rechts auf das **QR-Icon** klicken → Raum wird direkt im Browser geöffnet (10-stelliger Code). Gerät B scannt den QR-Code und spielt sofort mit (funktioniert auf Desktop, Android und iPad/iPhone; der Host-Tab bleibt dafür offen).

## Features

- **Kinderfreundliche Steuerung, Pfadfindung, Mobil-Gesten & 36 Sprachen (i18n):** 1-Click-Bewegung mit **lokaler A\*-Hindernis-Umgehung** (stoppt respektvoll vor geschlossenen Türen und Schluchten), Halten zum Abbauen/Einsammeln (`450 ms`), orientierungsbasierte Kurven-Steuerung (`WASD`/Pfeile), Luanti-Blick-Modus am Desktop, **Zwei-Finger-Pinch-Zoom & Drehen + automatisches Vollbild/PWA** auf Mobilgeräten, automatischer Wechsel auf den Zeiger bei ungültigem/rotem Ziel oder leerem Item sowie Mouse-Over-Tooltips in **allen 24 EU-Amtssprachen + 12 weiteren Weltsprachen** (automatisch nach Browsersprache, `?lang=` oder Sprachwahl im `ⓘ`-Modal, inkl. RTL für Arabisch).
- **Zufällige `112×112`-Welt (`7×7` Chunks):** Jedes neue Spiel startet mit einem Zufalls-Seed und gedrehten/variierenden Landmarks (Bauwiese, Mini-Schlucht, Aussichtsklippe mit Leiter, Starter-Höhle, 4-farbige Blumenbeete, schlanke Bäume mit **Setzlingen** `sapling` & nachwachsendem Gras). Konfigurierbar per URL (`?seed=`, `?size=3|5|7|9`, `?clouds=0|1`), CLI (`--seed`, `--size`, `--clouds`, `--no-clouds`) oder direkt im **`ⓘ`-Modal**.
- **Optionale driftende Wolken:** Luftige weiße Wolkeninseln (`cloud`) driften sanft über den Himmel (mit freiem Abstand beim Nachspawnen, selten auch als lange Wolkenfahne); im Umkreis von `5` Blöcken um Bauten, Figuren oder Ballons bleiben sie verankert, darüber hinaus lösen sie sich ab und fusionieren nahtlos mit anderen Wolken.
- **Himmel, Sonne, Mond, Sterne & Tag-/Nacht-Ziffernblatt:** Gradient-Himmel-Dome mit warmen Sonnenauf- und -untergangsfarben am Horizont, sichtbarer 3D-Sonne, Mond und `fog: false`-Sternen auf echten Himmelsbahnen (inkl. wandernder langer Dämmerungs-Schatten und freierer Kamera-Neigung nach oben) sowie einem minimalistischen, textfreien Analog-Ziffernblatt im Tag-/Nacht-Modus.
- **Tag-/Nacht-Modus & Schlafenszeit-Modus:** Der Tag-/Nacht-Zyklus ist standardmäßig **an** (Start vormittags; abschaltbar im `ⓘ`-Modal, `?night=0` oder `--no-night`). Im `8`-Minuten-Zyklus mit **Schlaf-Beschleunigung (`18×`)** drehen die Spinnen nachts gemeinsam **zwei musizierende Tanzrunden um ihren am Boden festgebundenen** großen Luftballon (gemeinsamer Grundbeat, echte Klangfarben: Kalimba, Holz-Marimba, Cello/Vokal-Summen, Beatboxing; verstimmte Spinnen singen in **f-Moll-Pentatonik**; fehlende lila Spinnen in alten Saves werden automatisch ergänzt) und schlafen danach **komplett verschlossen in ganz leicht schaukelnden Kokons** darunter; echte **Glühwürmchen** schweben über den Wiesen, die **Leuchtspinne** erwacht aus ihrem Baum-Kokon (der beim Fällen animiert zu Boden fällt) und wirft einen **Seidenfaden**, um ein Glühwürmchen (auch über Wasser!) für dauerhaft leuchtende **Glühwürmchenlampen** zu fangen (tagsüber draußen weggesteckt, in Tunneln/Häusern und nachts automatisch an).
- **Sprudelquellen-Wasser:** Animierte Springbrunnen-Quellen mit einstellbarer Stärke (`1–3`) und deterministischer Budget-Verteilung für Gräben, Kanäle, Dämme und einfache Plansch-Becken (kein Ertrinken, kein Tauchmodus).
- **8 Tag-Spinnen + Leuchtspinne:** Frei herumlaufende Spinnen mit klar unterscheidbaren 3D-Hüten (u. a. Maler-Barett mit Pinsel, breitkrempiger Seil-Hut, Bauhelm mit Stirnlampe, Fliegerkappe mit Brille & Propeller, breites **Stein-Brunnenbecken mit Spritzbögen** statt hoher Spitze) und festen Lieblingsblumen-Farben. Sie werden per **niederknieender Anlock-Animation** mit echter 5-blättriger Blume angefüttert, klettern senkrecht an Wänden hoch, seilen sich am Seidenfaden ab, **umgehen blockierte Wege automatisch** bzw. wählen erreichbare Ersatzziele, zeigen **erkennbare 3D-Gegenstände beim Tragen, Arbeiten und Übergeben** (z. B. wachsender Holzstapel, Blumenstrauß, Farbkübel mit Rührstab, sich aufblasender Ballon), nehmen liebevoll animierte **Aufträge auch in Schleife** an (**Hüpf-Netz**, **Farbbasis**, **Kletter-Seile**, **Seiden-Fächer**, **Schlafsack**, **Ballon**, **Sprudelquelle**, **Holzsammler mit Bauhelm** inkl. Setzling-Nachpflanzen; plus **gurrend zirpend-nachtaktive Leuchtspinne** für Glühwürmchenlampen im Nachtmodus) und schenken bei Zufriedenheit gelegentlich eine **Blumenvase** (`flower_vase`).
- **Bauen, Basteln & Sounds:** Automatisch verbindende Holz-Wände (flächenbasierte Beleuchtung ohne dunkle Unterteile; Gras bleibt darunter grün), **verschmelzende 3D-Rechteckfenster** mit voller Oberkante zum Daraufbauen, **2-Block-hohe Rundbogen-Türen** (nebeneinander automatisch als synchron öffnende **Flügeltür**), 3D-Treppen, Leitern, komplett nach unten hängende Kletter-Seile, Schlafsack, **Boomerang**, **`2×2` Hüpf-Netz/Trampolin** mit ruhiger Sprung-Kamera und eigener **Kunststück-Leiste** (`frontflip`, `spin`, `star`, `exit`), **3D-Ballonflug** (mit gewebtem Seiden-Fächer und seitlich platzierten Pfeilen links/rechts der Figur), **direkte Farbauswahl & kontextueller Malmodus** beim Klick auf Holzbauteile (4 mischbare Farben), **Vollbild-Button** oben rechts, zentraler **Sound-Button** sowie **materialspezifische, entfernungsgedämpfte Abbau-/Platzier-Sounds** und sanftes Springbrunnen-Plätschern.
- **Offline-PWA, Browser-Autosave & Schutz:** Echte PNG-App-Icons (`180/192/512 px`), Offline-Service-Worker (`sw.js` für GitHub Pages), stilles **`IndexedDB`-Autosave** im Browser-Einzelspieler (automatische Wiederherstellung beim erneuten Öffnen), `webglcontextlost`-Resilienz, Lazy-Loading von `trystero`/`qrcode` (`~295 kB` initiales `index.js`), Laufzeit-Befehlsvalidierung (`isValidClientCommand`) und Loopback-Admin-Schutz im LAN-Host.
- **Leere Start-Ausstattung & Symbol-Rezepte:** Man startet mit leerem Inventar (nur Zeiger; 0-Items werden ausgeblendet; Bäume bauen sich zu klar unterscheidbaren **Holzblöcken** `wood` ab). Die untere Leiste zeigt bis zu 8 aktive Slots (inkl. Farben) sowie einen kombinierten **Rucksack-/Bastel-Button** mit grünem **Hammer-Badge** bei verfügbaren Rezepten; Taste **`I`** bzw. dieser Button öffnet das Vollbild-Inventar mit **rein symbolischen Bastel-Rezepten** (Icons + Mengen → Ergebnis, ohne Text).
- **QR-Demo-Modus (nur Host/Einzelspieler), Figur-Customizer, Volume-Mixer & Save-Export:** Im QR-Modal lässt sich für Einzelspieler/Host ein ruhiger **Steadycam-Demo-Modus** starten (QR-Code wandert kompakt nach rechts oben, alle Menüs blenden aus, gemütliches Schlendertempo mit Schlucht-/Hindernis-Umgehung, geschwindigkeitsbegrenzte weiche Blickrichtungs-Kamera und lange Betrachtungspausen): die Figur denkt per Icon-Gedankenblase über Mini-Abenteuer nach — **Welt erkunden**, **Sonnenauf-/-untergang, Mond & Glühwürmchen anschauen**, lange **Spinnen-Freundschaft** (Spaziergang, Warten/Rufen, Streicheln & **Blumenstrauß** gemeinsam betrachten), **4-teiliger Häuser-Katalog** (2+ Blöcke hoch mit Treppen-/Holz-Dach: Giebel-Häuschen, Veranda-Chalet, Aussichts-Pavillon, Doppeltür-Atelier), **ausgehobene Sprudelquelle mit gegrabenem Kanal**, **Trampolin** (mit eigenständiger Beschaffung über die Trampolin-Spinne), **Ballonflug** und **gemeinsames Aufräumen mit den per Blumenstrauß gerufenen Spinnen** (nur wenn keine weiteren Spieler online sind). Live-Miniatur-Button für Farben, Hautton, Hut & Gesicht; **Welt speichern/laden** (`.spinnenland.json`) und der **3-Kanal-Volume-Mixer** (Aktionssounds, Spinnen-Musik, Wasser/Ambience) sitzen aufgeräumt im **`ⓘ`-Modal**.

## Projektstruktur

- `client/` — Browser-Client (WebGL/Three.js + TypeScript + Vite; u. a. `net/`, `hud/`, `itemMeshes.ts`, `placementGhost.ts`, `placementHelper.ts`, `playerRig.ts`, `thoughtBubbles.ts`, `trystero` WebRTC-P2P & `qrcode`)
- `host/` — Lokaler Offline-LAN-Host (Node.js-Server `host/dist/server.mjs` mit HTTP, WebSocket, Autosave & Terminal-/SVG-QR-Code)
- `shared/` — Gemeinsame Simulation (modular in `systems/`: `waterSystem.ts`, `cloudSystem.ts`, `dayNightSystem.ts`, `foliageSystem.ts`, `spiderSystem.ts`, `playerPhysicsSystem.ts`), Laufzeit-Validierung (`validation.ts`), Typen, Konstanten und Save-Format (`.spinnenland.json`)

## Lokal entwickeln & Offline-LAN-Host

```bash
# 1. Abhängigkeiten installieren (einmalig)
npm --prefix client install
npm --prefix host install

# 2. Browser-Client und LAN-Host bauen
npm run build

# 3. Lokalen LAN-Host starten (liefert Client + WebSocket + QR-Code/Link)
npm run start:host
```

Weitere Skripte:

- `npm run dev:client` — Vite Dev-Server für Einzelspieler-Entwicklung (`http://localhost:5173`)
- `npm run typecheck` — TypeScript-Prüfung für `client/` und `host/`
- `npm test` — Unit- & Integrationstests (Vitest) für Simulation, Save-Format und LAN-Host

## GitHub Pages & Multiplayer-Modi

### GitHub Pages (Einzelspieler & Zero-Install Browser-P2P)

Der Browser-Client wird automatisch über [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) nach `https://ctofeu.github.io/spinnenland/` veröffentlicht:

- **Trigger:** Push auf `main` bei Änderungen unter `client/**`, `shared/**` oder der Workflow-Datei selbst (sowie manuell via `workflow_dispatch`).
- **Basis-Pfad:** Der Workflow übergibt `VITE_BASE=/spinnenland/` an den Vite-Build; der lokale Build für den LAN-Host nutzt standardmäßig `/`.

### Lokaler LAN-Host (100 % Offline-LAN)

- Der Host (`host/dist/server.mjs`) liefert den gebauten Browser-Client direkt über seinen eingebauten HTTP-Webserver aus und teilt die Beitritts-URL (`?room=XXXX`) per Link und QR-Code.
- HTTP und WebSocket laufen über dieselbe lokale Origin — keine Mixed-Content-Blockade (`https://` → `ws://`), kein Internet nötig.

## Lizenz & Rechtliches

- **Lizenz:** Dieses Projekt steht unter der **MIT-Lizenz** — siehe [`LICENSE`](LICENSE).
- **Impressum & Datenschutz:** Statisch unter [`client/public/impressum.html`](client/public/impressum.html) und [`client/public/datenschutz.html`](client/public/datenschutz.html) (beide mit `noindex` versehen) und im Spiel unauffällig über das **`ⓘ`**-Icon oben rechts erreichbar.
