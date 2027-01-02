import './styles.css';
import { Vector3 } from 'three';
import {
  CHUNK_SIZE,
  CRAFTING_RECIPES,
  DOUBLE_CLICK_WINDOW_MS,
  HOLD_MINE_DURATION_MS,
  MINE_RADIUS,
  PLACE_RADIUS,
  PLAYER_PALETTE,
  RECIPE_ORDER,
  SPIDER_COLOR_FLOWER,
  SPIDER_COLOR_HEX,
  WORLD_CHUNKS_X,
  WORLD_CHUNKS_Z,
  WORLD_HEIGHT,
  isFlowerBlock,
} from '@shared/constants';
import { isDualActionTarget, isRotatableBlock } from '@shared/simulation';
import type {
  BlockRotation,
  BlockType,
  CameraMode,
  ItemType,
  PlayerState,
  RecipeId,
  SimEvent,
  SpiderColor,
  SpinnenlandSaveFile,
  WorldSnapshot,
} from '@shared/types';
import { SoundFX } from './audio';
import { ChunkMesher } from './chunkMesher';
import { DemoController } from './demoController';
import { EntitiesRenderer } from './entitiesRenderer';
import { HudUI } from './hud';
import { initI18n } from './i18n';
import { createGameAdapter, type GameAdapter } from './network';
import {
  checkPlacementPreview as evalPlacementPreview,
  ghostShapeForItem,
  hasAnyPaint,
  isPaintableWoodBlock,
  isVoxelInMineRange as checkVoxelInMineRange,
  paintItemToColor,
  resolvePlacementRotation as computePlacementRotation,
  resolvePlacementTarget as computePlacementTarget,
  type PlacementQueryContext,
} from './placementHelper';
import { GameScene, type RayHitResult } from './scene';
import { ClientConfigStore } from './config/clientConfig';
import { createVoxelMaterials, setCutawayOpacity, setFlowerEmissiveForNight } from './textures';
import { ScreenWakeLockManager } from './wakeLock';

async function bootstrap(): Promise<void> {
  await initI18n();
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud-root') as HTMLElement;

  const gameScene = new GameScene(canvas);
  const materials = createVoxelMaterials();
  const clientConfigStore = new ClientConfigStore();
  const applyClientConfig = () => {
    const cfg = clientConfigStore.get();
    gameScene.setCameraConfig(cfg);
    sound.setAudioConfig(cfg);
    setCutawayOpacity(materials, cfg.camOccludeOpacity);
    forceOcclusionRefresh = true;
  };
  const entities = new EntitiesRenderer(gameScene.scene, materials);
  const sound = new SoundFX();
  const wakeLock = new ScreenWakeLockManager();
  const adapter: GameAdapter = await createGameAdapter();

  const mesher = new ChunkMesher(
    gameScene.scene,
    materials,
    (x, y, z) => adapter.getBlock(x, y, z),
    (x, y, z) => adapter.getBlockColor(x, y, z),
    (x, y, z) => adapter.isDoorOpen(x, y, z),
    (x, y, z) => adapter.getBlockRotation(x, y, z)
  );
  gameScene.onContextRestored(() => {
    if (latestSnapshot) {
      mesher.rebuildAll(latestSnapshot.worldChunksX, latestSnapshot.worldChunksZ);
    }
  });

  let latestSnapshot: WorldSnapshot | null = null;
  let lastWorldSeed: number | null = null;
  let lastSnapshotTick = -1;
  let forceOcclusionRefresh = true;
  applyClientConfig();
  clientConfigStore.subscribe(() => {
    applyClientConfig();
    syncHud();
  });
  let demoStartedAtMs = 0;
  const demo = new DemoController({
    sendCommand: (cmd) => adapter.sendCommand(cmd),
    getBlock: (x, y, z) => adapter.getBlock(x, y, z),
    getSnapshot: () => latestSnapshot,
    getPlayerId: () => adapter.playerId,
    setPlayerIdea: (pid, idea) => entities.setPlayerIdeaBubble(pid, idea),
    getSunDirection: () => gameScene.getSunDirection(),
    getMoonDirection: () => gameScene.getMoonDirection(),
    getConfig: () => clientConfigStore.get(),
  });
  const syncWakeLock = (): void => {
    wakeLock.setDesired(demo.isActive() || adapter.mode === 'p2p-host');
  };
  const stopDemoIfActive = (): boolean => {
    if (!demo.isActive()) return false;
    if (performance.now() - demoStartedAtMs < 250) return false;
    demo.stop();
    syncWakeLock();
    syncHud();
    return true;
  };
  let selectedItem: ItemType | null = null;
  let ghostRotationOffset: BlockRotation = 0;
  let activeBrushColor: SpiderColor | null = null;
  let paintModeActive = false;
  let paintTargetVoxel: { x: number; y: number; z: number } | null = null;

  const exitPaintMode = (): void => {
    paintModeActive = false;
    activeBrushColor = null;
    paintTargetVoxel = null;
  };

  const isFullscreenActive = (): boolean =>
    Boolean(
      document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement
    );
  let buildDownMode = false;
  let cameraMode: CameraMode = 'smart';
  let firstPersonActive = false;
  const colorIndex = 0;

  const isTouchDevice =
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
    navigator.maxTouchPoints > 0;
  let mouseLookActive = false;
  let hasHardwareKeyboard = false;
  let lastFpYawSendMs = 0;
  let lastFpSentYaw = 0;
  let triedAutoFullscreen = false;
  const activeTouchPointers = new Map<number, { x: number; y: number }>();
  let lastPinchDist: number | null = null;
  let lastPinchMidX: number | null = null;
  let lastPinchMidY: number | null = null;

  let hoverClientX = window.innerWidth / 2;
  let hoverClientY = window.innerHeight / 2;
  let hoverHit: RayHitResult = { kind: 'none', point: gameScene.camera.position.clone() };
  let hasWalkableClouds = true;
  let lampPositions: { x: number; y: number; z: number }[] = [];
  let fountainPositions: { x: number; y: number; z: number; strength: 1 | 2 | 3 }[] = [];
  let lastTapTime = 0;
  let lastTapX = 0;
  let lastTapY = 0;

  let pointerDown = false;
  let pointerId: number | null = null;
  let downX = 0;
  let downY = 0;
  let downTime = 0;
  let dragged = false;
  let holdTargetVoxel: { x: number; y: number; z: number } | null = null;
  let holdBalloonId: string | null = null;
  let holdMoveTarget: { x: number; y: number; z: number } | null = null;
  let holdTriggered = false;

  const keysHeld = new Set<string>();
  let lastSentKeyVecX = 0;
  let lastSentKeyVecZ = 0;
  let lastSentFwd = 0;
  let lastSentTurn = 0;
  let lastSentWasFlying = false;
  let lastSentKeyVert = 0;
  let lastJoyActive = false;
  let lastJoySendMs = 0;

  const getLocalPlayer = (): PlayerState | null => {
    if (!latestSnapshot) return null;
    return latestSnapshot.players.find((p) => p.id === adapter.playerId) ?? null;
  };

  const getAvailableRecipes = (inv: Partial<Record<ItemType, number>>): RecipeId[] => {
    return RECIPE_ORDER.filter((id) => {
      const def = CRAFTING_RECIPES[id];
      return Object.entries(def.inputs).every(([k, n]) => (inv[k as ItemType] ?? 0) >= (n ?? 0));
    });
  };

  const getWorldDims = (): { widthX: number; widthZ: number } => ({
    widthX: (latestSnapshot?.worldChunksX ?? WORLD_CHUNKS_X) * CHUNK_SIZE,
    widthZ: (latestSnapshot?.worldChunksZ ?? WORLD_CHUNKS_Z) * CHUNK_SIZE,
  });

  const inWorldBounds = (x: number, y: number, z: number): boolean => {
    const { widthX, widthZ } = getWorldDims();
    return x >= 0 && x < widthX && z >= 0 && z < widthZ && y >= 0 && y < WORLD_HEIGHT;
  };

  const placementCtx: PlacementQueryContext = {
    getBlock: (x, y, z) => adapter.getBlock(x, y, z),
    getBlockRotation: (x, y, z) => adapter.getBlockRotation(x, y, z),
    getWaterSourceCount: () => adapter.getWaterSourceCount(),
    inWorldBounds,
    intersectHorizontalPlane: (cx, cy, yPlane) => gameScene.intersectHorizontalPlane(cx, cy, yPlane),
  };

  const resolvePlacementTarget = (
    clientX: number,
    clientY: number,
    hit: RayHitResult,
    p: PlayerState,
    item: ItemType
  ): { x: number; y: number; z: number } | null =>
    computePlacementTarget(placementCtx, clientX, clientY, hit, p, item, buildDownMode);

  const checkPlacementPreview = (
    p: PlayerState,
    vx: number,
    vy: number,
    vz: number,
    item: ItemType
  ): boolean => evalPlacementPreview(placementCtx, p, vx, vy, vz, item);

  const isVoxelInMineRange = (
    p: PlayerState | null,
    voxel: { x: number; y: number; z: number }
  ): boolean => checkVoxelInMineRange((x, y, z) => adapter.getBlock(x, y, z), p, voxel);

  const resolvePlacementRotation = (
    target: { x: number; y: number; z: number },
    p: PlayerState,
    item: ItemType
  ): BlockRotation =>
    computePlacementRotation(placementCtx, target, p, item, buildDownMode, ghostRotationOffset);

  const hud = new HudUI(hudRoot, {
    onSelectItem(item) {
      sound.unlock();
      exitPaintMode();
      if (item === 'silk_balloon') {
        const p = getLocalPlayer();
        if (p && (p.inventory.silk_balloon ?? 0) >= 1 && !p.ridingBalloonId) {
          adapter.sendCommand({ type: 'deployBalloon' });
        }
        selectedItem = null;
        ghostRotationOffset = 0;
        syncHud();
        return;
      }
      selectedItem = selectedItem === item ? null : item;
      ghostRotationOffset = 0;
      if (selectedItem !== null && isFlowerBlock(selectedItem as BlockType)) {
        adapter.sendCommand({ type: 'smellFlower', flower: selectedItem });
      }
      syncHud();
    },
    onSmellFlower(flower) {
      sound.unlock();
      adapter.sendCommand({ type: 'smellFlower', flower });
    },
    onLureNearbySpider(spiderId, flower) {
      sound.unlock();
      adapter.sendCommand({ type: 'feedSpider', spiderId, flower });
    },
    onSelectBrush(color) {
      sound.unlock();
      if (color === null) {
        exitPaintMode();
        syncHud();
        return;
      }
      const p = getLocalPlayer();
      const inv = p?.inventory ?? {};
      if ((inv[`paint_${color}` as ItemType] ?? 0) <= 0) {
        return;
      }
      if (paintTargetVoxel && p) {
        const dist = Math.hypot(
          paintTargetVoxel.x + 0.5 - p.x,
          paintTargetVoxel.y + 0.5 - (p.y + 0.6),
          paintTargetVoxel.z + 0.5 - p.z
        );
        if (dist <= PLACE_RADIUS + 1.5) {
          adapter.sendCommand({
            type: 'paint',
            targetType: 'block',
            x: paintTargetVoxel.x,
            y: paintTargetVoxel.y,
            z: paintTargetVoxel.z,
            color,
          });
          paintTargetVoxel = null;
          selectedItem = null;
          paintModeActive = true;
          activeBrushColor = color;
          syncHud();
          return;
        }
        paintTargetVoxel = null;
      }
      selectedItem = null;
      paintModeActive = true;
      activeBrushColor = activeBrushColor === color ? null : color;
      syncHud();
    },
    onExitPaintMode() {
      sound.unlock();
      exitPaintMode();
      syncHud();
    },
    onToggleControlMode() {
      sound.unlock();
      if (firstPersonActive) {
        exitFirstPerson();
      } else {
        enterFirstPerson();
      }
    },
    onToggleBuildDown() {
      sound.unlock();
      buildDownMode = !buildDownMode;
      syncHud();
    },
    onToggleCameraMode() {
      sound.unlock();
      if (firstPersonActive) {
        exitFirstPerson();
      } else {
        enterFirstPerson();
      }
    },
    onResetCamera() {
      sound.unlock();
      if (firstPersonActive) exitFirstPerson();
      gameScene.resetCamera(getLocalPlayer()?.yaw);
      cameraMode = 'smart';
      syncHud();
    },
    onSetLook(patch) {
      sound.unlock();
      adapter.sendCommand({ type: 'setLook', ...patch });
      syncHud();
    },
    onCallSpider() {
      sound.unlock();
      adapter.sendCommand({ type: 'callSpider' });
      sound.playSpider();
    },
    onPetSpider() {
      sound.unlock();
      adapter.sendCommand({ type: 'petSpider' });
      sound.playSpider();
    },
    onSetSpiderMode(mode) {
      sound.unlock();
      adapter.sendCommand({ type: 'setSpiderMode', mode });
      sound.playSpider();
    },
    onCommandSpiderWork() {
      sound.unlock();
      adapter.sendCommand({ type: 'commandSpiderWork' });
      sound.playSpider();
    },
    onSetSpiderLoop(loop) {
      sound.unlock();
      adapter.sendCommand({ type: 'setSpiderLoop', loop });
      sound.playSpider();
    },
    onReleaseSpider() {
      sound.unlock();
      adapter.sendCommand({ type: 'releaseSpider' });
      sound.playSpider();
    },
    onToggleMute() {
      sound.setMuted(!sound.muted);
      syncHud();
    },
    onToggleFullscreen() {
      sound.unlock();
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitExitFullscreen?: () => Promise<void> | void;
      };
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        if (doc.exitFullscreen) {
          void doc.exitFullscreen().catch(() => {});
        } else {
          doc.webkitExitFullscreen?.();
        }
      } else {
        if (el.requestFullscreen) {
          void el.requestFullscreen().catch(() => {});
        } else {
          el.webkitRequestFullscreen?.();
        }
      }
      syncHud();
    },
    onCraft(recipeId) {
      sound.unlock();
      adapter.sendCommand({ type: 'craft', recipeId });
    },
    async onExportSave() {
      sound.unlock();
      const save = await adapter.exportSave();
      const blob = new Blob([JSON.stringify(save, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'spinnenland.spinnenland.json';
      a.click();
      URL.revokeObjectURL(url);
      sound.playPickup();
    },
    async onImportSave(file) {
      sound.unlock();
      try {
        const text = await file.text();
        const save = JSON.parse(text) as SpinnenlandSaveFile;
        await adapter.importSave(save);
        sound.playCraft();
      } catch {
        sound.playReject();
      }
    },
    getVolumes() {
      return sound.getVolumes();
    },
    onSetVolume(channel, value) {
      sound.unlock();
      sound.setVolume(channel, value);
    },
    async onOpenQr() {
      await adapter.refreshSession();
      syncWakeLock();
      syncHud();
    },
    onStartDemo() {
      sound.unlock();
      selectedItem = null;
      exitPaintMode();
      hud.closeModals();
      demoStartedAtMs = performance.now();
      demo.start();
      syncWakeLock();
      syncHud();
    },
    onExitDemo() {
      if (demo.isActive()) {
        demo.stop();
        syncWakeLock();
        syncHud();
      }
    },
    onRetryP2p() {
      void adapter.reconnect?.();
    },
    onPlaySolo() {
      adapter.dispose();
      const u = new URL(window.location.href);
      u.searchParams.delete('p2p');
      window.location.href = u.toString();
    },
    async onCleanupDisconnected() {
      await adapter.cleanupDisconnected();
      syncHud();
    },
    async onNewWorld(opts) {
      sound.unlock();
      if (adapter.createNewWorld) {
        selectedItem = null;
        exitPaintMode();
        await adapter.createNewWorld(opts);
        gameScene.resetCamera();
        sound.playCraft();
        syncHud();
      }
    },
    onSetBedtimeMode(dusks) {
      sound.unlock();
      adapter.sendCommand({ type: 'setBedtimeMode', dusks });
    },
    onUpdateWorldConfig(patch) {
      sound.unlock();
      adapter.sendCommand({ type: 'updateWorldConfig', patch });
    },
    onUpdateClientConfig(patch) {
      clientConfigStore.update(patch);
    },
    onResetClientConfig() {
      clientConfigStore.resetAll();
    },
    onMove3d(dx, dy, dz, step) {
      sound.unlock();
      // Map screen-relative horizontal inputs onto camera forward/right vectors
      const fwd = gameScene.getCameraForwardFlat();
      const rightX = -fwd.z;
      const rightZ = fwd.x;
      const worldX = rightX * dx - fwd.x * dz;
      const worldZ = rightZ * dx - fwd.z * dz;
      const me = getLocalPlayer();
      const facingYaw = me?.ridingBalloonId ? gameScene.getCameraYaw() + Math.PI : undefined;
      adapter.sendCommand({ type: 'move3d', dx: worldX, dy, dz: worldZ, step, facingYaw });
    },
    onDismountBalloon() {
      sound.unlock();
      adapter.sendCommand({ type: 'dismountBalloon' });
    },
    onDiveStart() {
      sound.unlock();
      adapter.sendCommand({ type: 'move3d', dx: 0, dy: -1, dz: 0, step: true });
    },
    onPerformAirTrick(trick) {
      sound.unlock();
      const fwd = gameScene.getCameraForwardFlat();
      adapter.sendCommand({ type: 'performAirTrick', trick, dirX: fwd.x, dirZ: fwd.z });
    },
  });

  const refreshFountains = (): void => {
    const { widthX, widthZ } = getWorldDims();
    const positions: { x: number; y: number; z: number; strength: 1 | 2 | 3 }[] = [];
    const lamps: { x: number; y: number; z: number }[] = [];
    for (let y = 0; y < WORLD_HEIGHT; y++) {
      for (let z = 0; z < widthZ; z++) {
        for (let x = 0; x < widthX; x++) {
          const b = adapter.getBlock(x, y, z);
          if (b === 'water') {
            positions.push({ x, y, z, strength: adapter.getFountainStrength(x, y, z) });
          } else if (b === 'firefly_lamp') {
            lamps.push({ x, y, z });
          }
        }
      }
    }
    lampPositions = lamps;
    fountainPositions = positions;
    entities.setFountains(positions);
  };

  const refreshCloudVisibility = (): void => {
    const { widthX, widthZ } = getWorldDims();
    let foundCloud = false;
    for (let y = 12; y < WORLD_HEIGHT && !foundCloud; y++) {
      for (let z = 0; z < widthZ && !foundCloud; z++) {
        for (let x = 0; x < widthX; x++) {
          if (adapter.getBlock(x, y, z) === 'cloud') {
            foundCloud = true;
            break;
          }
        }
      }
    }
    hasWalkableClouds = foundCloud;
    gameScene.setDecorativeCloudsVisible(!foundCloud);
  };

  const syncHud = (): void => {
    const p = getLocalPlayer();
    const inv = p?.inventory ?? {};
    const session = adapter.getSession();
    const frozenCount = latestSnapshot
      ? latestSnapshot.players.filter((pl) => !pl.connected && pl.frozen).length
      : session.frozenCount;
    const connectedPlayers = latestSnapshot
      ? latestSnapshot.players.filter((pl) => pl.connected && !pl.frozen).length
      : 1;
    const connectedClients =
      session.mode === 'p2p-host'
        ? Math.max(session.peerCount ?? 0, Math.max(0, connectedPlayers - 1))
        : Math.max(0, connectedPlayers - 1);

    const mySpider = latestSnapshot && p?.personalSpiderId
      ? latestSnapshot.personalSpiders.find((s) => s.id === p.personalSpiderId) ?? null
      : null;

    if (activeBrushColor !== null && (inv[`paint_${activeBrushColor}` as ItemType] ?? 0) <= 0) {
      activeBrushColor = null;
    }
    if (paintModeActive && !hasAnyPaint(inv)) {
      exitPaintMode();
    }
    let nearbyLurableSpider: { spiderId: string; color: SpiderColor; flower: ItemType } | null = null;
    if (latestSnapshot && p && !demo.isActive() && !p.personalSpiderId && !p.ridingBalloonId) {
      const nb = latestSnapshot.nightBalloon;
      const dayNow = latestSnapshot.dayCount ?? 1;
      let bestDist = 5.2;
      for (const ws of latestSnapshot.worldSpiders) {
        if ((ws.grumpyUntilDay ?? 0) > dayNow) continue;
        if (nb && nb.phase === 'floating' && nb.spiderIds.includes(ws.id)) continue;
        const color = ws.spiderColor ?? 'purple';
        const flower = SPIDER_COLOR_FLOWER[color];
        if ((inv[flower] ?? 0) < 1) continue;
        const d = Math.hypot(ws.x - p.x, ws.y - p.y, ws.z - p.z);
        if (d <= bestDist) {
          bestDist = d;
          nearbyLurableSpider = { spiderId: ws.id, color, flower };
        }
      }
    }

    let canDive = false;
    if (p && p.inWater && !p.diving && !p.ridingBalloonId) {
      const ix = Math.floor(p.x);
      const iz = Math.floor(p.z);
      let topY = Math.floor(p.y + 0.15);
      while (topY + 1 < WORLD_HEIGHT) {
        const ab = adapter.getBlock(ix, topY + 1, iz);
        if (ab === 'water' || ab === 'water_flow') topY++;
        else break;
      }
      let depth = 0;
      for (let cy = topY; cy >= 0; cy--) {
        const b = adapter.getBlock(ix, cy, iz);
        if (b === 'water' || b === 'water_flow') depth++;
        else break;
      }
      canDive = depth >= 2;
    }

    syncWakeLock();
    hud.update({
      selectedItem,
      activeBrushColor,
      paintModeActive,
      inventory: inv,
      availableRecipes: getAvailableRecipes(inv),
      buildDownMode,
      cameraMode,
      isTouchDevice,
      mouseLookActive,
      colorIndex: p?.look.colorIndex ?? colorIndex,
      playerLook: p?.look ?? PLAYER_PALETTE[0],
      hasPersonalSpider: Boolean(p?.personalSpiderId),
      spiderLevel: mySpider?.level ?? 0,
      spiderMode: mySpider?.mode ?? 'follow',
      spiderColorHex: mySpider?.spiderColor ? SPIDER_COLOR_HEX[mySpider.spiderColor] : (mySpider?.color ?? null),
      spiderRole: mySpider?.role,
      spiderWorkState: mySpider?.workState,
      spiderWorkProgress: mySpider?.workProgress,
      spiderLoopWork: Boolean(mySpider?.loopWork),
      hasSilkFan: (inv.silk_fan ?? 0) >= 1,
      muted: sound.muted,
      isFullscreen: isFullscreenActive(),
      sessionMode: session.mode,
      sessionConnected: session.connected ?? true,
      peerCount: session.peerCount ?? 0,
      connectedClients,
      isHostAdmin: session.isHostAdmin,
      p2pPhase: session.p2pPhase,
      relayCount: session.relayCount,
      p2pError: session.p2pError,
      roomCode: session.roomCode,
      joinUrl: session.joinUrl,
      qrSvg: session.qrSvg,
      frozenCount,
      worldSeed: latestSnapshot?.seed ?? session.seed ?? 0,
      worldSizeChunks: latestSnapshot?.worldChunksX ?? session.sizeChunks ?? WORLD_CHUNKS_X,
      walkableClouds: session.walkableClouds ?? hasWalkableClouds,
      nightMode: latestSnapshot?.nightMode ?? session.nightMode ?? true,
      dayTime: latestSnapshot?.dayTime ?? 0.15,
      demoMode: demo.isActive(),
      bedtime: latestSnapshot?.bedtime ?? null,
      worldConfig: latestSnapshot?.worldConfig,
      clientConfig: clientConfigStore.get(),
      atChasmEdge: Boolean(p?.atChasmEdge),
      onTrampolineJump: Boolean(p?.onTrampolineJump),
      activeTrampolineTricks: Array.from(
        new Set(
          (p?.pendingAirTrick || p?.pendingAirTrick2
            ? [p?.pendingAirTrick, p?.pendingAirTrick2]
            : [p?.airTrick, p?.airTrick2]
          ).filter((x): x is 'frontflip' | 'spin' | 'star' => Boolean(x))
        )
      ),
      nearbyLurableSpider,
      isFlying: Boolean(p?.ridingBalloonId),
      isDiving: Boolean(p?.diving),
      isSubmerged: Boolean(p?.diving || p?.submerged),
      canDive,
      hasHardwareKeyboard,
    });
  };

  const spatialVolume = (x: number, y: number, z: number, maxDist = 14): number => {
    const me = getLocalPlayer();
    if (!me) return 1;
    const d = Math.hypot(x - me.x, y - me.y, z - me.z);
    if (d >= maxDist) return 0;
    const att = 1 - d / maxDist;
    return att * att;
  };

  const handleEvents = (events: SimEvent[]): void => {
    for (const ev of events) {
      if (ev.type === 'bedtimeReached') {
        hud.closeModals();
        sound.playSpider();
        continue;
      }
      if (ev.type === 'spiderPlantedSapling') {
        const vol = spatialVolume(ev.x + 0.5, ev.y + 0.5, ev.z + 0.5);
        if (vol > 0.03) sound.playBlockSound('place', 'sapling', vol);
        entities.triggerSaplingPlanted(ev.x, ev.y, ev.z);
        continue;
      }

      const isLocal = ev.playerId === adapter.playerId;

      // World-positioned events are audible (and balloon pops visible) for nearby players!
      if (ev.type === 'placed') {
        const vol = isLocal ? 1 : spatialVolume(ev.x + 0.5, ev.y + 0.5, ev.z + 0.5);
        if (vol > 0.03) sound.playBlockSound('place', ev.block, vol);
        continue;
      }
      if (ev.type === 'mined') {
        const vol = isLocal ? 1 : spatialVolume(ev.x + 0.5, ev.y + 0.5, ev.z + 0.5);
        if (vol > 0.03) sound.playBlockSound('mine', ev.block, vol);
        entities.spawnMaterialBurst(ev.x + 0.5, ev.y + 0.5, ev.z + 0.5, ev.block, 9);
        entities.triggerPlayerMineSwing(ev.playerId, performance.now() / 1000);
        continue;
      }
      if (ev.type === 'doorToggled') {
        const vol = isLocal ? 1 : spatialVolume(ev.x + 0.5, ev.y + 0.5, ev.z + 0.5);
        if (vol > 0.03) sound.playBlockSound('place', 'wood_door', vol);
        continue;
      }
      if (ev.type === 'fountainToggled') {
        const vol = isLocal ? 1 : spatialVolume(ev.x + 0.5, ev.y + 0.5, ev.z + 0.5);
        if (vol > 0.03) sound.playSplash(vol);
        refreshFountains();
        continue;
      }
      if (ev.type === 'balloonPopped') {
        const vol = isLocal ? 1 : spatialVolume(ev.x, ev.y, ev.z, 18);
        if (vol > 0.03) {
          sound.playPop(vol);
          entities.triggerBalloonPop(ev.x, ev.y, ev.z, ev.color);
        }
        continue;
      }

      if (!isLocal) continue;
      switch (ev.type) {
        case 'balloonPlaced':
          sound.playPlace();
          break;
        case 'balloonCollected':
          sound.playMine();
          break;
        case 'jumped':
          sound.playJump();
          break;
        case 'bounced':
          sound.playBounce();
          break;
        case 'trickPerformed':
          sound.playTrick();
          break;
        case 'crafted':
          sound.playCraft();
          break;
        case 'spiderWorkDone':
          entities.triggerSpiderInteraction('deliver', ev.playerId, ev.spiderId, '#ffca28', ev.item);
          sound.playCraft();
          break;
        case 'spiderAdopted':
          entities.triggerSpiderInteraction(
            'joy',
            ev.playerId,
            ev.spiderId,
            SPIDER_COLOR_HEX[ev.flowerColor ?? 'purple']
          );
          sound.playSpider();
          break;
        case 'spiderOrdered':
          entities.triggerSpiderInteraction('order', ev.playerId, ev.spiderId, '#ce93d8', ev.item);
          sound.playSpider();
          break;
        case 'spiderReleased':
          entities.triggerSpiderInteraction('release', ev.playerId, ev.spiderId, '#f48fb1');
          sound.playSpider();
          break;
        case 'spiderPetted':
          entities.triggerSpiderInteraction('release', ev.playerId, ev.spiderId, '#ff80ab');
          sound.playSpider();
          break;
        case 'spiderWantedFlower':
          entities.showSpiderWantedFlower(ev.spiderId, ev.color);
          sound.playSpider();
          break;
        case 'spiderGrumpy':
          entities.showSpiderGrumpy(ev.spiderId);
          sound.playReject();
          break;
        case 'painted':
          sound.playPlace();
          break;
        case 'boomerangThrown':
          sound.playWhoosh();
          break;
        case 'saplingDropped':
          sound.playPickup();
          break;
        case 'rejected':
          sound.playReject();
          if (ev.reason === 'no_fan') {
            hud.pulseSpiderHint();
          }
          break;
        case 'chasmStop':
          break;
      }
    }
  };

  adapter.onSnapshot((snapshot, dirtyChunks) => {
    if (dirtyChunks !== null) {
      forceOcclusionRefresh = true;
    }
    const isWorldReset =
      lastWorldSeed !== null &&
      (snapshot.seed !== lastWorldSeed || snapshot.tick < lastSnapshotTick);
    lastWorldSeed = snapshot.seed;
    lastSnapshotTick = snapshot.tick;
    latestSnapshot = snapshot;
    const nightChanged = mesher.setNightMode(Boolean(snapshot.nightMode ?? true));
    if (dirtyChunks === 'all' || nightChanged) {
      mesher.rebuildAll(snapshot.worldChunksX, snapshot.worldChunksZ);
      refreshFountains();
      refreshCloudVisibility();
    } else if (dirtyChunks && dirtyChunks.length > 0) {
      mesher.rebuildChunks(dirtyChunks);
      refreshFountains();
    }
    if (isWorldReset) {
      const meNow = snapshot.players.find((pl) => pl.id === adapter.playerId);
      gameScene.resetCamera(meNow?.yaw);
    }
    if (snapshot.events.length > 0) {
      handleEvents(snapshot.events);
    }
    // Auto-return to pointer when the currently selected item or brush paint becomes empty
    if (selectedItem !== null) {
      const me = getLocalPlayer();
      if (me && (me.inventory[selectedItem] ?? 0) <= 0) {
        selectedItem = null;
      }
    }
    if (activeBrushColor !== null) {
      const me = getLocalPlayer();
      if (me && (me.inventory[`paint_${activeBrushColor}` as ItemType] ?? 0) <= 0) {
        activeBrushColor = null;
      }
    }
    if (paintModeActive) {
      const me = getLocalPlayer();
      if (me && !hasAnyPaint(me.inventory)) {
        exitPaintMode();
      }
    }
    syncHud();
  });

  adapter.onSessionChange?.(() => syncHud());
  await adapter.start();
  syncHud();

  // Register offline PWA service worker for static/GitHub-Pages deployments (not LAN host)
  if (import.meta.env.PROD && 'serviceWorker' in navigator && adapter.mode !== 'lan') {
    window.addEventListener(
      'load',
      () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {
          // Non-fatal if browser blocks service workers
        });
      },
      { once: true }
    );
  }

  // Intercept right-click cleanly (no browser context menu)
  window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });

  document.addEventListener('fullscreenchange', () => syncHud());
  document.addEventListener('webkitfullscreenchange', () => syncHud());

  const enterFirstPerson = (): void => {
    const p = getLocalPlayer();
    firstPersonActive = true;
    cameraMode = 'first_person';
    gameScene.setCameraBehavior('first_person', p?.yaw);
    entities.setFirstPersonPlayerId(adapter.playerId);
    hoverClientX = window.innerWidth / 2;
    hoverClientY = window.innerHeight / 2;
    if (!isTouchDevice && document.pointerLockElement !== canvas) {
      canvas.requestPointerLock?.();
    }
    syncHud();
  };

  const exitFirstPerson = (): void => {
    const p = getLocalPlayer();
    firstPersonActive = false;
    cameraMode = 'smart';
    gameScene.setCameraBehavior('smart', p?.yaw);
    entities.setFirstPersonPlayerId(null);
    if (document.pointerLockElement === canvas) {
      document.exitPointerLock?.();
    }
    syncHud();
  };

  document.addEventListener('pointerlockchange', () => {
    mouseLookActive = document.pointerLockElement === canvas;
    gameScene.setMouseLookActive(mouseLookActive);
    if (mouseLookActive) {
      hoverClientX = window.innerWidth / 2;
      hoverClientY = window.innerHeight / 2;
      if (!firstPersonActive) {
        enterFirstPerson();
        return;
      }
    } else if (firstPersonActive && !isTouchDevice) {
      firstPersonActive = false;
      cameraMode = 'smart';
      gameScene.setCameraBehavior('smart', getLocalPlayer()?.yaw);
      entities.setFirstPersonPlayerId(null);
    }
    syncHud();
  });

  const getAimCoords = (e?: { clientX: number; clientY: number }): { x: number; y: number } => {
    if (mouseLookActive || firstPersonActive) {
      return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    }
    return { x: e?.clientX ?? hoverClientX, y: e?.clientY ?? hoverClientY };
  };

  // Clicking outside popovers on the canvas closes them
  canvas.addEventListener('pointerdown', (e) => {
    if (stopDemoIfActive()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    hud.closeModals();
    sound.unlock();

    // Mobile auto-fullscreen on first touch gesture
    if (isTouchDevice && !triedAutoFullscreen && !document.fullscreenElement) {
      triedAutoFullscreen = true;
      document.documentElement.requestFullscreen?.().catch(() => {});
    }

    // Track touch pointers for two-finger pinch-zoom & camera orbit
    if (e.pointerType === 'touch') {
      activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchPointers.size === 2) {
        const pts = Array.from(activeTouchPointers.values());
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        lastPinchMidX = (pts[0].x + pts[1].x) * 0.5;
        lastPinchMidY = (pts[0].y + pts[1].y) * 0.5;
        dragged = true;
        holdTargetVoxel = null;
        holdBalloonId = null;
        holdMoveTarget = null;
        hud.setMineProgress(e.clientX, e.clientY, null);
        return;
      }
    }

    pointerDown = true;
    pointerId = e.pointerId;
    const aim = getAimCoords(e);
    downX = aim.x;
    downY = aim.y;
    downTime = performance.now();
    dragged = false;
    holdTriggered = false;
    holdTargetVoxel = null;
    holdBalloonId = null;
    holdMoveTarget = null;

    const hit = gameScene.raycast(
      aim.x,
      aim.y,
      mesher.getVoxelMeshes(),
      entities.getInteractableObjects(),
      mesher.getWaterMeshes()
    );
    hoverHit = hit;

    // Unified click-vs-hold: hold mines/collects within reach; out of range defaults to walking toward it
    if (selectedItem !== 'boomerang') {
      const p = getLocalPlayer();
      const wv = hit.waterVoxel;
      const isWaterSource = Boolean(wv && adapter.getBlock(wv.x, wv.y, wv.z) === 'water');
      if (isWaterSource && wv) {
        if (isVoxelInMineRange(p, wv)) {
          holdTargetVoxel = wv;
        } else if (!firstPersonActive) {
          holdMoveTarget = { x: wv.x + 0.5, y: Math.max(1, wv.y), z: wv.z + 0.5 };
        }
      } else if (hit.kind === 'entity' && hit.targetType === 'balloon' && hit.targetId) {
        if (p && Math.hypot(hit.point.x - p.x, hit.point.z - p.z) <= MINE_RADIUS + 1.5) {
          holdBalloonId = hit.targetId;
        } else if (!firstPersonActive) {
          holdMoveTarget = { x: hit.point.x, y: Math.max(1, hit.point.y), z: hit.point.z };
        }
      } else if (hit.kind === 'terrain' && hit.voxel) {
        if (isVoxelInMineRange(p, hit.voxel)) {
          holdTargetVoxel = hit.voxel;
        } else if (!firstPersonActive) {
          holdMoveTarget = {
            x: hit.voxel.x + 0.5,
            y: Math.max(1, hit.voxel.y),
            z: hit.voxel.z + 0.5,
          };
        }
      }
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (mouseLookActive) {
      gameScene.applyMouseLook(e.movementX, e.movementY);
      hoverClientX = window.innerWidth / 2;
      hoverClientY = window.innerHeight / 2;
      hoverHit = gameScene.raycast(
        hoverClientX,
        hoverClientY,
        mesher.getVoxelMeshes(),
        entities.getInteractableObjects(),
        mesher.getWaterMeshes()
      );
      return;
    }

    hoverClientX = e.clientX;
    hoverClientY = e.clientY;
    if (e.pointerType === 'touch' && activeTouchPointers.has(e.pointerId)) {
      activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchPointers.size >= 2) {
        const pts = Array.from(activeTouchPointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;
        if (lastPinchDist !== null) {
          gameScene.zoom((lastPinchDist - dist) * 2.2, getLocalPlayer()?.yaw);
          cameraMode = gameScene.getCameraBehavior();
        }
        if (lastPinchMidX !== null && lastPinchMidY !== null) {
          gameScene.orbit(midX - lastPinchMidX, midY - lastPinchMidY, getLocalPlayer()?.yaw);
          cameraMode = gameScene.getCameraBehavior();
        }
        lastPinchDist = dist;
        lastPinchMidX = midX;
        lastPinchMidY = midY;
        dragged = true;
        holdTargetVoxel = null;
        holdBalloonId = null;
        holdMoveTarget = null;
        hud.setMineProgress(e.clientX, e.clientY, null);
        return;
      }
    }
    if (pointerDown && e.pointerId === pointerId) {
      const dx = e.clientX - downX;
      const dy = e.clientY - downY;
      if (Math.hypot(dx, dy) > 10) {
        dragged = true;
        holdTargetVoxel = null;
        holdBalloonId = null;
        holdMoveTarget = null;
        hud.setMineProgress(e.clientX, e.clientY, null);
        if (firstPersonActive) {
          gameScene.applyMouseLook(e.movementX, e.movementY);
        } else {
          gameScene.orbit(e.movementX, e.movementY, getLocalPlayer()?.yaw);
          cameraMode = gameScene.getCameraBehavior();
        }
      }
      return;
    }

    hoverHit = gameScene.raycast(
      e.clientX,
      e.clientY,
      mesher.getVoxelMeshes(),
      entities.getInteractableObjects(),
      mesher.getWaterMeshes()
    );
  });

  const handlePointerEnd = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerType === 'touch') {
      activeTouchPointers.delete(e.pointerId);
      if (activeTouchPointers.size < 2) {
        lastPinchDist = null;
        lastPinchMidX = null;
        lastPinchMidY = null;
      }
    }
    if (!pointerDown || e.pointerId !== pointerId) return;
    pointerDown = false;
    pointerId = null;
    const aim = getAimCoords(e);
    hud.setMineProgress(aim.x, aim.y, null);

    if (dragged || holdTriggered) {
      holdTargetVoxel = null;
      holdBalloonId = null;
      holdMoveTarget = null;
      return;
    }

    const now = performance.now();
    const isDoubleClick =
      !mouseLookActive &&
      now - lastTapTime <= DOUBLE_CLICK_WINDOW_MS &&
      Math.hypot(aim.x - lastTapX, aim.y - lastTapY) < 42;
    lastTapTime = now;
    lastTapX = aim.x;
    lastTapY = aim.y;

    const hit = gameScene.raycast(
      aim.x,
      aim.y,
      mesher.getVoxelMeshes(),
      entities.getInteractableObjects(),
      mesher.getWaterMeshes()
    );
    hoverHit = hit;
    const p = getLocalPlayer();
    if (!p) return;

    // Check direct click / double-tap on the player's own figure
    const clickedSelf =
      !firstPersonActive &&
      gameScene.raycastObject(aim.x, aim.y, entities.getLocalPlayerGroup(adapter.playerId));

    // Double-click triggers First-Person (Mode 3) on own figure, or jumps otherwise!
    if (isDoubleClick) {
      if (clickedSelf && !selectedItem) {
        enterFirstPerson();
        return;
      }
      let dirX = Math.sin(p.yaw);
      let dirZ = Math.cos(p.yaw);
      if (hit.kind === 'terrain') {
        dirX = hit.point.x - p.x;
        dirZ = hit.point.z - p.z;
      }
      adapter.sendCommand({ type: 'doubleClickJump', dirX, dirZ });
      return;
    }

    // Single-click on own figure in Mode 2 (relative) switches smoothly back to Mode 1 (smart follow)!
    if (clickedSelf && !selectedItem && !paintModeActive && gameScene.getCameraBehavior() === 'relative') {
      gameScene.setCameraBehavior('smart', p.yaw);
      cameraMode = 'smart';
      syncHud();
      return;
    }

    // 3D Brush tool: paint blocks or balloons in reach; clicking out of reach, empty air, or non-balloon exits Paint Mode & interacts/walks
    if (activeBrushColor) {
      const dist = hit.kind === 'none' ? Infinity : Math.hypot(hit.point.x - p.x, hit.point.z - p.z);
      const invalidEntity = hit.kind === 'entity' && hit.targetType !== 'balloon';
      if (hit.kind === 'none' || dist > PLACE_RADIUS + 1.5 || invalidEntity) {
        exitPaintMode();
        syncHud();
      } else if (hit.kind === 'entity' && hit.targetType === 'balloon' && hit.targetId) {
        adapter.sendCommand({
          type: 'paint',
          targetType: 'balloon',
          x: hit.point.x,
          y: hit.point.y,
          z: hit.point.z,
          targetId: hit.targetId,
          color: activeBrushColor,
        });
        return;
      } else if (hit.kind === 'terrain' && hit.voxel) {
        adapter.sendCommand({
          type: 'paint',
          targetType: 'block',
          x: hit.voxel.x,
          y: hit.voxel.y,
          z: hit.voxel.z,
          color: activeBrushColor,
        });
        paintTargetVoxel = null;
        return;
      }
    } else if (paintModeActive) {
      // Waiting for color choice in Paint Mode: clicking another paintable wood block retargets it;
      // clicking anywhere else exits Paint Mode and falls through cleanly.
      const isWoodHit =
        hit.kind === 'terrain' &&
        Boolean(hit.voxel) &&
        isPaintableWoodBlock(adapter.getBlock(hit.voxel!.x, hit.voxel!.y, hit.voxel!.z)) &&
        Math.hypot(
          hit.voxel!.x + 0.5 - p.x,
          hit.voxel!.y + 0.5 - (p.y + 0.6),
          hit.voxel!.z + 0.5 - p.z
        ) <= PLACE_RADIUS + 1.5;
      if (isWoodHit && hit.voxel) {
        const block = adapter.getBlock(hit.voxel.x, hit.voxel.y, hit.voxel.z);
        paintTargetVoxel = { ...hit.voxel };
        if (block === 'wood_door') {
          adapter.sendCommand({
            type: 'interact',
            x: hit.voxel.x + 0.5,
            y: hit.voxel.y,
            z: hit.voxel.z + 0.5,
            targetType: 'block',
          });
        }
        syncHud();
        return;
      }
      exitPaintMode();
      syncHud();
    }

    // Feeding a free-roaming spider directly by clicking it while holding a flower!
    if (
      selectedItem &&
      isFlowerBlock(selectedItem as BlockType) &&
      hit.kind === 'entity' &&
      hit.targetType === 'world_spider' &&
      hit.targetId
    ) {
      adapter.sendCommand({
        type: 'feedSpider',
        spiderId: hit.targetId,
        flower: selectedItem,
      });
      return;
    }

    // Boomerang: throw in 3D direction toward target (returns automatically, never consumed!)
    if (selectedItem === 'boomerang') {
      let dirX = Math.sin(p.yaw);
      let dirY = 0.08;
      let dirZ = Math.cos(p.yaw);
      if (hit.kind !== 'none') {
        dirX = hit.point.x - p.x;
        dirY = hit.point.y - (p.y + 0.85);
        dirZ = hit.point.z - p.z;
      } else {
        const camDir = new Vector3();
        gameScene.camera.getWorldDirection(camDir);
        if (camDir.lengthSq() > 0.001) {
          dirX = camDir.x;
          dirY = camDir.y;
          dirZ = camDir.z;
        }
      }
      adapter.sendCommand({ type: 'throwBoomerang', dirX, dirY, dirZ });
      return;
    }

    // 1-Button placement flow: ALWAYS place at exact same voxel as ghost preview.
    // If the outline is red (occupied, invalid ground, out of range) or an entity is clicked,
    // auto-return to pointer and fall through cleanly to interact / move!
    if (selectedItem) {
      const isBalloon = selectedItem === 'silk_balloon';
      const maxDist = isBalloon ? PLACE_RADIUS + 1 : PLACE_RADIUS;
      const target = resolvePlacementTarget(aim.x, aim.y, hit, p, selectedItem);
      const targetDist = target
        ? Math.hypot(target.x + 0.5 - p.x, target.y + 0.5 - (p.y + 0.6), target.z + 0.5 - p.z)
        : Infinity;
      const previewOk =
        hit.kind !== 'entity' &&
        target !== null &&
        targetDist <= maxDist &&
        checkPlacementPreview(p, target.x, target.y, target.z, selectedItem);

      if (!previewOk || !target) {
        if (clientConfigStore.get().keepSelectionOnAction < 0.5) {
          selectedItem = null;
          syncHud();
        }
        // Fall through cleanly to normal click-to-move / interact
      } else {
        if (isBalloon) {
          adapter.sendCommand({
            type: 'placeBalloon',
            x: target.x + 0.5,
            y: target.y,
            z: target.z + 0.5,
            kind: 'silk',
          });
        } else {
          const rotation = isRotatableBlock(selectedItem as BlockType)
            ? resolvePlacementRotation(target, p, selectedItem)
            : undefined;
          adapter.sendCommand({
            type: 'placeBlock',
            x: target.x,
            y: target.y,
            z: target.z,
            item: selectedItem,
            rotation,
            buildDown: buildDownMode,
          });
          ghostRotationOffset = 0;
        }
        return;
      }
    }

    // Quick click on entity -> interact! (Clicking personal spider opens popover right at the spider!)
    if (hit.kind === 'entity' && hit.targetType) {
      if (hit.targetType === 'personal_spider' && hit.targetId === p.personalSpiderId) {
        const spWorld = entities.getSmoothedSpiderPos(hit.targetId) ?? { x: hit.point.x, y: hit.point.y, z: hit.point.z };
        const spScreen = gameScene.projectToScreen({ x: spWorld.x, y: spWorld.y + 0.65, z: spWorld.z });
        hud.openSpiderPopoverAt(spScreen.x, spScreen.y);
        return;
      }
      adapter.sendCommand({
        type: 'interact',
        x: hit.point.x,
        y: hit.point.y,
        z: hit.point.z,
        targetType: hit.targetType,
        targetId: hit.targetId,
      });
      return;
    }

    // Quick click on pure-water fountain source toggles strength 1 -> 2 -> 3
    if (hit.waterVoxel && adapter.getBlock(hit.waterVoxel.x, hit.waterVoxel.y, hit.waterVoxel.z) === 'water') {
      const wv = hit.waterVoxel;
      const dist = Math.hypot(wv.x + 0.5 - p.x, wv.y + 0.5 - (p.y + 0.6), wv.z + 0.5 - p.z);
      if (dist <= PLACE_RADIUS) {
        adapter.sendCommand({
          type: 'interact',
          x: wv.x + 0.5,
          y: wv.y,
          z: wv.z + 0.5,
          targetType: 'block',
        });
        return;
      }
    }

    if (hit.kind === 'terrain' && hit.voxel) {
      const block = adapter.getBlock(hit.voxel.x, hit.voxel.y, hit.voxel.z);

      // Quick click on dual-capable object (door / rope / fountain) within reach -> interact!
      // (Hold mines it!)
      const dist = Math.hypot(
        hit.voxel.x + 0.5 - p.x,
        hit.voxel.y + 0.5 - (p.y + 0.6),
        hit.voxel.z + 0.5 - p.z
      );
      if (isDualActionTarget(block) && dist <= PLACE_RADIUS) {
        adapter.sendCommand({
          type: 'interact',
          x: hit.voxel.x + 0.5,
          y: hit.voxel.y,
          z: hit.voxel.z + 0.5,
          targetType: 'block',
        });
        if (block === 'wood_door' && hasAnyPaint(p.inventory)) {
          paintModeActive = true;
          paintTargetVoxel = { ...hit.voxel };
          syncHud();
        }
        return;
      }

      // Clicking a wooden block in reach while carrying paint opens contextual Paint Mode!
      if (isPaintableWoodBlock(block) && dist <= PLACE_RADIUS && hasAnyPaint(p.inventory)) {
        paintModeActive = true;
        paintTargetVoxel = { ...hit.voxel };
        syncHud();
        return;
      }

      // In Mode 3 (First-Person), movement is strictly keyboard / virtual joystick (no click-to-move)
      if (firstPersonActive) return;

      // Simple 1-click wading / walking (clicking water surface or terrain sends normal moveTo)
      if (hit.waterPoint) {
        adapter.sendCommand({
          type: 'moveTo',
          x: hit.waterPoint.x,
          y: Math.floor(hit.waterPoint.y),
          z: hit.waterPoint.z,
        });
        return;
      }

      // Otherwise standard click-to-move (or step out onto dry shore)!
      adapter.sendCommand({
        type: 'moveTo',
        x: hit.point.x,
        y: hit.point.y,
        z: hit.point.z,
      });
      return;
    }

    if (firstPersonActive) return;

    // Clicked open water surface with no terrain behind it
    if (hit.waterPoint) {
      adapter.sendCommand({
        type: 'moveTo',
        x: hit.waterPoint.x,
        y: Math.floor(hit.waterPoint.y),
        z: hit.waterPoint.z,
      });
    }
  };

  const cycleHotbar = (delta: number): void => {
    const cycle: (ItemType | null)[] = [null, ...hud.getHotbarSlots()];
    const current: ItemType | null = activeBrushColor
      ? (`paint_${activeBrushColor}` as ItemType)
      : selectedItem;
    const idx = cycle.indexOf(current);
    const nextIdx = (idx + delta + cycle.length) % cycle.length;
    const next = cycle[nextIdx];
    const nextColor = next ? paintItemToColor(next) : null;
    if (nextColor) {
      selectedItem = null;
      paintModeActive = true;
      activeBrushColor = nextColor;
    } else {
      exitPaintMode();
      selectedItem = next;
    }
    syncHud();
  };

  canvas.addEventListener('pointerup', handlePointerEnd);
  canvas.addEventListener('pointercancel', handlePointerEnd);
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      // Scroll wheel zooms camera cleanly (hotbar uses 1-9, 0/Esc, [ / ])
      gameScene.zoom(e.deltaY, getLocalPlayer()?.yaw);
      cameraMode = gameScene.getCameraBehavior();
    },
    { passive: false }
  );

  // Ground: orientation-based curve walking (W/S forward/back, A/D smooth left/right curves).
  // Balloon flight: camera-relative horizontal air movement while keeping body orientation fixed.
  const sendFacingAlignedKeyMove = (): void => {
    let fwdInput = 0;
    let turnInput = 0;
    let rightInput = 0;
    if (keysHeld.has('KeyW') || keysHeld.has('ArrowUp')) fwdInput += 1;
    if (keysHeld.has('KeyS') || keysHeld.has('ArrowDown')) fwdInput -= 1;
    if (keysHeld.has('KeyA') || keysHeld.has('ArrowLeft')) {
      turnInput += 1;
      rightInput -= 1;
    }
    if (keysHeld.has('KeyD') || keysHeld.has('ArrowRight')) {
      turnInput -= 1;
      rightInput += 1;
    }

    const p = getLocalPlayer();
    const isFlying = Boolean(p?.ridingBalloonId);

    if (!isFlying) {
      if (fwdInput === 0 && turnInput === 0) {
        if (lastSentFwd !== 0 || lastSentTurn !== 0 || lastSentWasFlying) {
          lastSentFwd = 0;
          lastSentTurn = 0;
          lastSentKeyVecX = 0;
          lastSentKeyVecZ = 0;
          lastSentWasFlying = false;
          adapter.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0 });
        }
      } else {
        // Strict movement: A/D ONLY turn in place, W/S move forward/back; combine for curves!
        const effectiveForward = fwdInput;
        const fpFacingYaw = firstPersonActive && turnInput === 0 ? gameScene.getCameraYaw() + Math.PI : undefined;
        if (
          effectiveForward !== lastSentFwd ||
          turnInput !== lastSentTurn ||
          isFlying !== lastSentWasFlying ||
          fpFacingYaw !== undefined
        ) {
          lastSentFwd = effectiveForward;
          lastSentTurn = turnInput;
          lastSentWasFlying = false;
          adapter.sendCommand({
            type: 'moveDir',
            dx: 0,
            dz: 0,
            forward: effectiveForward,
            turn: turnInput,
            facingYaw: fpFacingYaw,
          });
        }
      }
    } else {
      if (fwdInput === 0 && rightInput === 0) {
        if (lastSentKeyVecX !== 0 || lastSentKeyVecZ !== 0 || !lastSentWasFlying) {
          lastSentKeyVecX = 0;
          lastSentKeyVecZ = 0;
          lastSentFwd = 0;
          lastSentTurn = 0;
          lastSentWasFlying = true;
          adapter.sendCommand({ type: 'moveDir', dx: 0, dz: 0, preserveYaw: true });
        }
      } else {
        const fwd = gameScene.getCameraForwardFlat();
        const rightX = -fwd.z;
        const rightZ = fwd.x;
        const wx = fwd.x * fwdInput + rightX * rightInput;
        const wz = fwd.z * fwdInput + rightZ * rightInput;
        const len = Math.hypot(wx, wz) || 1;
        const nx = wx / len;
        const nz = wz / len;
        if (Math.hypot(nx - lastSentKeyVecX, nz - lastSentKeyVecZ) > 0.02 || !lastSentWasFlying) {
          lastSentKeyVecX = nx;
          lastSentKeyVecZ = nz;
          lastSentFwd = 0;
          lastSentTurn = 0;
          lastSentWasFlying = true;
          adapter.sendCommand({ type: 'moveDir', dx: nx, dz: nz, preserveYaw: true });
        }
      }
    }

    const isOnOrAboveClimbable = (pl: PlayerState | null): boolean => {
      if (!pl) return false;
      if (pl.onLadder) return true;
      const below = adapter.getBlock(Math.floor(pl.x), Math.floor(pl.y - 0.25), Math.floor(pl.z));
      return below === 'rope' || below === 'ladder';
    };

    // Simultaneous vertical key input when flying a balloon, diving, initiating a dive, or climbing a rope
    const diveDownHeld =
      keysHeld.has('KeyQ') ||
      keysHeld.has('ShiftLeft') ||
      keysHeld.has('ShiftRight') ||
      keysHeld.has('PageDown');
    const allowVert = Boolean(
      p &&
        (p.ridingBalloonId ||
          p.diving ||
          isOnOrAboveClimbable(p) ||
          (p.inWater && diveDownHeld))
    );
    if (p && allowVert) {
      let vert = 0;
      if (keysHeld.has('Space') || keysHeld.has('KeyE') || keysHeld.has('PageUp')) vert += 1;
      if (diveDownHeld) vert -= 1;
      if (vert !== lastSentKeyVert) {
        lastSentKeyVert = vert;
        const pNow = getLocalPlayer();
        const facingYaw = pNow?.ridingBalloonId ? gameScene.getCameraYaw() + Math.PI : undefined;
        adapter.sendCommand({ type: 'move3d', dx: 0, dy: vert, dz: 0, facingYaw });
      }
    } else if (lastSentKeyVert !== 0) {
      lastSentKeyVert = 0;
      const pNow = getLocalPlayer();
      const facingYaw = pNow?.ridingBalloonId ? gameScene.getCameraYaw() + Math.PI : undefined;
      adapter.sendCommand({ type: 'move3d', dx: 0, dy: 0, dz: 0, facingYaw });
    }
  };

  window.addEventListener('keydown', (e) => {
    if (!hasHardwareKeyboard) {
      hasHardwareKeyboard = true;
      syncHud();
    }
    if (stopDemoIfActive()) return;
    // Escape returns cleanly to pointer, closes modals/popovers, and exits First-Person
    if (e.code === 'Escape') {
      selectedItem = null;
      exitPaintMode();
      hud.closeModals();
      if (firstPersonActive) {
        exitFirstPerson();
      } else if (document.pointerLockElement === canvas) {
        document.exitPointerLock?.();
      }
      syncHud();
      return;
    }
    // Y toggles Mode 3 (First-Person) — checks e.key so both QWERTY and German QWERTZ work!
    if (e.key.toLowerCase() === 'y' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (firstPersonActive) {
        exitFirstPerson();
      } else {
        enterFirstPerson();
      }
      return;
    }
    // Rotate placement ghost preview by 90 deg on desktop with R
    if (e.code === 'KeyR' && selectedItem && isRotatableBlock(selectedItem as BlockType)) {
      ghostRotationOffset = ((ghostRotationOffset + 1) % 4) as BlockRotation;
      return;
    }
    // Toggle fullscreen Luanti-style inventory & crafting overlay
    if (e.code === 'KeyI') {
      hud.toggleInventory();
      syncHud();
      return;
    }
    // Luanti-style hotbar selection: 1-8, 0/` returns to pointer, [ / ] cycle
    if (e.code === 'Digit0' || e.code === 'Backquote') {
      selectedItem = null;
      exitPaintMode();
      syncHud();
      return;
    }
    if (e.code.startsWith('Digit')) {
      const n = Number(e.code.slice(5));
      const slots = hud.getHotbarSlots();
      if (n >= 1 && n <= 8 && slots[n - 1]) {
        const picked = slots[n - 1];
        if (picked === 'silk_balloon') {
          exitPaintMode();
          const p = getLocalPlayer();
          if (p && (p.inventory.silk_balloon ?? 0) >= 1 && !p.ridingBalloonId) {
            adapter.sendCommand({ type: 'deployBalloon' });
          }
          selectedItem = null;
          syncHud();
          return;
        }
        const color = paintItemToColor(picked);
        if (color) {
          selectedItem = null;
          paintModeActive = true;
          activeBrushColor = color;
        } else {
          exitPaintMode();
          selectedItem = picked;
        }
        syncHud();
        return;
      }
    }
    if (e.code === 'BracketLeft') {
      cycleHotbar(-1);
      return;
    }
    if (e.code === 'BracketRight') {
      cycleHotbar(1);
      return;
    }
    if (e.code === 'Equal' || e.code === 'NumpadAdd') {
      gameScene.zoom(-120);
      return;
    }
    if (e.code === 'Minus' || e.code === 'NumpadSubtract') {
      gameScene.zoom(120);
      return;
    }

    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      keysHeld.add(e.code);
      sendFacingAlignedKeyMove();
    } else if (
      e.code === 'Space' ||
      e.code === 'KeyE' ||
      e.code === 'KeyQ' ||
      e.code === 'ShiftLeft' ||
      e.code === 'ShiftRight' ||
      e.code === 'PageUp' ||
      e.code === 'PageDown'
    ) {
      keysHeld.add(e.code);
      const p = getLocalPlayer();
      const below = p
        ? adapter.getBlock(Math.floor(p.x), Math.floor(p.y - 0.25), Math.floor(p.z))
        : 'air';
      const nearClimbable = Boolean(p?.onLadder) || below === 'rope' || below === 'ladder';
      const isDownKey =
        e.code === 'KeyQ' ||
        e.code === 'ShiftLeft' ||
        e.code === 'ShiftRight' ||
        e.code === 'PageDown';
      if (
        p &&
        (p.ridingBalloonId ||
          p.diving ||
          (p.inWater && isDownKey) ||
          (nearClimbable && e.code !== 'Space'))
      ) {
        sendFacingAlignedKeyMove();
      } else if (e.code === 'Space') {
        const fwd = gameScene.getCameraForwardFlat();
        adapter.sendCommand({ type: 'doubleClickJump', dirX: fwd.x, dirZ: fwd.z });
      }
    }
  });
  window.addEventListener('keyup', (e) => {
    if (keysHeld.has(e.code)) {
      keysHeld.delete(e.code);
      sendFacingAlignedKeyMove();
    }
  });

  // Main render loop
  let lastFrame = performance.now();
  let lastOccCheckX = -999;
  let lastOccCheckY = -999;
  let lastOccCheckZ = -999;
  let lastOccCamX = -999;
  let lastOccCamY = -999;
  let lastOccCamZ = -999;
  let prevInWater = false;
  let trampolineAnchorY: number | null = null;
  const loop = (now: number): void => {
    const dtSec = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    const timeSec = now / 1000;

    // Continuously update facing-aligned WASD vector whenever keys are held
    if (keysHeld.size > 0) {
      sendFacingAlignedKeyMove();
    } else if (firstPersonActive && now - lastFpYawSendMs >= 80) {
      const fpYaw = gameScene.getCameraYaw() + Math.PI;
      if (Math.abs(fpYaw - lastFpSentYaw) > 0.03) {
        lastFpYawSendMs = now;
        lastFpSentYaw = fpYaw;
        adapter.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0, facingYaw: fpYaw });
      }
    }

    // Virtual joystick & vertical action pad continuous steering (throttled ~15 Hz)
    const jv = hud.getJoystickValue();
    const vDy = hud.getVerticalPadDy();
    const joyActiveNow = hud.isJoystickActive() || vDy !== 0;
    if (joyActiveNow && now - lastJoySendMs >= 65) {
      lastJoySendMs = now;
      lastJoyActive = true;
      const pNow = getLocalPlayer();
      const fwd = gameScene.getCameraForwardFlat();
      const rightX = -fwd.z;
      const rightZ = fwd.x;
      const wx = fwd.x * jv.y + rightX * jv.x;
      const wz = fwd.z * jv.y + rightZ * jv.x;
      if (pNow && (pNow.ridingBalloonId || pNow.diving)) {
        const facingYaw = pNow.ridingBalloonId ? gameScene.getCameraYaw() + Math.PI : undefined;
        adapter.sendCommand({ type: 'move3d', dx: wx, dy: vDy, dz: wz, facingYaw });
      } else if (Math.abs(jv.x) > 0.01 || Math.abs(jv.y) > 0.01) {
        const len = Math.hypot(wx, wz) || 1;
        adapter.sendCommand({ type: 'moveDir', dx: wx / len, dz: wz / len, preserveYaw: false });
      }
    } else if (!joyActiveNow && lastJoyActive) {
      lastJoyActive = false;
      const pNow = getLocalPlayer();
      if (pNow && (pNow.ridingBalloonId || pNow.diving)) {
        const facingYaw = pNow.ridingBalloonId ? gameScene.getCameraYaw() + Math.PI : undefined;
        adapter.sendCommand({ type: 'move3d', dx: 0, dy: 0, dz: 0, facingYaw });
      } else {
        adapter.sendCommand({ type: 'moveDir', dx: 0, dz: 0, preserveYaw: false });
      }
    }

    // Hold-to-mine (blocks OR placed balloons) progress ring + arm-swing animation & chips
    if (pointerDown && !dragged && !holdTriggered && holdTargetVoxel) {
      entities.setLocalMiningState(
        adapter.playerId,
        true,
        holdTargetVoxel,
        adapter.getBlock(holdTargetVoxel.x, holdTargetVoxel.y, holdTargetVoxel.z)
      );
    } else {
      entities.setLocalMiningState(adapter.playerId, false);
    }
    if (pointerDown && !dragged && !holdTriggered && (holdTargetVoxel || holdBalloonId)) {
      const elapsed = now - downTime;
      const progress = Math.min(1, elapsed / HOLD_MINE_DURATION_MS);
      hud.setMineProgress(downX, downY, progress);
      if (elapsed >= HOLD_MINE_DURATION_MS) {
        holdTriggered = true;
        hud.setMineProgress(downX, downY, null);
        if (clientConfigStore.get().keepSelectionOnAction < 0.5 && (selectedItem !== null || paintModeActive)) {
          selectedItem = null;
          exitPaintMode();
          syncHud();
        }
        if (holdBalloonId) {
          adapter.sendCommand({ type: 'collectBalloon', balloonId: holdBalloonId });
          holdBalloonId = null;
        } else if (holdTargetVoxel) {
          adapter.sendCommand({
            type: 'mineBlock',
            x: holdTargetVoxel.x,
            y: holdTargetVoxel.y,
            z: holdTargetVoxel.z,
          });
          holdTargetVoxel = null;
        }
      }
    } else if (pointerDown && !dragged && !holdTriggered && holdMoveTarget) {
      const elapsed = now - downTime;
      if (elapsed >= HOLD_MINE_DURATION_MS) {
        holdTriggered = true;
        if (clientConfigStore.get().keepSelectionOnAction < 0.5 && (selectedItem !== null || paintModeActive)) {
          selectedItem = null;
          exitPaintMode();
          syncHud();
        }
        adapter.sendCommand({
          type: 'moveTo',
          x: holdMoveTarget.x,
          y: holdMoveTarget.y,
          z: holdMoveTarget.z,
        });
        holdMoveTarget = null;
      }
    }

    if (latestSnapshot) {
      if (latestSnapshot.nightMode) {
        hud.setDayTime(latestSnapshot.dayTime ?? 0.15);
      }
      const me = getLocalPlayer();
      if (me) {
        const smoothed = entities.getSmoothedPlayerPos(me.id) ?? { x: me.x, y: me.y, z: me.z };
        const backOrStrafe =
          keysHeld.has('KeyS') ||
          keysHeld.has('ArrowDown') ||
          Boolean(me.ridingBalloonId);
        if (me.onTrampolineJump) {
          if (trampolineAnchorY === null) trampolineAnchorY = me.y;
        } else {
          trampolineAnchorY = null;
        }
        const inDemo = demo.isActive();
        let camFocus = { x: smoothed.x, y: smoothed.y, z: smoothed.z };
        if (inDemo) {
          const demoCam = demo.update(dtSec, timeSec);
          if (demoCam.focusPos) {
            camFocus = demoCam.focusPos;
          }
          if (demoCam.demoCameraActive && !me.onTrampolineJump) {
            gameScene.setDemoCamera({
              pitch: demoCam.desiredPitch,
              distance: demoCam.desiredDist,
              yawDelta: demoCam.yawDelta,
              targetYaw: demoCam.targetYaw,
              dtSec,
              getBlock: (x, y, z) => adapter.getBlock(x, y, z),
            });
          }
        }
        gameScene.updateCamera(
          { x: camFocus.x, y: camFocus.y, z: camFocus.z, yaw: me.yaw, moving: me.moving },
          dtSec,
          !backOrStrafe && !inDemo,
          { active: Boolean(me.onTrampolineJump), anchorY: trampolineAnchorY ?? me.y },
          inDemo,
          (x, y, z) => adapter.getBlock(x, y, z)
        );
        if (!prevInWater && me.inWater) {
          sound.playSplash();
        }
        prevInWater = Boolean(me.inWater);
        const camPos = gameScene.camera.position;
        if (
          forceOcclusionRefresh ||
          Math.hypot(me.x - lastOccCheckX, me.y - lastOccCheckY, me.z - lastOccCheckZ) > 0.15 ||
          Math.hypot(camPos.x - lastOccCamX, camPos.y - lastOccCamY, camPos.z - lastOccCamZ) > 0.22
        ) {
          forceOcclusionRefresh = false;
          lastOccCheckX = me.x;
          lastOccCheckY = me.y;
          lastOccCheckZ = me.z;
          lastOccCamX = camPos.x;
          lastOccCamY = camPos.y;
          lastOccCamZ = camPos.z;
          mesher.setOccludingVoxels(
            gameScene.computeOccludingVoxels(me, (x, y, z) => adapter.getBlock(x, y, z))
          );
        }
        // Floating near-figure arrow cluster ONLY while flying a balloon (hidden during Demo Mode)
        const showArrows = Boolean(me.ridingBalloonId) && !inDemo;
        if (showArrows) {
          const sp = gameScene.projectToScreen({ x: smoothed.x, y: smoothed.y + 0.65, z: smoothed.z });
          hud.setFigureArrows(sp.visible, sp.x, sp.y, true);
        } else {
          hud.setFigureArrows(false, 0, 0, false);
        }
        if (inDemo) {
          entities.setGhost(null, true, timeSec);
        } else if (paintModeActive && activeBrushColor && hoverHit.kind === 'terrain' && hoverHit.voxel) {
          const dist = Math.hypot(
            hoverHit.voxel.x + 0.5 - me.x,
            hoverHit.voxel.y + 0.5 - (me.y + 0.6),
            hoverHit.voxel.z + 0.5 - me.z
          );
          if (dist <= PLACE_RADIUS + 1.5) {
            entities.setGhost(
              hoverHit.voxel,
              true,
              timeSec,
              'cube',
              0,
              SPIDER_COLOR_HEX[activeBrushColor]
            );
          } else {
            entities.setGhost(null, true, timeSec);
          }
        } else if (paintModeActive && paintTargetVoxel) {
          entities.setGhost(paintTargetVoxel, true, timeSec, 'cube', 0, '#ffca28');
        } else if (selectedItem && selectedItem !== 'boomerang') {
          const ghostTarget = resolvePlacementTarget(hoverClientX, hoverClientY, hoverHit, me, selectedItem);
          if (ghostTarget) {
            const valid = checkPlacementPreview(
              me,
              ghostTarget.x,
              ghostTarget.y,
              ghostTarget.z,
              selectedItem
            );
            const ghostShape = ghostShapeForItem(selectedItem);
            const ghostRot =
              ghostShape === 'cube' ? 0 : resolvePlacementRotation(ghostTarget, me, selectedItem);
            entities.setGhost(ghostTarget, valid, timeSec, ghostShape, ghostRot);
          } else {
            entities.setGhost(null, true, timeSec);
          }
        } else {
          entities.setGhost(null, true, timeSec);
        }
      }
      const isOnline = adapter.getSession().connected !== false;
      sound.updateAmbientFountains(
        me ? { x: me.x, y: me.y, z: me.z } : null,
        fountainPositions,
        dtSec,
        isOnline
      );
      const nbFloating = latestSnapshot.nightBalloon?.phase === 'floating' ? latestSnapshot.nightBalloon : null;
      const nbSerenade = latestSnapshot.nightBalloon?.phase === 'serenade' ? latestSnapshot.nightBalloon : null;
      const ambientSpiders = [
        ...latestSnapshot.worldSpiders.map((sp) => ({
          id: sp.id,
          x: sp.x,
          y: sp.y,
          z: sp.z,
          color: sp.spiderColor ?? 'purple',
          role: sp.role,
          sleeping: Boolean(nbFloating && nbFloating.spiderIds.includes(sp.id)),
          serenading: Boolean(nbSerenade && nbSerenade.spiderIds.includes(sp.id)),
          grumpy: (sp.grumpyUntilDay ?? 0) > (latestSnapshot!.dayCount ?? 1),
        })),
        ...latestSnapshot.personalSpiders.map((sp) => ({
          id: sp.id,
          x: sp.x,
          y: sp.y,
          z: sp.z,
          color: sp.spiderColor ?? 'purple',
          role: sp.role,
          sleeping: false,
          serenading: false,
        })),
      ];
      sound.updateAmbientSpiders(
        me ? { x: me.x, y: me.y, z: me.z } : null,
        ambientSpiders,
        latestSnapshot.seed,
        latestSnapshot.tick,
        isOnline
      );
      const wc = latestSnapshot.worldConfig;
      const phases = wc
        ? { duskStart: wc.duskStart, nightStart: wc.nightStart, dawnStart: wc.dawnStart }
        : undefined;
      const dtNow = latestSnapshot.dayTime ?? 0.15;
      const dStart = phases?.duskStart ?? 0.625;
      const nStart = phases?.nightStart ?? 0.6875;
      const dwStart = phases?.dawnStart ?? 0.9375;
      let fNight = 0;
      if (latestSnapshot.nightMode) {
        if (dtNow >= nStart && dtNow < dwStart) fNight = 1;
        else if (dtNow >= dStart && dtNow < nStart) fNight = (dtNow - dStart) / Math.max(0.01, nStart - dStart);
        else if (dtNow >= dwStart) fNight = 1 - (dtNow - dwStart) / Math.max(0.01, 1 - dwStart);
      }
      setFlowerEmissiveForNight(materials, fNight);
      gameScene.updateAtmosphere(
        Boolean(latestSnapshot.nightMode),
        dtNow,
        me ? { x: me.x, y: me.y, z: me.z } : null,
        Boolean(me?.hasGlowLight),
        lampPositions,
        timeSec,
        phases
      );
      entities.update(
        latestSnapshot.players,
        adapter.playerId,
        latestSnapshot.personalSpiders,
        latestSnapshot.worldSpiders,
        latestSnapshot.balloons,
        gameScene.camera,
        mesher.getVoxelMeshes(),
        timeSec,
        dtSec,
        latestSnapshot.boomerangs ?? [],
        latestSnapshot.nightBalloon ?? null,
        latestSnapshot.glowCocoon ?? null,
        latestSnapshot.fireflies ?? []
      );
    }

    gameScene.render();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

function showFatalFallback(err: unknown): void {
  const root = document.getElementById('hud-root') ?? document.body;
  root.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'goodnight-overlay';
  const card = document.createElement('div');
  card.className = 'goodnight-card';
  const title = document.createElement('h2');
  title.className = 'goodnight-title';
  title.textContent = 'Spinnenland';
  const msg = document.createElement('p');
  msg.className = 'goodnight-subtitle';
  msg.textContent =
    err instanceof Error && /webgl/i.test(err.message)
      ? 'WebGL is not available in this browser. Please try a newer browser or turn on graphics acceleration.'
      : 'Could not start the game. Please reload the page.';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'goodnight-save-btn';
  btn.textContent = '↻';
  btn.addEventListener('click', () => window.location.reload());
  card.append(title, msg, btn);
  wrap.appendChild(card);
  root.appendChild(wrap);
}

void bootstrap().catch(showFatalFallback);
