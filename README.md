# Spinnenland

Kleines, liebevolles Voxel-/Bau-Spiel im Browser für 5-Jährige — **ohne Schaden/Tod**, **ohne Text-Menüs**, **ohne Mods**, mit **Zero-Install Browser-P2P** (GitHub Pages + QR-Code) und optionalem **Offline-LAN-Host**.

Die vollständige Spezifikation befindet sich in [`SPECS.md`](SPECS.md).

## Direkt im Browser spielen

👉 **[https://ctofeu.github.io/spinnenland/](https://ctofeu.github.io/spinnenland/)**

1. **Alleine spielen:** Einfach öffnen und loslegen — keine Installation, kein Konto.
2. **Gemeinsam spielen (Browser-P2P per QR-Code):** Auf Gerät A oben rechts auf das **QR-Icon** klicken → Raum wird direkt im Browser geöffnet (`?p2p=XXXX`). Gerät B scannt den QR-Code und spielt sofort mit (funktioniert auf Desktop, Android und iPad/iPhone; der Host-Tab bleibt dafür offen).

## Features

- **Kinderfreundliche Steuerung:** 1-Click-Bewegung, Halten zum Abbauen/Einsammeln (`450 ms`), orientierungsbasierte Kurven-Steuerung (`WASD`/Pfeile), Luanti-Blick-Modus am Desktop, Touch-Steuerkreuz nur auf Mobilgeräten, automatischer Wechsel auf den Zeiger bei ungültigem/rotem Ziel oder leerem Item sowie deutsche Mouse-Over-Tooltips.
- **80×80-Welt (`5×5` Chunks):** Zentrale Bauwiese, Mini-Schlucht, Aussichtsklippe mit Leiter, begehbare Starter-Höhle, 4-farbige Blumenbeete (gepflückte Blumen wachsen woanders nach) und schlanke Bäume mit luftiger Alpha-Cutout-Blätterkrone — ohne Stamm lösen sich die Blätter auf und werfen **Setzlinge** (`sapling`) ab, die auf Gras/Erde wieder zu Bäumen heranwachsen. Offen liegende Erde bewächst sich von selbst wieder mit Gras.
- **Sprudelquellen-Wasser:** Animierte Springbrunnen-Quellen mit einstellbarer Stärke (`1–3`) und deterministischer Budget-Verteilung für Gräben, Kanäle, Dämme und einfache Plansch-Becken (kein Ertrinken, kein Tauchmodus).
- **7 Spinnen-Charaktere:** Frei herumlaufende Spinnen mit eigenen 3D-Hüten und Lieblingsblumen-Farben. Sie klettern senkrecht an Wänden hoch, seilen sich am Seidenfaden ab, nehmen liebevoll animierte Aufträge an und bringen fertige Gegenstände zurück (**Hüpf-Netz**, **Farbbasis**, **Kletter-Seile**, **Seiden-Fächer**, **Schlafsack**, **Ballon**, **Sprudelquelle**).
- **Bauen, Basteln & Spielen:** Holz-Wände, -Fenster, auf-/zuklappbare -Türen (persistent), 3D-Treppen, Leitern, frei hängende Kletter-Seile, Schlafsack, **Boomerang** (kehrt im Bogen zurück und lässt Ballons sicher mit Konfetti zerplatzen), **Hüpf-Netz/Trampolin** mit Luft-Kunststücken (`frontflip → spin → star`), **3D-Ballonflug** (horizontales Fliegen mit gewebtem Seiden-Fächer, Spinne hängt am Faden) und **3D-Pinsel** (4 mischbare Farben).
- **Luanti-artige 8-Slot-Hotbar & Vollbild-Inventar:** Nur 8 aktive Slots + Zeiger in der unteren Leiste; Taste **`I`** bzw. das Rucksack-/Bastel-Icon öffnet das halbtransparente Vollbild-Inventar mit 4 Icon-Kategorien und allen Bastel-Rezepten.
- **Figur-Customizer & Save-Export:** Live-Miniatur-Button für Farben, Hautton, Hut & Gesicht; Spielstände werden lokal als `.spinnenland.json` exportiert/geladen.

## Projektstruktur

- `client/` — Browser-Client (WebGL/Three.js + TypeScript + Vite, inkl. `trystero` WebRTC-P2P & `qrcode`)
- `host/` — Lokaler Offline-LAN-Host (Node.js-Server `host/dist/server.mjs` mit HTTP, WebSocket, Autosave & Terminal-/SVG-QR-Code)
- `shared/` — Gemeinsame Simulation, Typen, Konstanten, Protokoll-Definitionen und Save-Format (`.spinnenland.json`)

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
