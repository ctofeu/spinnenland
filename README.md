# Spinnenland

Kleines, spielbares Voxel-/Bau-Spiel im Browser für 5-Jährige — ohne Schaden/Tod, ohne Text-Menüs, ohne Mods und mit lokalem LAN-Multiplayer.

Die vollständige Spezifikation befindet sich in [`SPECS.md`](SPECS.md).

## Geplante Verzeichnisstruktur

- `client/` — Browser-Client (WebGL/Three.js + TypeScript)
- `host/` — Lokaler LAN-Host (Node.js- oder Go-Binary mit HTTP, WebSocket & QR-Code)
- `shared/` — Gemeinsame Typen, Protokoll-Definitionen und Save-Format (`.spinnenland.json`)

## Schnellstart

```bash
# 1. Abhängigkeiten installieren (einmalig)
npm --prefix client install
npm --prefix host install

# 2. Browser-Client und LAN-Host bauen
npm run build

# 3. Lokalen LAN-Host starten (liefert Client + WebSocket + QR-Code/Link)
npm run start:host
```

Weitere hilfreiche Skripte:

- `npm run dev:client` — Vite Dev-Server für Einzelspieler-Entwicklung (`http://localhost:5173`)
- `npm run typecheck` — TypeScript-Prüfung für `client/` und `host/`
- `npm test` — Unit- & Integrationstests (Vitest) für Simulation, Save-Format und LAN-Host

## GitHub Pages & LAN-Bereitstellung

### GitHub Pages (Einzelspieler & Zero-Install Browser-P2P)

Der Browser-Client wird automatisch über [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) veröffentlicht:

- **Ziel-URL:** `https://ctofeu.github.io/spinnenland/`
- **Browser-P2P-Multiplayer (`?p2p=XXXX`):** Ein Klick auf das QR-/Einladen-Icon startet direkt im Browser einen WebRTC-Raum (über `trystero`) samt QR-Code — ohne Installation auf Desktop, Android und iPad/iPhone.
- **Trigger:** Push auf `main` bei Änderungen unter `client/**`, `shared/**` oder der Workflow-Datei selbst (sowie manuell via `workflow_dispatch`).
- Solange `client/package.json` noch nicht existiert, überspringt der Workflow Build und Deployment fehlerfrei.
- **Basis-Pfad:** Der Workflow übergibt `VITE_BASE` und `BASE_PATH` (`/spinnenland/`) an den Build; der lokale Build für den LAN-Host nutzt standardmäßig `/`.

#### Einmalige Einrichtung auf GitHub

1. Im Repository **Settings → Pages** öffnen.
2. Unter **Build and deployment → Source** den Eintrag **GitHub Actions** auswählen.

### Lokaler LAN-Host (Multiplayer)

- Der lokale Host (`host/`) liefert den gebauten Browser-Client direkt über seinen eingebauten lokalen HTTP-Webserver aus und teilt die Beitritts-URL (LAN-IP, Port, Raum-Code) per Link und QR-Code.
- Mitspieler (Desktop, Android, iPhone/iPad) öffnen das Spiel direkt über diesen Link bzw. QR-Code, sodass HTTP und WebSocket über dieselbe lokale Origin laufen und keine Mixed-Content-Blockade (`https://` → `ws://`) entsteht.

## Lizenz & Rechtliches

- **Lizenz:** Dieses Projekt steht unter der **MIT-Lizenz** — siehe [`LICENSE`](LICENSE).
- **Impressum & Datenschutz:** Statisch unter [`client/public/impressum.html`](client/public/impressum.html) und [`client/public/datenschutz.html`](client/public/datenschutz.html) (beide mit `noindex` versehen) und im Spiel unauffällig über das **`ⓘ`**-Icon oben rechts erreichbar.
