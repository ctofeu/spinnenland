# SPECS.md — Spinnenland

## 1. Ziel & Leitplanken
- **Ziel:** Kleines, spielbares Voxel-/Bau-Spiel im Browser für 5-Jährige, entwickelt mit Google Antigravity (`agy`).
- **Kein Schaden / kein Tod:** Keine HP, kein Game-Over, kein Frust-Reset.
- **Keine Text-Menüs:** Bedienung über Icons, Farbkacheln und visuelle Zustände (Ghost, Badges).
- **Mouse-Over-Tooltips & Sprachen (i18n):** Alle Schaltflächen, Kacheln und Symbole zeigen beim Überfahren mit der Maus erklärende Tooltips (für Desktop/Eltern, ohne Text-Menüs einzuführen). **36 Sprachen** werden unterstützt (**alle 24 EU-Amtssprachen** plus **12 weitere wichtige Sprachen**: `ar`, `hi`, `id`, `ja`, `ko`, `nb`, `ru`, `tr`, `uk`, `vi`, `zh-CN`, `zh-TW`), automatisch nach Browsersprache gewählt, per `?lang=` überschreibbar und im **`ⓘ`-Modal** umschaltbar (`localStorage`, inkl. Lazy-Loading und RTL für Arabisch bei stabil bleibender LTR-Steuerung).
- **Kein Mod-System:** Fester, reduzierter Funktionsumfang.
- **Netzwerk:** Zwei gleichwertige Multiplayer-Wege mit Raum-Code/QR-Code und Save-Export: (1) **Zero-Install Browser-P2P** (WebRTC via `trystero`) direkt auf GitHub Pages (`?p2p=XXXX`) und (2) lokaler **LAN-Host** (`?room=XXXX`) für 100 % Offline-LAN.

## 2. Architektur & Plattformen
- **Client (Browser, WebGL/Three.js + TypeScript):**
  - Läuft auf Desktop, Android und iPhone/iPad.
  - Auslieferung wahlweise über GitHub Pages (Einzelspieler **oder** Zero-Install-Browser-P2P-Multiplayer per QR-Code) oder direkt über den lokalen Webserver des LAN-Hosts (100 % Offline-Multiplayer).
  - **Browser-P2P-Host & -Client (`?p2p=XXXX`):** Ein Klick auf das QR-/Einladen-Icon im Einzelspieler lädt **`trystero`** und **`qrcode`** lazy nach und startet on-demand einen WebRTC-P2P-Raum samt clientseitigem SVG-QR-Code. Funktioniert auf **allen** Geräten (Desktop, Android, iPad/iPhone) ohne Installation. Öffnet ein anderes Gerät `?p2p=XXXX`, verbindet es sich direkt mit dem Host-Browser (gelber pulsierender Punkt während des Verbindungsaufbaus, grüner Punkt bei aktiver Verbindung). Replikationsspeicher (`RemoteWorldStore`) wird zwischen `LanGameAdapter` und `P2pClientAdapter` geteilt; auch P2P-Clients können `.spinnenland.json` verlustfrei (inkl. Tag-/Nacht-Zustand) exportieren.
  - **Klare Farben ohne Dunst:** Statt exponentiellem Nebel nutzt die Szene linearen Fern-Nebel (`THREE.Fog`, erst ab `60` Blöcken), `ACESFilmicToneMapping` sowie ausgewogenes Tageslicht (`HemisphereLight 0.56` + `DirectionalLight 1.38`) und satte aufgemalte Farben.
  - **Code-Splitting, Offline-PWA & WebGL-Resilienz:** `three` wird in einen separaten Vendor-Chunk ausgelagert (`~295 kB` initiales `index.js`), PNG-App-Icons (`180/192/512 px`) und ein schlanker Service Worker (`sw.js`) ermöglichen echten Offline-Start auf GitHub Pages/iPad/Android. Ein `webglcontextlost`/`webglcontextrestored`-Handler sowie ein Fehler-Fallback schützen vor schwarzen Bildschirmen.
  - **Modulare Simulation:** Die Simulation ist in fokussierte Module unter `shared/src/systems/` (`waterSystem.ts`, `cloudSystem.ts`, `dayNightSystem.ts`) sowie `shared/src/validation.ts` aufgeteilt; HUD-SVG-Icons liegen in `client/src/hudIcons.ts`.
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
  - **Reconnect & Admin-Schutz:** Disconnectete Spielerfigur bleibt bis zum Reconnect eingefroren. Eingehende Befehle werden zur Laufzeit validiert (`isValidClientCommand`). Destruktive Host-Endpunkte (`/api/host/*`) sowie `setBedtimeMode` sind im LAN-Host auf **Loopback (`localhost`)** beschränkt, sodass Gastgeräte die gemeinsame Welt nicht versehentlich zurücksetzen können.

## 3. Steuerung & Modi
- **Grundprinzip:** Alle Aktionen sind direkt mit Single-Click/Hold möglich (kein extra Modus-Umschalter nötig).
- **Desktop vs. Mobil:**
  - Auf Desktop schaltet das Modus-Symbol oben links den **Luanti-Blick-Modus** (Pointer Lock / Mouse-Look mit Fadenkreuz) ein/aus; `Esc` beendet den Modus und gibt den Zeiger zurück.
  - Auf Touch-Geräten unterstützt die Kamera **Zwei-Finger-Gesten** (Pinch-Zoom & Zwei-Finger-Drehen identisch zum Ein-Finger-Ziehen), **automatischen Vollbild-Modus** beim ersten Touch sowie eine installierbare **PWA-Web-App-Konfiguration** (`manifest.webmanifest`, iOS Fullscreen).
  - Zusätzliche Touch-Steuerkreuze/Aktionsbuttons werden **nur auf mobilen Touch-Geräten** angezeigt (inkl. Automatik-Fallback in den Einfach-Modus bei wiederholt blockierten Aktionen oder Inaktivität).
- **Tastatur & Maus:**
  - `W`/`S` (bzw. `↑`/`↓`) gehen vorwärts/rückwärts entlang der **aktuellen Orientierung der Figur**; `A`/`D` (bzw. `←`/`→`) gehen weiche **Links-/Rechts-Kurven** (mit sanftem Wall-Sliding, kein Raster-Zwang). `S`/`↓` läuft rückwärts, ohne Figur oder Kamera umzudrehen.
  - Rechte Maustaste wird abgefangen (kein Browser-Kontextmenü).
  - **Mausrad** (sowie `+`/`-`) zoomt die Kamera direkt; `1–8` wählen die 8 dynamischen Hotbar-Slots, `0`/`` ` ``/`Esc` kehren zum Zeiger zurück, `[`/`]` wechseln durchs Inventar, **`I`** öffnet/schließt das Vollbild-Inventar.
- **Kamera:** Umschaltbar zwischen Follow-Cam (schwenkt beim Laufen sanft schräg oben hinter die Figur, mit Reset) und freier Kamera.
- **Click-to-Move:**
  - Klick auf nicht-interagierbare Blöcke oder weiter entfernte Stellen startet Bewegung bis Hindernis.
  - 1-Block-Hürde: automatisches Hochsteigen/Springen.
  - Schlucht (Kante): Stopp am Rand; **Doppelklick** löst Sprung aus.
  - Leiter: Klettern **nach oben und unten** (inkl. Einstieg von oben in eine Leiter unter den Füßen).
  - **Im Sprung:** Klicks haben keinen Effekt (ausgenommen im Wasser/Ballon).
- **Interaktion vs. Abbauen (vereinheitlicht über Klick vs. Halten):**
  - **Kurzer Klick** auf interagierbare Objekte/Entities (Spinne, Ballon, Leiter, Kletter-Seil, Blume, Schlafsack, Sprudelquelle in Reichweite) → Interaktion.
  - **Halten** (`450 ms` mit radialem Fortschrittsring) auf beliebige Blöcke oder platzierte Ballons in Reichweite → Abbauen bzw. Ballon einsammeln. Ist das Ziel **zu weit entfernt**, läuft die Figur standardmäßig darauf zu (ohne Ablehnung oder irreführenden Abbauring).
  - Kein separater Interagieren/Abbauen- oder Werkzeug-Umschalter mehr nötig (Werkzeug-Badge entfällt zugunsten eines aufgeräumten HUDs).
- **Platzieren & Pinsel (1-Button-Ablauf):**
  - Gegenstand (oder Pinselfarbe) klicken → Platz klicken (im definierten Radius) → platzieren bzw. anmalen.
  - **Auto-Zeiger:** Wird ein ausgewähltes Item/eine Farbe leer (`0`), wird auf eine zu weit entfernte Stelle geklickt, wird trotz **roter Umrandung** (belegt/ungültig) geklickt oder durch Halten abgebaut/eingesammelt, wechselt das Spiel automatisch auf den Zeiger zurück und führt die Interaktion/Bewegung aus.
  - **Luanti-artige 8-Slot-Hotbar & Vollbild-Inventar:** Die **Start-Ausstattung ist leer** (nur Zeiger; Items mit Anzahl **`0`** werden in Hotbar und Inventar ausgeblendet). Die untere Leiste zeigt den Zeiger, bis zu **8 aktive Hotbar-Slots** (neu erhaltene aktive Items inkl. Farben füllen freie Slots automatisch), einen **Rucksack-/Inventar-Button** und einen **Hammer-/Bastel-Button**. Ein Klick darauf (oder Taste **`I`**) klappt ein **halbtransparentes Vollbild-Inventar** auf mit 4 Icon-Kategorien und **rein symbolischen Bastel-Rezepten** (Zutaten-Icons + Mengen → Ergebnis-Icon, ohne Text-Voraussetzung).
  - Einheitliche Zielberechnung für Ghost-Vorschau und Klick-Platzierung (kein Umleiten angrenzender Blöcke unter die Figur). Für ausrichtbare Bauteile (`wood_door`, `wood_window`, `ladder`, `wood_stairs`) zeigt der **3D-Ghost** bereits vor dem Klick die exakte Form und Ausrichtung (bei Türen `2` Blöcke hoch); Taste **`R`** dreht die Vorschau optional um `90°`.
  - Belegte Plätze werden abgelehnt und als roter Ghost dargestellt.
  - **Pillar-Kollision:** Bei „Block exakt im eigenen Fuß-Voxel“ nur bei freier Kopffreiheit direkt unter den Füßen anheben und Figur nach oben schieben, sonst ablehnen.
  - **Treppen, Leitern & Seile nach unten bauen:** Automatisches Kanten-Runtersnappen (`feetY - 1`), expliziter Abwärtsbau-Umschalter (`↘`) sowie automatisches Verlängern hängender Seile straight nach unten bis zum nächsten festen Block/Wolke/Wasser.
  - **Gras-Erhalt & helles, kräftig bemalbares Holz:** Strukturelle Bauteile (`wood_wall`, `wood_window`, `wood_door`, `wood_stairs`, `web_trampoline`, `sleeping_bag`, `ladder`, `rope`, `sapling`, Blumen, `flower_vase`) zerstören die Wiese darunter nicht (Erde darunter begrünt sich automatisch wieder). Die Holztexturen sind heller abgestimmt, und aufgemalte Farben zeigen kräftige Deckkraft bei durchscheinender Maserung.
  - **Direktes Anmalen & kontextueller Malmodus:** Die 4 herstellbaren Farben (`Rot, Gelb, Blau, Lila`) sind direkt in Hotbar und Inventar auswählbar (kein extra Pinsel-Button/Popover). Ein kurzer Klick auf ein **Holz-Element** (`wood`, `wood_wall`, `wood_window`, `wood_door`, `wood_stairs`) in Reichweite bei vorhandener Farbe wechselt in den **Malmodus** — die untere Leiste zeigt dann **nur noch den Zeiger/Zurück-Button und die verfügbaren Farben** (Türen öffnen/schließen dabei ganz normal weiter). Ein Tipp auf eine Farbe färbt den angeklickten Block direkt ein und erlaubt das weitere Bemalen von Blöcken oder Ballons per Klick.
- **Einfaches Planschen & Waten (kein Tauchmodus):**
  - Kein Unterwasser-Overlay, kein Tauch-Modus und keine separaten Hoch/Tauchen-Buttons (`swim-pad`).
  - Klick auf Wasser oder Laufen mit `WASD` watet ganz normal durch flache Gräben (sanfte Wategeschwindigkeit `WADE_SPEED = 3.2`, leichtes Plätschern beim Einstieg).
  - In tieferen Becken (`2+` Blöcke) treibt die Figur ruhig an der Wasseroberfläche und steigt mühelos auf `1` Block höheres trockenes Ufer aus.
  - Doppelklick / `Space` im Wasser macht einen normalen fröhlichen Hüpfer ans Ufer; kein Ertrinken, kein Fallschaden.
- **3D-Ballonflug:**
  - Smooth geglättete 60-FPS-Geschwindigkeitsphysik mit gleichzeitigem horizontalen und vertikalen Fliegen (kein Aussteigen durch `WASD`); die **Körperausrichtung bleibt beim Fliegen fix** (reine Bewegungsrichtung).
  - Hoch-/Runtersteigen und Landen funktionieren immer; für **horizontale Bewegung in der Luft** braucht die Figur einen von der eigenen Spinne gewebten **Seiden-Fächer** (`silk_fan`). Ohne Fächer sind die horizontalen Pfeile ausgegraut und das Spinnen-Icon pulsiert als Hinweis.
  - Statt mit den Beinen zu zappeln, bleiben die Beine ruhig und die Figur fächert mit den Armen und dem 3D-Seiden-Fächer in der Luft.
  - Im Ballon erscheinen ruhige, per Pointer-Capture gehaltene kamera-relative Pfeil-Icons **links und rechts seitlich der Figur** (links: horizontal, rechts: höher / absteigen / tiefer), sodass die fliegende Figur samt Fächer und Spinne in der Mitte immer frei sichtbar bleibt; zusätzlich Tastatur (`WASD`/Pfeile, `E`/`Space` hoch, `Q`/`Shift` runter).
  - Sanftes automatisches Landen/Absteigen bei Bodenkontakt.
- **HUD-Komfort & Feedback:**
  - Prozedurales Web-Audio mit Stummschalt-Icon, **materialspezifischen Abbau- und Platzier-Sounds** (Stein, Holz, Glas/Keramik, Erde/Gras/Sand, weiche Naturteile), räumlicher Entfernungsdämpfung (man hört nur nahe Ereignisse), sanftem **Springbrunnen-Plätschern** in der Nähe (skaliert mit Stärke `1–3`) sowie **leisem, harmonischem Spinnen-Summen & Beatboxing** (F-Dur-Pentatonik im gemeinsamen Tempo: Gelb = Sopran, Rot = Alt, Blau = Bass, Lila = sanftes Beatboxing mit Pausen; die nachtaktive Leuchtspinne und schlafende Kokons bleiben still).
  - **Miniatur-Figur-Customizer:** Das Design-Icon zeigt die eigene aktuelle Figur in klein; beim Klicken klappt ein Icon-Panel auf mit **sprechenden Kategorie-Symbolen** (T-Shirt, Hose, Gesicht — auch ohne Lesen sofort verständlich) für Pulloverfarbe, Hut-/Hosenfarbe, Hautton, Hut-Stil (`cap`, `crown`, `beanie`, `ears`, `none`) und Gesicht (`smile`, `glasses`, `blush`, `star`).
  - **Spinnen-Icon:** Das Spinnen-Icon oben links ruft ausschließlich die eigene Spinne her (`0/1` vor Adoption, farbiger Punkt nach Adoption). Das **Befehls-Popover** (Auftrag, Schleife, Streicheln, Folgen/Warten, Freilassen) öffnet sich per Klick **direkt bei der eigenen Spinne in der 3D-Welt** und schließt sich nach einem Kommando automatisch wieder.
  - **Mouse-Over-Tooltips** für alle Schaltflächen, Hotbar-Kacheln, Crafting-Rezepte, Customizer-Optionen, Spinnen-Befehle und Steuerpfeile (nur für Mauszeiger, ohne Text-Menüs).
  - **Vollbild-Schaltfläche:** Oben rechts sitzt ein eigenes Vollbild-Icon (ein-/ausklappen mit lokalisierten Tooltips; blendet sich automatisch aus, falls der Browser keine Fullscreen-API unterstützt).
  - **Info-Modal (`ⓘ`):** Unauffälliges Icon oben rechts mit MIT-Lizenzhinweis, Kontakt (`code@ctof.eu`), Links zu `impressum.html` sowie `datenschutz.html` (beide mit `noindex`), Sprachwahl (36 Sprachen), **Welt-Generator** (inkl. optionalem **Nachtmodus**; funktioniert in Einzelspieler, Browser-P2P-Host und lokalem LAN-Host via `POST /api/host/new-world`) und **host-gesteuertem Schlafenszeit-Modus** (`Aus` / `1×` / `2× Dämmerung` mit dezentem Mond-Badge oben rechts).

## 4. Welt, Ressourcen & Crafting
- **Block-, Blumen- & Spielobjekt-Typen:** Luft, Gras (nur **Erde** im Inventar — Abbauen von Gras liefert Erde, und offen liegende Erde bewächst sich von selbst wieder mit Gras nach `8 s`, auch unter durchlässigen Bauteilen), Erde, Sand, Stein, **begehbare, driftende Wolke** (`cloud`, wandert sanft `+1 X` weiter; im Umkreis von **`5` Blöcken** um Hindernisse, Figuren oder Ballons bleibt sie hängen, alles darüber hinaus löst sich und treibt weiter — treffen zwei Wolken aufeinander, fusionieren sie nahtlos; löst sich am Weltrand auf und bildet sich mit freiem Sicherheitsabstand frisch nach — selten (`~10 %`) als elegante lange Wolkenfahne; anmalbar per Pinsel), **Sprudelquelle** (`water`), fließendes Wasser (`water_flow`), **schlanke Bäume** aus eigenem Baumstamm-Block (`tree_trunk`) mit **luftiger Blätterkrone** (`leaves`, Alpha-Cutout ohne Fenster-Artefakte; Abbauen eines Baums liefert **Holzblöcke** `wood`, die sich optisch und als Icon klar vom Baum unterscheiden; ohne Stamm lösen sich die Blätter auf und werfen **Baum-Setzlinge** `sapling` ab, die auf Gras/Erde nach `45 s` wieder zum Baum heranwachsen), **Holz-Bauteile** (**Wand** `wood_wall`: einzeln eine schlanke Säule, verbindet sich automatisch zu geraden Wänden, Ecken und Kreuzungen; **Fenster** `wood_window` (benachbarte coplanare Fenster verschmelzen zu **großzügigen 3D-Rechteckfenstern** mit Außenrahmen und voller Oberkante zum einfachen Daraufbauen), **2-Block-hohe auf-/zuklappbare Bogen-Tür** `wood_door` mit durchgehendem `1,6`-Türblatt und `0,4`-Rundbogen-Rahmen — **zwei nebeneinander liegende Türen** verbinden sich automatisch zu einer synchron öffnenden **Flügeltür** mit breitem Bogen und innen liegenden Klinken; **3D-Treppe** `wood_stairs`, kluge 3-stufige Auto-Ausrichtung), Leiter (`ladder`), **Kletter-Seil** (`rope`, hängt beim Platzieren komplett bis zum nächsten Boden nach unten), **`2×2` Hüpf-Netz / Trampolin** (`web_trampoline`, zentriert beim Betreten sanft nach innen, etwas ruhigere/niedrigere Sprünge, Platz für mehrere Kinder gleichzeitig, ruhige rausgezoomte Sprung-Kamera ohne Wackeln sowie eigene **Sprung-Trick-Leiste** mit `frontflip` um den Körperschwerpunkt, `spin`, `star`, `exit` — bis zu **zwei verschiedene Tricks** lassen sich kombinieren und lösen am **höchsten Punkt** des Sprungs aus), **Blumenvase** (`flower_vase`, zerfällt beim Abbauen wieder in 4 Einzelblumen), **Schlafsack** (`sleeping_bag`, Klick zum Einkuscheln mit Sternchen & automatischem Aufwachen beim Bewegen), **Boomerang** (`boomerang`, fliegt im Bogen zurück, wird nie verbraucht und lässt **Ballons sicher zerplatzen**), **Leuchtpilz** (`glow_mushroom`, nur im Nachtmodus, `25 s` Taschenlampe), **Glühwürmchenlampe** (`firefly_lamp`, leuchtet dauerhaft in der Hand und platziert) sowie **Blumen in 4 Farben** (`Rot, Gelb, Blau, Lila`, gepflückte Blumen wachsen in derselben Farbe woanders wieder nach). *(Gummibäume und rohe Seide wurden entfernt; alte Saves migrieren `rubber_tree` automatisch auf `wood`.)*
- **Wasserphysik (Sprudelquellen-Modell mit einstellbarer Stärke):**
  - Wasser kommt **ausschließlich** aus animierten **Sprudelquellen** (`water`, max. `8`) — steingefasste Springbrunnen-Blöcke mit aufsprudelnder Wassersäule und bogenförmigen Tröpfchen.
  - **Kurzer Klick** auf eine Sprudelquelle schaltet die **Stärke in 3 Stufen** um: **Klein (`8`) → Mittel (`20`) → Stark (`36` Wasserblöcke)** — direkt sichtbar an Strahlhöhe und Tröpfchen-Weite.
  - Jede Quelle verteilt ihr festes **Wasser-Budget** per deterministischer Gravity-First-BFS: schmale gebaute Gräben/Kanäle fließen weit und gleichmäßig, tiefe Gruben oder Höhlen überfluten niemals unkontrolliert. Dämme lenken das Budget sofort um, das Entfernen der Quelle trocknet ihren Kanal sauber aus.
  - Einheitliche flache Kanaloberfläche (`0.78` Blockhöhe) ohne hässliche Stufenkanten; Sleep-on-Equilibrium (0 CPU im Ruhezustand).
- **Starterwelt (Default `112×112×24`, `7×7` Chunks, Zufalls-Seed):** Deterministischer Seed-Generator mit **Zufalls-Seed als Default**, steuerbar per URL (`?seed=`, `?size=3|5|7|9`, `?clouds=0|1`), CLI (`--seed`, `--size`, `--clouds`, `--no-clouds`) oder im **`ⓘ`-Modal**. Landmarks (Aussichtsklippe mit Leiter, begehbare Starter-Höhle, **Sprudelquellen-Becken mit sandigem Starter-Kanal** und Plansch-Pfütze, Mini-Schlucht) drehen/variieren seed-abhängig um die großzügige zentrale Bauwiese, gerahmt von sanften Außenrändern. **4-farbige Blumenbeete**, locker verteilte schlanke Holzbäume, **7 frei herumlaufende Spinnen** und optionale **begehbare Wolkeninseln** (`y = 15..17`, per Ballon erreichbar). Der Sonnen-Schatten wandert weich mit der Figur mit.
- **Crafting & Farben mischen:** Inventar-gestützte Rezept-Vorschläge im Vollbild-Inventar (`2× Holz → 2× Leiter`, `1× Holz → 2× Holz-Wand`, `1× Holz → 2× Holz-Fenster`, `2× Holz → 1× Holz-Tür`, `2× Holz → 2× Holz-Treppe`, **`2× Holz → 1× Boomerang`**, **`1× Farbbasis + 1× Blume → 3× Farbe`** in Rot/Gelb/Blau/Lila). Auto-Tool-Auswahl je nach Anwendung.
- **Ballon:** Einheitlicher Ballon (`silk_balloon`) mit Auftrieb, sanfter 3D-Steuerung und optionalem Einfärben per Pinsel.
- **Keine Geysire** im Scope.

## 5. Spinnen, Nachtmodus & Begrenzungen
- **8 frei herumlaufende Tag-Spinnen-Charaktere (zufällige Lieblingsblumen-Farbe, Hut/Frisur = Talent):**
  - Alle Spinnen wandern frei über die Wiesen (keine statischen Netze, kein Seidenball-Spam).
  - **4 Farben** (`Rot, Gelb, Blau, Lila`) werden **zufällig** verteilt und zeigen sofort, mit welcher **Blume** die Spinne angefüttert werden muss; ist die passende Blume im Inventar, reicht ein **direkter Klick auf die Spinne** (ohne vorherige Blumen-Auswahl). Bei fehlender Blume erscheint über der Spinne eine **Wunschdenkblase mit der gewünschten Blume** (die Spinne wendet sich dabei kurz dem Kind zu).
  - **Natürliche Bewegung (kein Hüpfen):** Spinnen brauchen zum **senkrechten Hochklettern** eine echte feste Wand (kein `cloud`, keine schwebenden Blätter/Baumkronen — etwa Stein oder einen Holzstamm; Kopf immer gerade nach oben, Unterseite flach an der gekletterten Wand). An Kanten lassen sie sich **an einem sichtbaren Seidenfaden nach unten ab**; sind sie erst einmal auf einer **Wolke** oder in einer **Baumkrone**, können sie sich dort frei bewegen.
  - **Liebevolle Interaktions-Animationen & Strauß-Geschenk:** Beim Anfüttern **kniet die Figur nieder und präsentiert die Blume** (`approach → sniff → eat → joy` mit Herzchen). Auftrag geben, Abliefern und Freilassen sind ebenfalls animiert. Gestreichelte, unbeschäftigte Hausspinnen sammeln eigenständig 4 verschiedene Blumen und bringen sie als **`flower_vase`** (Blumenvase mit Wasser) zurück!
  - **Auftragsschleife:** Im Spinnen-Befehlsfenster lässt sich jeder Auftrag über das Schleifen-Symbol automatisch wiederholen (mit kurzer Pause nach dem Abliefern).
  - **8 Tag-Charaktere mit eigenem 3D-Hut** & sichtbarem **Werkeln am Rohstoff-Ort**:
    1. **Hüpf-Netz / Trampolin** *(ohne Hut, ~3,5 s)* — Baum/Wiese
    2. **Farbbasis (`2×`)** *(Maler-Baskenmütze, ~4,5 s)* — Blumen/Wasser
    3. **Kletter-Seile (`3×`)** *(Entdecker-Kappe, ~5 s)* — Baum/Holz
    4. **Seiden-Fächer** *(Schleifchen, ~6,5 s)* — Baum/Wiese (schaltet horizontale Ballon-Steuerung frei)
    5. **Schlafsack** *(Bommel-Schlafmütze, ~8 s)* — Blumen/Wiese
    6. **Ballon** *(Fliegerbrille, ~9,5 s)* — Baum/Wiese
    7. **Sprudelquelle** *(blaue Tropfen-Krone, ~11 s)* — Stein/Sand
    8. **Holzsammler** *(gelber Bauhelm `hardhat`, ~7 s)* — fällt Stück für Stück einen Baum, hält kurz inne und pflanzt dann sichtbar animiert einen Setzling nach!
- **Tag-/Nacht-Modus (Default: AN, abschaltbar im `ⓘ`-Modal, `?night=0` oder `--no-night`):**
  - Spielstart ist vormittags (`~4–5 min` bis zur ersten Dämmerung). Ohne Nachtmodus bleiben Tag-Hausspinnen dauerhaft treu; es gibt keine Leuchtspinne, keine Leuchtpilze, keine Glühwürmchen und keinen Nachtballon.
  - **8-Minuten-Zyklus** (`5:00` Tag, `0:30` Dämmerung, `2:00` Nacht, `0:30` Morgen). Gemütliches, mondbeschienenes Blau draußen (niemals unheimlich schwarz), aber **spürbar dunklere Tunnel & geschlossene Häuser** (`skyLight`), sodass **Glühwürmchenlampen** echten Mehrwert haben.
  - **Schlaf-Beschleunigung (`18×`):** Wenn alle verbundenen Spieler in Dämmerung/Nacht schlafen, vergeht die Nacht sanft beschleunigt.
  - **Spinnen-Nachtritual:** Zur Dämmerung verabschieden sich Tag-Haustiere (1-Tages-Regel), die Spinnen versammeln sich zentral, stricken gemeinsam einen großen **`nightBalloon`**, binden ihn **fest am Boden** an (kein Auf-und-Ab-Wehen) und hängen **komplett verschlossen in ruhigen, ganz leicht schaukelnden Kokons** darunter. Morgens löst sich die Leine, der Ballon schwebt davon und die Spinnen seilen sich ab. Wird der Nachtballon (z. B. per Boomerang) zerplatzt, sind die geweckten Spinnen bis zum nächsten Abend müde/grummelig (`spiderGrumpy`-Denkblase).
  - **Nachtaktive Leuchtspinne (`glow`, Heiligenschein-Hut `glow_halo`):** Schläft tagsüber in einem Kokon am Baum (fällt der Baum, fällt der Kokon animiert zu Boden), schlüpft zur Dämmerung, wird mit **`glow_mushroom`** (`25 s` Taschenlampe) angefüttert und **fängt echte, ortsfeste Glühwürmchen** für die dauerhaft leuchtende **`firefly_lamp`** (tagsüber draußen automatisch weggesteckt; leuchtet nachts sowie in Tunneln/geschlossenen Häusern!).
- **Schlafenszeit-Modus (Safe-Exit):** Host-/Einzelspieler-gesteuert (`Aus` / `1×` / `2× Dämmerung` im `ⓘ`-Modal; aktiviert den Nachtmodus automatisch). Bei Erreichen der Ziel-Dämmerung werden alle Spieler sanft schlafen gelegt, Eingaben gestoppt, die Welt automatisch gespeichert und ein ruhiger **„Gute Nacht!"-Overlay** (inkl. optionalem `.spinnenland.json`-Export) angezeigt.
- **Haustier-Regel & Freilassen:** Jeder Spieler darf maximal **1** persönliche Spinne haben und kann sie jederzeit wieder **freilassen** (sie wandert dann mit Farbe & Hut weiter frei in der Welt).
- **Mitfliegen am Seidenfaden:** Wenn die Spinne im Modus `Folgen` mit dem Ballon mitfliegt, wirft sie einen sichtbaren Seidenfaden zur Figur und hängt leicht pendelnd darunter.

## 6. Speicher- & Ladeformat (`spinnenland-save`)
- **Format:** JSON (`.spinnenland.json`) mit `format: "spinnenland-save"`, `version: 1` und Palette-Mapping für Chunk-RLE-Daten.
- **Inhalt:** Welt-Seed, Chunk-Größe, Palette, RLE-Chunks, optionale `waterLevels`, `fountainStrengths` (`1..3`), `blockColors`, `blockRotations` (feste Ausrichtung von Türen/Fenstern/Leitern/Treppen) und `openDoors` (offene Holz-Türen; abwärtskompatibel; entferntes `rubber_tree` wird auf `wood` migriert), Spieler-Looks & Positionen, persönliche/freie Spinnen (inkl. Farbe, Rolle, Hut), Ballons.
- **Browser-Einzelspieler-Autosave:** Ohne explizite URL-Weltparameter speichert der Browser-Einzelspieler die Welt still in **`IndexedDB`** (`spinnenland-local`, alle `15 s` sowie bei `pagehide`, `visibilitychange`, Schlafenszeit-Ende, Import & Neuerstellung) und stellt sie beim nächsten Öffnen automatisch wieder her.
- **Host-Save-Verhalten:**
  - Periodisches Autosave in Temp-Datei (`.tmp`).
  - Sauberes Ende schreibt finalen Snapshot und räumt Temp-Datei auf.
  - Absturz-Erkennung beim Neustart bietet Wiederherstellung des neueren Autosaves an.

## 7. Festgelegte v1-Werte & Nicht-Ziele
- **Festgelegte v1-Konstanten (`shared/src/constants.ts`):**
  - Welt: Default `112×112×24` (`CHUNK_SIZE = 16`, `7×7` Chunks; konfigurierbar `3×3` / `5×5` / `7×7` / `9×9`), `PLAYER_HEIGHT = 1.2`, Tick-Rate `15 Hz`.
  - Aktionsradien: Platzieren/Abbauen/Interagieren `4.5`.
  - Eingabe: Hold-to-Mine `450 ms`, Doppelklick-Fenster `350 ms`, Auto-Fallback nach `5` blockierten Aktionen in `15 s` oder `20 s` Inaktivität nach Fehlschlag.
  - Spinnen/Blumen: max. `1` persönliche Spinne (freilassbar), `8` freie Tag-Rollen + `1` optionale Nacht-Leuchtspinne, `4` Blumen-/Malfarben (`Rot, Gelb, Blau, Lila`).
  - Nachtmodus & Wolken: `DAY_NIGHT_CYCLE_MS = 480000` (`8 min`), `GLOW_MUSHROOM_DURATION_MS = 25000` (`25 s`), `BOUQUET_IDLE_DELAY_MS = 45000`, `CLOUD_DRIFT_INTERVAL_MS = 2200`.
  - Wasser/Autosave: max. `8` Sprudelquellen (`water`), 3 Stärken (`8 / 20 / 36` Blöcke Budget), `WADE_SPEED = 3.2`, Gras-Nachwuchs nach `GRASS_GROW_DELAY_MS = 8000`, Setzlings-Wachstum nach `SAPLING_GROW_DELAY_MS = 45000`, `HOTBAR_SLOT_COUNT = 8`, Autosave alle `15 s`.
- **Nicht-Ziele:** Keine Mods, keine Text-Menüs, keine Schadens-/Kampfmechanik, keine Geysire.
