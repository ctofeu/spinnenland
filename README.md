# Spinnenland

Kleines, spielbares Voxel-/Bau-Spiel im Browser für 5-Jährige — ohne Schaden/Tod, ohne Text-Menüs, ohne Mods und mit lokalem LAN-Multiplayer.

Die vollständige Spezifikation befindet sich in [`SPECS.md`](SPECS.md).

## Geplante Verzeichnisstruktur

- `client/` — Browser-Client (WebGL/Three.js + TypeScript)
- `host/` — Lokaler LAN-Host (Node.js- oder Go-Binary mit HTTP, WebSocket & QR-Code)
- `shared/` — Gemeinsame Typen, Protokoll-Definitionen und Save-Format (`.spinnenland.json`)

## GitHub Pages (Browser-Client)

Der Browser-Client wird automatisch über [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) veröffentlicht:

- **Ziel-URL:** `https://ctofeu.github.io/spinnenland/`
- **Trigger:** Push auf `main` bei Änderungen unter `client/**`, `shared/**` oder der Workflow-Datei selbst (sowie manuell via `workflow_dispatch`).
- Solange `client/package.json` noch nicht existiert, überspringt der Workflow Build und Deployment fehlerfrei.

### Einmalige Einrichtung auf GitHub

1. Im Repository **Settings → Pages** öffnen.
2. Unter **Build and deployment → Source** den Eintrag **GitHub Actions** auswählen.

### Hinweise für Client & Multiplayer

- **Basis-Pfad:** Der Workflow übergibt `VITE_BASE` und `BASE_PATH` (z. B. `/spinnenland/`) an den Build. Die Build-Konfiguration in `client/` sollte diesen Wert für Asset-Pfade verwenden.
- **Mixed-Content-Hinweis:** Wird der Client über `https://` (GitHub Pages) geladen, blockieren Browser in der Regel unverschlüsselte WebSocket-Verbindungen (`ws://`) zu einem lokalen LAN-Host. Für LAN-Multiplayer sollte der Client daher direkt vom lokalen Host ausgeliefert werden oder der Host HTTPS/WSS bereitstellen.
