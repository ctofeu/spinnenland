# Spinnenland

Kleines, liebevolles Voxel-/Bau-Spiel im Browser für 5-Jährige — **ohne Schaden/Tod**, **ohne Text-Menüs**, **ohne Mods**, mit **Zero-Install Browser-P2P** (GitHub Pages + QR-Code) und optionalem **Offline-LAN-Host**.

Die vollständige Spezifikation befindet sich in [`SPECS.md`](SPECS.md).

## Direkt im Browser spielen

👉 **[https://ctofeu.github.io/spinnenland/](https://ctofeu.github.io/spinnenland/)**

1. **Alleine spielen:** Einfach öffnen und loslegen — keine Installation, kein Konto.
2. **Browser-P2P-Multiplayer (`?p2p=<10-Zeichen>`):** Auf Gerät A oben rechts auf das **QR-Icon** klicken → Raum wird direkt im Browser geöffnet (10-stelliger Code + Anzeige verbundener Mitspieler). Gerät B scannt den QR-Code und spielt sofort mit (Desktop, Android und iPad/iPhone; der Host-Tab bleibt dafür offen).

## Features (Release 1.0 + Playtest-Feinschliff)

- **Kinderfreundliche Steuerung, 3 Kamera-Modi, Tauchen & 36 Sprachen (i18n):** 1-Click-Bewegung mit **lokaler A\*-Hindernis-Umgehung** (automatisches Öffnen & Schließen von Türen, Stopp vor Schluchten), Halten zum Abbauen/Einsammeln (`450 ms`) samt **Hack-/Abbau-Armanimation & farbigen Materialpartikeln**, **striktes `A`/`D`-Drehen am Stand** & `W`/`S`-Vor/Zurück (Kombi für Kurven), **voller `±90°`-Kamerawinkel** (sanftes Heranzoomen am Boden, kein Durchschauen unter die Erde) in **3 Modi** (**Smart-Folgen**, **Relativer Winkel** mit Klick auf Figur → Smart, **First-Person** per `Y` / Double-Tap auf Figur mit Fadenkreuz & Touch-Exit-Button), **Zwei-Finger-Pinch-Zoom & Drehen + automatisches Vollbild/PWA** auf Mobilgeräten, **analogem virtuellem Touch-Joystick** (Ballonflug, Tauchen sowie Gehen/Schwimmen auf Touch-Geräten ohne Hardware-Tastatur) und Mouse-Over-Tooltips in **allen 24 EU-Amtssprachen + 12 weiteren Weltsprachen** (automatisch nach Browsersprache, `?lang=` oder Sprachwahl im `ⓘ`-Modal, inkl. RTL für Arabisch).
- **Zufällige `112×112`-Welt (`7×7` Chunks):** Jedes neue Spiel startet mit einem Zufalls-Seed und gedrehten/variierenden Landmarks (Bauwiese, Mini-Schlucht, Aussichtsklippe mit Kletterseil, Starter-Höhle, 4-farbige Blumenbeete, schlanke Bäume mit **Setzlingen** `sapling` & nachwachsendem Gras). Ohne Nachtmodus bleiben Höhlen angenehm beleuchtet (`0.78`). Konfigurierbar per URL (`?seed=`, `?size=3|5|7|9`, `?clouds=0|1`, `?night=0|1`), CLI (`--seed`, `--size`, `--clouds`, `--no-clouds`, `--no-night`) oder direkt im **`ⓘ`-Modal**.
- **Optionale driftende Wolken:** Luftige weiße Wolkeninseln (`cloud`) driften sanft über den Himmel (selten als lange Wolkenfahne); im Umkreis von `5` Blöcken um Bauten, Figuren oder Ballons bleiben sie verankert, darüber hinaus lösen sie sich ab und fusionieren nahtlos.
- **Himmel, Sonne, Mond, Sterne & Tag-/Nacht-Ziffernblatt:** Gradient-Himmel-Dome mit warmen Sonnenauf- und -untergangsfarben, sichtbarer 3D-Sonne, Mond und `fog: false`-Sternen auf echten Himmelsbahnen sowie minimalistischem Analog-Ziffernblatt.
- **Tag-/Nacht-Modus & Schlafenszeit-Modus:** Standardmäßig **an** (8-Minuten-Zyklus mit **Schlaf-Zeitraffer `18×`**). Spinnen drehen nachts gemeinsam **zwei musizierende Tanzrunden um ihren am Boden festgebundenen** großen Luftballon (Kalimba, Holz-Marimba, Cello/Vokal-Summen, Beatboxing; verstimmte Spinnen in **f-Moll-Pentatonik**) und schlafen danach verschlossen in leicht schaukelnden Kokons darunter. Echte **Glühwürmchen** schweben über den Wiesen, die **Leuchtspinne** erwacht aus ihrem Baum-Kokon und fängt per **Seidenfaden** ein Glühwürmchen für dauerhaft leuchtende **Glühwürmchenlampen**; **Leuchtpilze** spawnen zur Dämmerung gezielt in Spielernähe, lassen sich unterirdisch dauerhaft platzieren (verschwinden nur bei direktem Sonnenlicht) und skalieren mit der Weltgröße.
- **Sprudelquellen-Wasser (`1-3-1`-Wasserfall) & aktives Tauchen:** **Reine Wasser-Sprudelquellen** (ohne Steinplatte am Boden) mit **animiertem Wasserwirbel + Sprudel**, einstellbarer Stärke (`1–3`: `8 / 18 / 32` Blöcke pro Ebene, Radius `R0 = 2 / 3 / 5`, `+1` pro Terrassenstufe bis `R0 + 3`, max. `64` Bodenblöcke gesamt), **Überbau-Schutz** (Quelle muss vor dem Platzieren zuerst abgebaut werden; fließendes Wasser bleibt überbaubar) und schmalem **`1-3-1`-Kreuz-Wasserfall** aus der Luft mit kompaktem Aufprallbecken. Rundum sichtbare Wasserflächen (`DoubleSide`) und **aktives Tauchen** erst auf ausdrücklichen Befehl (`Q`/`Shift`/`PageDown` oder Touch-Tauchbutton ab `2` Blöcken Tiefe, mit zarter Unterwasser-Tönung, ohne Ertrinken).
- **8 Tag-Spinnen + Leuchtspinne:** Frei herumlaufende Spinnen mit klar unterscheidbaren 3D-Hüten und festen Lieblingsblumen-Farben. Eingesperrte wilde Spinnen befreien sich nach `22 s` per **Seiden-Kokon-Wirbel** zurück an die Oberfläche. Niederknieende Anlock-Animation, **kontextueller Blumen-Anlock-Button** nahe wilder Spinnen, senkrechtes Klettern an Wänden, Abseilen am Seidenfaden, dezentes Seidenfaden-Heranziehen, sichtbare 3D-Gegenstände beim Tragen/Arbeiten/Übergeben, **Auftragsschleife** und gelegentliches **Blumenvasen-Geschenk** (`flower_vase`).
- **Bauen, Basteln & Sounds:** Automatisch verbindende Holz-Wände (Gras bleibt darunter grün), **verschmelzende 3D-Rechteckfenster**, **2-Block-hohe Rundbogen-Türen** (nebeneinander als **Flügeltür**), 3D-Treppen, **Seil-basiertes Klettern** (Seil mit Wand-Knoten ersetzt die Leiter; alte Spielstände migrieren automatisch), Schlafsack, **Boomerang**, **`2×2` Hüpf-Netz/Trampolin** mit Zentrierung und 2-Trick-Kombos (`frontflip`, `spin`, `star`, `exit`), **Direkt-Einstieg-Ballon** in Spielerfarben (`bodyColor`/`accentColor`, packt sich beim Absteigen automatisch wieder ins Inventar), **Sammel-Reihe** im Inventar (Blumen zum Riechen anklickbar, nie als Bauwerkzeug), kontextueller **Malmodus** (4 mischbare Farben), **Vollbild-Button** sowie materialspezifische, entfernungsgedämpfte Sounds und Springbrunnen-Plätschern.
- **Zentrale Config-Architektur & host-only Einstellungen:** Alle Spiel-, Kamera- (inkl. **6-Richtungs-Verdeckung**: Vorne, Hinten, Oben, Links, Rechts, Unten), Audio- und **Demo-Wahrscheinlichkeits-Regler** liegen deklarativ in `shared/src/config/` und `client/src/config/`. Im **`ⓘ`-Modal** öffnet der Host ein eigenes **Einstellungsmenü**: Web-Hosts (`local`/`p2p-host`) sehen die kuratierte `editableInInfo`-Auswahl, der lokale LAN-Host (`mode === 'lan' && isHostAdmin`) alle Parameter.
- **P2P-Host-Backup mit Split-Brain-Schutz:** Feste Beitritts-Rangfolge (`0` = Original-Host, `1` = ältester Client, …), **Offline-Promotion-Sperre** (`relayCount === 0`), **Quorum-first Strict Total Order** (`activePlayers → worldRevision → simTick → epoch → Rang → ID`), Zwei-Phasen-Handover mit `handoverNonce` und stilles `split-recovery-backup` in `IndexedDB`.
- **QR-Demo-Modus (für Host, Einzelspieler & Clients):** Ruhige Steadycam-Demo mit **Variante-B-Denkblasen** (kurzes Aufpoppen nur für Hauptaktivitäten, `grumpy` bei Eingesperrtsein), vollständigen Dämmerungs-, Spinnentanz- & Nachtballon-Beobachtungen, füllenden Nacht-Aktivitäten (**Schlafen**, **Leuchtspinne & Lampe**, **Mond-/Glühwürmchen-Spaziergang**, **Tunnelsystem**), **4-teiligem Häuser-Katalog** inkl. Rundgang, **Sprudelquelle mit Kanal**, **Trampolin-Tricks** und **Ballon-Rundflug mit 5-teiligem Wolkenskulpturen-Katalog**.
- **Offline-PWA, Browser-Autosave & Datenschutz:** PNG-App-Icons (`180/192/512 px`), Offline-Service-Worker (`sw.js`, Cache `v1.0.0`), stilles `IndexedDB`-Autosave, `webglcontextlost`-Resilienz, Laufzeit-Befehlsvalidierung und Loopback-Admin-Schutz im LAN-Host.

## Projektstruktur

- `client/` — Browser-Client (WebGL/Three.js + TypeScript + Vite)
  - `config/` — Deklarative Client-Konfiguration (6-Richtungs-Kamera & Audio)
  - `net/` — Adapter (`localAdapter`, `lanAdapter`, `p2pClientAdapter`), `remoteWorldStore`, `p2pElection`, `p2pHostBridge`
  - `hud/` — `qrModal`, `infoModal`, `settingsModal`, `dayNightDial`
  - `render/` — `propMeshes` (ergänzend zu `entitiesRenderer`, `itemMeshes`, `playerRig`, `placementGhost`, `thoughtBubbles`)
  - `demo/` — `demoController`, `demoContext`, `tasks`, `stories/` (`skyStory`, `daySpiderStory`, `nightStories`, `houseStory`, `tunnelStory`, `fountainStory`, `trampolineStory`, `balloonCloudStory` + Barrel `leisureStories`)
- `host/` — Lokaler Offline-LAN-Host (`host/dist/server.mjs` mit HTTP, WebSocket, Autosave & Terminal-/SVG-QR-Code) + Vitest-Suite (`host/src/__tests__/`)
- `shared/` — Gemeinsame Simulation (`systems/`: `waterSystem`, `cloudSystem`, `dayNightSystem`, `foliageSystem`, `spiderSystem`, `spiderNavigation`, `playerPhysicsSystem`, `pathfinding`, `placementSystem`, `balloonSystem`), `config/` (`schema`, `worldConfig`), `validation.ts`, `saveFormat.ts`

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
- `npm test` — Unit- & Integrationstests (Vitest) für Simulation, Config, i18n, P2P-Election und LAN-Host

## GitHub Pages & Multiplayer-Modi

### GitHub Pages (Einzelspieler & Zero-Install Browser-P2P)

Der Browser-Client wird automatisch über [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) nach `https://ctofeu.github.io/spinnenland/` veröffentlicht (`VITE_BASE=/spinnenland/`).

### Lokaler LAN-Host (100 % Offline-LAN)

Der Host (`host/dist/server.mjs`) liefert den gebauten Browser-Client direkt über seinen eingebauten HTTP-Webserver aus und teilt die Beitritts-URL (`?room=XXXX`) per Link und QR-Code. HTTP und WebSocket laufen über dieselbe lokale Origin — kein Internet nötig.

## Lizenz & Rechtliches

- **Lizenz:** Dieses Projekt steht unter der **MIT-Lizenz** — siehe [`LICENSE`](LICENSE).
- **Drittanbieter-Lizenzen:** [`THIRD-PARTY-LICENSES.txt`](THIRD-PARTY-LICENSES.txt) bzw. [`client/public/licenses.txt`](client/public/licenses.txt) (`three`, `trystero`, `qrcode`, `ws` — alle MIT).
- **Impressum & Datenschutz:** Statisch unter [`client/public/impressum.html`](client/public/impressum.html) und [`client/public/datenschutz.html`](client/public/datenschutz.html) (beide mit `noindex`) und im Spiel unauffällig über das **`ⓘ`**-Icon oben rechts erreichbar.
