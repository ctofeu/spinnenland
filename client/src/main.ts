import './styles.css';
import {
  CRAFTING_RECIPES,
  DOUBLE_CLICK_WINDOW_MS,
  HOLD_MINE_DURATION_MS,
  PLACE_RADIUS,
  PLAYER_PALETTE,
  RECIPE_ORDER,
  WORLD_HEIGHT,
  WORLD_WIDTH_X,
  WORLD_WIDTH_Z,
  isWaterBlock,
} from '@shared/constants';
import { evaluatePlacement, getAutoTool, isDualActionTarget } from '@shared/simulation';
import type {
  ActionMode,
  CameraMode,
  ControlMode,
  ItemType,
  PlayerState,
  RecipeId,
  SimEvent,
  SpinnenlandSaveFile,
  WorldSnapshot,
} from '@shared/types';
import { SoundFX } from './audio';
import { ChunkMesher } from './chunkMesher';
import { EntitiesRenderer } from './entitiesRenderer';
import { HudUI } from './hud';
import { AutoFallbackDetector } from './input';
import { createGameAdapter, type GameAdapter } from './network';
import { GameScene, type RayHitResult } from './scene';
import { createVoxelMaterials } from './textures';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud-root') as HTMLElement;

  const gameScene = new GameScene(canvas);
  const materials = createVoxelMaterials();
  const entities = new EntitiesRenderer(gameScene.scene, materials);
  const sound = new SoundFX();
  const fallback = new AutoFallbackDetector();
  const adapter: GameAdapter = await createGameAdapter();

  const mesher = new ChunkMesher(
    gameScene.scene,
    materials,
    (x, y, z) => adapter.getBlock(x, y, z),
    (x, y, z) => adapter.getWaterLevel(x, y, z)
  );

  let latestSnapshot: WorldSnapshot | null = null;
  let selectedItem: ItemType | null = null;
  let controlMode: ControlMode = 'one-button';
  let actionMode: ActionMode = 'interact';
  let buildDownMode = false;
  let cameraMode: CameraMode = 'follow';
  let colorIndex = 0;

  let hoverClientX = window.innerWidth / 2;
  let hoverClientY = window.innerHeight / 2;
  let hoverHit: RayHitResult = { kind: 'none', point: gameScene.camera.position.clone() };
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
  let holdTriggered = false;

  const keysHeld = new Set<string>();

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

  const inWorldBounds = (x: number, y: number, z: number): boolean =>
    x >= 0 && x < WORLD_WIDTH_X && z >= 0 && z < WORLD_WIDTH_Z && y >= 0 && y < WORLD_HEIGHT;

  const hasAdjacentSupport = (vx: number, vy: number, vz: number): boolean => {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dy = -1; dy <= 1; dy++) {
          if (dx === 0 && dy === 0 && dz === 0) continue;
          const b = adapter.getBlock(vx + dx, vy + dy, vz + dz);
          if (b !== 'air' && b !== 'water') return true;
        }
      }
    }
    return false;
  };

  /**
   * Single source of truth for BOTH ghost preview AND click placement.
   * Ensures the block ALWAYS lands exactly where the ghost is displayed.
   */
  const resolvePlacementTarget = (
    clientX: number,
    clientY: number,
    hit: RayHitResult,
    p: PlayerState,
    item: ItemType
  ): { x: number; y: number; z: number } | null => {
    const isBalloon = item === 'rubber_balloon' || item === 'silk_balloon';
    const feetY = Math.floor(p.y + 0.01);

    // Explicit step-down mode (↘ icon) for effortless downward stairs & ladders
    if (buildDownMode && !isBalloon) {
      if (hit.kind === 'terrain' && hit.voxel) {
        if (item === 'ladder') {
          const below = { x: hit.voxel.x, y: hit.voxel.y - 1, z: hit.voxel.z };
          if (inWorldBounds(below.x, below.y, below.z) && adapter.getBlock(below.x, below.y, below.z) === 'air') {
            return below;
          }
          if (hit.placeVoxel) {
            return { x: hit.placeVoxel.x, y: Math.max(1, hit.placeVoxel.y - 1), z: hit.placeVoxel.z };
          }
        }
        if (hit.placeVoxel) {
          return { x: hit.placeVoxel.x, y: Math.max(1, hit.placeVoxel.y - 1), z: hit.placeVoxel.z };
        }
      }
      // Looking past a ledge into air -> snap to feetY - 1 plane
      const planePt = gameScene.intersectHorizontalPlane(clientX, clientY, feetY);
      if (planePt) {
        const vx = Math.floor(planePt.x);
        const vy = Math.max(1, feetY - 1);
        const vz = Math.floor(planePt.z);
        if (inWorldBounds(vx, vy, vz)) return { x: vx, y: vy, z: vz };
      }
      return null;
    }

    // Standard placement on hit face adjacent voxel
    if (hit.kind === 'terrain' && hit.placeVoxel) {
      const dist = Math.hypot(
        hit.placeVoxel.x + 0.5 - p.x,
        hit.placeVoxel.y + 0.5 - (p.y + 0.6),
        hit.placeVoxel.z + 0.5 - p.z
      );
      if (dist <= PLACE_RADIUS || isBalloon) {
        return hit.placeVoxel;
      }
    }

    // Automatic ledge step-down snap: if ray misses terrain or hits far ground while
    // looking down over an edge, snap to y = feetY - 1 next to any solid/ladder support
    if (!isBalloon) {
      const planePt = gameScene.intersectHorizontalPlane(clientX, clientY, feetY);
      if (planePt) {
        const vx = Math.floor(planePt.x);
        const vy = Math.max(1, feetY - 1);
        const vz = Math.floor(planePt.z);
        if (
          inWorldBounds(vx, vy, vz) &&
          adapter.getBlock(vx, vy, vz) === 'air' &&
          hasAdjacentSupport(vx, vy, vz) &&
          Math.hypot(vx + 0.5 - p.x, vy + 0.5 - (p.y + 0.6), vz + 0.5 - p.z) <= PLACE_RADIUS
        ) {
          return { x: vx, y: vy, z: vz };
        }
      }
    }

    return hit.kind === 'terrain' && hit.placeVoxel ? hit.placeVoxel : null;
  };

  const checkPlacementPreview = (
    p: PlayerState,
    vx: number,
    vy: number,
    vz: number,
    item: ItemType
  ): boolean => {
    if (item === 'rubber_balloon' || item === 'silk_balloon') {
      return (p.inventory[item] ?? 0) > 0 && Math.hypot(vx + 0.5 - p.x, vz + 0.5 - p.z) <= PLACE_RADIUS + 1;
    }
    return evaluatePlacement(
      p,
      vx,
      vy,
      vz,
      item,
      (bx, by, bz) => adapter.getBlock(bx, by, bz),
      inWorldBounds,
      adapter.getWaterSourceCount()
    ).ok;
  };

  const triggerFallbackIfNeeded = (reason: 'blocked' | 'inactivity'): void => {
    const shouldSwitch =
      reason === 'blocked'
        ? fallback.recordBlocked(controlMode)
        : fallback.checkInactivity(controlMode);
    if (shouldSwitch) {
      controlMode = 'one-button';
      hud.pulseFallback();
      syncHud();
    }
  };

  const hud = new HudUI(hudRoot, {
    onSelectItem(item) {
      sound.unlock();
      selectedItem = selectedItem === item ? null : item;
      syncHud();
    },
    onToggleControlMode() {
      sound.unlock();
      controlMode = controlMode === 'one-button' ? 'multi-button' : 'one-button';
      fallback.reset();
      syncHud();
    },
    onToggleActionMode() {
      sound.unlock();
      actionMode = actionMode === 'interact' ? 'mine' : 'interact';
      syncHud();
    },
    onToggleBuildDown() {
      sound.unlock();
      buildDownMode = !buildDownMode;
      syncHud();
    },
    onToggleCameraMode() {
      sound.unlock();
      cameraMode = cameraMode === 'follow' ? 'free' : 'follow';
      gameScene.cameraMode = cameraMode;
      syncHud();
    },
    onResetCamera() {
      sound.unlock();
      gameScene.resetCamera(getLocalPlayer()?.yaw);
    },
    onCycleColor() {
      sound.unlock();
      colorIndex = (colorIndex + 1) % PLAYER_PALETTE.length;
      adapter.sendCommand({ type: 'setLook', colorIndex });
      syncHud();
    },
    onCallSpider() {
      sound.unlock();
      adapter.sendCommand({ type: 'callSpider' });
      sound.playSpider();
    },
    onToggleMute() {
      sound.muted = !sound.muted;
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
    async onOpenQr() {
      await adapter.refreshSession();
      syncHud();
    },
    async onCleanupDisconnected() {
      await adapter.cleanupDisconnected();
      syncHud();
    },
    onJump() {
      sound.unlock();
      const fwd = gameScene.getCameraForwardFlat();
      adapter.sendCommand({ type: 'doubleClickJump', dirX: fwd.x, dirZ: fwd.z });
    },
    onMoveDir(dx, dz) {
      sound.unlock();
      adapter.sendCommand({ type: 'moveDir', dx, dz });
    },
    onMove3d(dx, dy, dz, step) {
      sound.unlock();
      // Map screen-relative horizontal inputs onto camera forward/right vectors
      const fwd = gameScene.getCameraForwardFlat();
      const rightX = -fwd.z;
      const rightZ = fwd.x;
      const worldX = rightX * dx - fwd.x * dz;
      const worldZ = rightZ * dx - fwd.z * dz;
      adapter.sendCommand({ type: 'move3d', dx: worldX, dy, dz: worldZ, step });
    },
    onDismountBalloon() {
      sound.unlock();
      adapter.sendCommand({ type: 'dismountBalloon' });
    },
  });

  const syncHud = (): void => {
    const p = getLocalPlayer();
    const inv = p?.inventory ?? {};
    const targetBlock =
      hoverHit.kind === 'terrain' && hoverHit.voxel
        ? adapter.getBlock(hoverHit.voxel.x, hoverHit.voxel.y, hoverHit.voxel.z)
        : 'air';
    const session = adapter.getSession();
    const frozenCount = latestSnapshot
      ? latestSnapshot.players.filter((pl) => !pl.connected && pl.frozen).length
      : session.frozenCount;

    hud.update({
      selectedItem,
      inventory: inv,
      availableRecipes: getAvailableRecipes(inv),
      controlMode,
      actionMode,
      buildDownMode,
      cameraMode,
      colorIndex: p?.look.colorIndex ?? colorIndex,
      hasPersonalSpider: Boolean(p?.personalSpiderId),
      autoTool: getAutoTool(targetBlock, actionMode),
      muted: sound.muted,
      isLan: adapter.mode === 'lan',
      roomCode: session.roomCode,
      joinUrl: session.joinUrl,
      qrSvg: session.qrSvg,
      frozenCount,
      atChasmEdge: Boolean(p?.atChasmEdge),
      inWater: Boolean(p?.inWater),
      submerged: Boolean(p?.submerged),
    });
  };

  const handleEvents = (events: SimEvent[]): void => {
    for (const ev of events) {
      if (ev.playerId !== adapter.playerId) continue;
      switch (ev.type) {
        case 'placed':
        case 'balloonPlaced':
          sound.playPlace();
          fallback.recordSuccess();
          break;
        case 'mined':
          sound.playMine();
          fallback.recordSuccess();
          break;
        case 'jumped':
          sound.playJump();
          fallback.recordSuccess();
          break;
        case 'crafted':
          sound.playCraft();
          fallback.recordSuccess();
          break;
        case 'spiderAdopted':
        case 'spiderPetted':
          sound.playSpider();
          fallback.recordSuccess();
          break;
        case 'silkCollected':
        case 'rubberHarvested':
          sound.playPickup();
          fallback.recordSuccess();
          break;
        case 'rejected':
          sound.playReject();
          triggerFallbackIfNeeded('blocked');
          break;
        case 'chasmStop':
          triggerFallbackIfNeeded('blocked');
          break;
      }
    }
  };

  adapter.onSnapshot((snapshot, dirtyChunks) => {
    latestSnapshot = snapshot;
    if (dirtyChunks === 'all') {
      mesher.rebuildAll(snapshot.worldChunksX, snapshot.worldChunksZ);
    } else if (dirtyChunks && dirtyChunks.length > 0) {
      mesher.rebuildChunks(dirtyChunks);
    }
    if (snapshot.events.length > 0) {
      handleEvents(snapshot.events);
    }
    syncHud();
  });

  await adapter.start();

  // Pointer & touch handling (1-Button default + Free/Follow camera drag)
  canvas.addEventListener('pointerdown', (e) => {
    sound.unlock();
    pointerDown = true;
    pointerId = e.pointerId;
    downX = e.clientX;
    downY = e.clientY;
    downTime = performance.now();
    dragged = false;
    holdTriggered = false;
    holdTargetVoxel = null;

    const hit = gameScene.raycast(
      e.clientX,
      e.clientY,
      mesher.getVoxelMeshes(),
      entities.getInteractableObjects(),
      mesher.getWaterMeshes()
    );
    hoverHit = hit;

    if (hit.kind === 'terrain' && hit.voxel) {
      const block = adapter.getBlock(hit.voxel.x, hit.voxel.y, hit.voxel.z);
      const allowHoldMine =
        selectedItem === null && (actionMode === 'mine' || !isDualActionTarget(block));
      if (allowHoldMine) {
        holdTargetVoxel = hit.voxel;
      }
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    hoverClientX = e.clientX;
    hoverClientY = e.clientY;
    if (pointerDown && e.pointerId === pointerId) {
      const dx = e.clientX - downX;
      const dy = e.clientY - downY;
      if (Math.hypot(dx, dy) > 10) {
        dragged = true;
        holdTargetVoxel = null;
        hud.setMineProgress(e.clientX, e.clientY, null);
        gameScene.orbit(e.movementX, e.movementY);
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
    if (!pointerDown || e.pointerId !== pointerId) return;
    pointerDown = false;
    pointerId = null;
    hud.setMineProgress(e.clientX, e.clientY, null);

    if (dragged || holdTriggered) {
      holdTargetVoxel = null;
      return;
    }

    const now = performance.now();
    const isDoubleClick =
      now - lastTapTime <= DOUBLE_CLICK_WINDOW_MS &&
      Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 42;
    lastTapTime = now;
    lastTapX = e.clientX;
    lastTapY = e.clientY;

    const hit = gameScene.raycast(
      e.clientX,
      e.clientY,
      mesher.getVoxelMeshes(),
      entities.getInteractableObjects(),
      mesher.getWaterMeshes()
    );
    hoverHit = hit;
    const p = getLocalPlayer();
    if (!p) return;

    // Double-click triggers jump (especially across chasm edges)
    if (isDoubleClick) {
      let dirX = Math.sin(p.yaw);
      let dirZ = Math.cos(p.yaw);
      if (hit.kind === 'terrain') {
        dirX = hit.point.x - p.x;
        dirZ = hit.point.z - p.z;
      }
      adapter.sendCommand({ type: 'doubleClickJump', dirX, dirZ });
      return;
    }

    // 1-Button placement flow: ALWAYS place at exact same voxel as ghost preview
    if (selectedItem) {
      const target = resolvePlacementTarget(e.clientX, e.clientY, hit, p, selectedItem);
      if (target) {
        if (selectedItem === 'rubber_balloon' || selectedItem === 'silk_balloon') {
          adapter.sendCommand({
            type: 'placeBalloon',
            x: target.x + 0.5,
            y: target.y,
            z: target.z + 0.5,
            kind: selectedItem === 'silk_balloon' ? 'silk' : 'rubber',
          });
        } else {
          adapter.sendCommand({
            type: 'placeBlock',
            x: target.x,
            y: target.y,
            z: target.z,
            item: selectedItem,
          });
        }
        return;
      }
    }

    // Entity interaction (spiders, silk balls, balloons)
    if (hit.kind === 'entity' && hit.targetType) {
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

    if (hit.kind === 'terrain' && hit.voxel) {
      const block = adapter.getBlock(hit.voxel.x, hit.voxel.y, hit.voxel.z);

      // Action mode explicitly set to mine on dual-capable object
      if (actionMode === 'mine' && isDualActionTarget(block)) {
        adapter.sendCommand({
          type: 'mineBlock',
          x: hit.voxel.x,
          y: hit.voxel.y,
          z: hit.voxel.z,
        });
        return;
      }

      // Default interact on rubber tree / ladder
      if (actionMode === 'interact' && isDualActionTarget(block)) {
        adapter.sendCommand({
          type: 'interact',
          x: hit.voxel.x + 0.5,
          y: hit.voxel.y,
          z: hit.voxel.z + 0.5,
          targetType: 'block',
        });
        return;
      }

      // 1-Click Swimming & Diving:
      // - If already in water and clicking a deep underwater block -> dive directly to that spot.
      // - If already submerged and clicking the surface -> swim up to surface.
      // - If clicking a pond/stream from land -> swim right in at the surface!
      if (!p.inWater && hit.waterPoint) {
        adapter.sendCommand({
          type: 'moveTo',
          x: hit.waterPoint.x,
          y: hit.waterPoint.y - 0.4,
          z: hit.waterPoint.z,
        });
        return;
      }
      if (p.inWater) {
        const blockAboveHit = adapter.getBlock(hit.voxel.x, hit.voxel.y + 1, hit.voxel.z);
        if (isWaterBlock(blockAboveHit)) {
          adapter.sendCommand({
            type: 'moveTo',
            x: hit.point.x,
            y: hit.point.y,
            z: hit.point.z,
          });
          return;
        }
        if (p.submerged && hit.waterPoint && hit.waterPoint.y > p.y + 0.7) {
          adapter.sendCommand({
            type: 'moveTo',
            x: hit.waterPoint.x,
            y: hit.waterPoint.y - 0.5,
            z: hit.waterPoint.z,
          });
          return;
        }
      }

      // Otherwise standard click-to-move (or swim onto dry shore)!
      adapter.sendCommand({
        type: 'moveTo',
        x: hit.point.x,
        y: hit.point.y,
        z: hit.point.z,
      });
      return;
    }

    // Clicked open water surface with no terrain behind it
    if (hit.waterPoint) {
      adapter.sendCommand({
        type: 'moveTo',
        x: hit.waterPoint.x,
        y: hit.waterPoint.y - 0.5,
        z: hit.waterPoint.z,
      });
    }
  };

  canvas.addEventListener('pointerup', handlePointerEnd);
  canvas.addEventListener('pointercancel', handlePointerEnd);
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      gameScene.zoom(e.deltaY);
    },
    { passive: false }
  );

  // Desktop keyboard support (especially handy in Multi-Button mode)
  const updateKeyDir = (): void => {
    let dx = 0;
    let dz = 0;
    if (keysHeld.has('KeyW') || keysHeld.has('ArrowUp')) dz -= 1;
    if (keysHeld.has('KeyS') || keysHeld.has('ArrowDown')) dz += 1;
    if (keysHeld.has('KeyA') || keysHeld.has('ArrowLeft')) dx -= 1;
    if (keysHeld.has('KeyD') || keysHeld.has('ArrowRight')) dx += 1;
    adapter.sendCommand({ type: 'moveDir', dx, dz });
  };

  window.addEventListener('keydown', (e) => {
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      if (!keysHeld.has(e.code)) {
        keysHeld.add(e.code);
        updateKeyDir();
      }
    } else if (e.code === 'Space') {
      const p = getLocalPlayer();
      if (p && (p.ridingBalloonId || p.inWater)) {
        adapter.sendCommand({ type: 'move3d', dx: 0, dy: 1, dz: 0, step: true });
      } else {
        const fwd = gameScene.getCameraForwardFlat();
        adapter.sendCommand({ type: 'doubleClickJump', dirX: fwd.x, dirZ: fwd.z });
      }
    } else if (e.code === 'KeyE') {
      adapter.sendCommand({ type: 'move3d', dx: 0, dy: 1, dz: 0, step: true });
    } else if (e.code === 'KeyQ' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      adapter.sendCommand({ type: 'move3d', dx: 0, dy: -1, dz: 0, step: true });
    }
  });
  window.addEventListener('keyup', (e) => {
    if (keysHeld.has(e.code)) {
      keysHeld.delete(e.code);
      updateKeyDir();
    }
  });

  // Main render loop
  let lastFrame = performance.now();
  let lastOccCheckX = -999;
  let lastOccCheckY = -999;
  let lastOccCheckZ = -999;
  let lastOccCamX = -999;
  let lastOccCamZ = -999;
  const loop = (now: number): void => {
    const dtSec = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    const timeSec = now / 1000;

    // Hold-to-mine progress ring
    if (pointerDown && !dragged && !holdTriggered && holdTargetVoxel) {
      const elapsed = now - downTime;
      const progress = Math.min(1, elapsed / HOLD_MINE_DURATION_MS);
      hud.setMineProgress(downX, downY, progress);
      if (elapsed >= HOLD_MINE_DURATION_MS) {
        holdTriggered = true;
        hud.setMineProgress(downX, downY, null);
        adapter.sendCommand({
          type: 'mineBlock',
          x: holdTargetVoxel.x,
          y: holdTargetVoxel.y,
          z: holdTargetVoxel.z,
        });
        holdTargetVoxel = null;
      }
    }

    // Periodic fallback inactivity check
    triggerFallbackIfNeeded('inactivity');

    if (latestSnapshot) {
      const me = getLocalPlayer();
      if (me) {
        gameScene.updateCamera(me, dtSec);
        gameScene.setUnderwaterFog(Boolean(me.submerged));
        const camPos = gameScene.camera.position;
        if (
          Math.hypot(me.x - lastOccCheckX, me.y - lastOccCheckY, me.z - lastOccCheckZ) > 0.15 ||
          Math.hypot(camPos.x - lastOccCamX, camPos.z - lastOccCamZ) > 0.25
        ) {
          lastOccCheckX = me.x;
          lastOccCheckY = me.y;
          lastOccCheckZ = me.z;
          lastOccCamX = camPos.x;
          lastOccCamZ = camPos.z;
          mesher.setOccludingVoxels(
            gameScene.computeOccludingVoxels(me, (x, y, z) => adapter.getBlock(x, y, z))
          );
        }
        // Floating near-figure arrow cluster ONLY while flying a balloon,
        // keeping the center completely clear for 1-click swimming & diving!
        const showArrows = Boolean(me.ridingBalloonId);
        if (showArrows) {
          const sp = gameScene.projectToScreen({ x: me.x, y: me.y + 0.65, z: me.z });
          hud.setFigureArrows(sp.visible, sp.x, sp.y, true);
        } else {
          hud.setFigureArrows(false, 0, 0, false);
        }
        if (selectedItem) {
          const ghostTarget = resolvePlacementTarget(hoverClientX, hoverClientY, hoverHit, me, selectedItem);
          if (ghostTarget) {
            const valid = checkPlacementPreview(
              me,
              ghostTarget.x,
              ghostTarget.y,
              ghostTarget.z,
              selectedItem
            );
            entities.setGhost(ghostTarget, valid, timeSec);
          } else {
            entities.setGhost(null, true, timeSec);
          }
        } else {
          entities.setGhost(null, true, timeSec);
        }
      }
      entities.update(
        latestSnapshot.players,
        adapter.playerId,
        latestSnapshot.personalSpiders,
        latestSnapshot.worldSpiders,
        latestSnapshot.silkBalls,
        latestSnapshot.balloons,
        gameScene.camera,
        mesher.getVoxelMeshes(),
        timeSec,
        dtSec
      );
    }

    gameScene.render();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

void bootstrap();
