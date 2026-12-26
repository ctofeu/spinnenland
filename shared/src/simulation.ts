import {
  BALLOON_SPECS,
  BLOCK_PALETTE,
  BLOCK_TO_ID,
  CHUNK_SIZE,
  CLIMB_SPEED,
  CRAFTING_RECIPES,
  GRAVITY,
  INTERACT_RADIUS,
  JUMP_HORIZONTAL_SPEED,
  JUMP_VELOCITY,
  MAX_PERSONAL_SPIDERS_PER_PLAYER,
  MINE_RADIUS,
  PLACEABLE_BLOCK_ITEMS,
  PLACE_RADIUS,
  PLAYER_HEIGHT,
  PLAYER_PALETTE,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  RECIPE_ORDER,
  SILK_BALL_MAX_GLOBAL,
  SILK_BALL_MAX_NEARBY,
  SILK_BALL_NEARBY_RADIUS,
  SILK_DROP_COOLDOWN_MS,
  SILK_PICKUP_RADIUS,
  STARTER_INVENTORY,
  WORLD_CHUNKS_X,
  WORLD_CHUNKS_Z,
  WORLD_HEIGHT,
  WORLD_WIDTH_X,
  WORLD_WIDTH_Z,
  isBlockReplaceable,
  isSolidBlock,
} from './constants';
import { deserializeSave, serializeChunks, serializeSave } from './saveFormat';
import type {
  ActionMode,
  Balloon,
  BlockType,
  ChunkData,
  ClientCommand,
  ItemType,
  PersonalSpider,
  PlacementCheckResult,
  PlayerLook,
  PlayerState,
  RecipeId,
  SilkBall,
  SimEvent,
  SpinnenlandSaveFile,
  ToolType,
  WorldSnapshot,
  WorldSpider,
} from './types';
import { chunkIndex, generateStarterWorld, voxelIndex } from './worldGen';

interface QueuedCommand {
  playerId: string;
  command: ClientCommand;
}

export function getAutoTool(targetBlock: BlockType, actionMode: ActionMode): ToolType {
  if (actionMode === 'interact') return 'hand';
  switch (targetBlock) {
    case 'stone':
      return 'pickaxe';
    case 'grass':
    case 'dirt':
    case 'sand':
      return 'shovel';
    case 'wood':
    case 'rubber_tree':
      return 'axe';
    default:
      return 'hand';
  }
}

export function isDualActionTarget(block: BlockType): boolean {
  return block === 'rubber_tree' || block === 'ladder';
}

export class WorldSimulation {
  seed: number;
  tickCount = 0;
  chunks: Map<string, ChunkData>;
  players = new Map<string, PlayerState>();
  personalSpiders = new Map<string, PersonalSpider>();
  worldSpiders = new Map<string, WorldSpider>();
  silkBalls = new Map<string, SilkBall>();
  balloons = new Map<string, Balloon>();
  spawnPoint: { x: number; y: number; z: number };

  private commandQueue: QueuedCommand[] = [];
  private pendingEvents: SimEvent[] = [];
  private pendingChunkUpdates: { x: number; y: number; z: number; block: BlockType }[] = [];
  private dirtyChunks = new Set<string>();
  private simTimeMs = 0;
  private nextEntitySeq = 1;
  private jumpDirByPlayer = new Map<string, { x: number; z: number }>();
  private moveDirByPlayer = new Map<string, { dx: number; dz: number }>();

  constructor(seed = 421337) {
    const generated = generateStarterWorld(seed);
    this.seed = generated.seed;
    this.chunks = generated.chunks;
    this.spawnPoint = generated.spawnPoint;
    for (const s of generated.worldSpiders) {
      this.worldSpiders.set(s.id, s);
    }
  }

  private nextId(prefix: string): string {
    return `${prefix}-${this.nextEntitySeq++}`;
  }

  inBounds(x: number, y: number, z: number): boolean {
    return x >= 0 && x < WORLD_WIDTH_X && z >= 0 && z < WORLD_WIDTH_Z && y >= 0 && y < WORLD_HEIGHT;
  }

  getBlock(x: number, y: number, z: number): BlockType {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (!this.inBounds(ix, iy, iz)) return 'air';
    const cx = Math.floor(ix / CHUNK_SIZE);
    const cz = Math.floor(iz / CHUNK_SIZE);
    const lx = ix - cx * CHUNK_SIZE;
    const lz = iz - cz * CHUNK_SIZE;
    const chunk = this.chunks.get(chunkIndex(cx, cz));
    if (!chunk) return 'air';
    return BLOCK_PALETTE[chunk.blocks[voxelIndex(lx, iy, lz)]] ?? 'air';
  }

  setBlock(x: number, y: number, z: number, block: BlockType): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (!this.inBounds(ix, iy, iz)) return false;
    const cx = Math.floor(ix / CHUNK_SIZE);
    const cz = Math.floor(iz / CHUNK_SIZE);
    const lx = ix - cx * CHUNK_SIZE;
    const lz = iz - cz * CHUNK_SIZE;
    const key = chunkIndex(cx, cz);
    const chunk = this.chunks.get(key);
    if (!chunk) return false;
    const nextId = BLOCK_TO_ID[block];
    const idx = voxelIndex(lx, iy, lz);
    if (chunk.blocks[idx] === nextId) return false;
    chunk.blocks[idx] = nextId;
    this.dirtyChunks.add(key);
    this.pendingChunkUpdates.push({ x: ix, y: iy, z: iz, block });
    return true;
  }

  consumeDirtyChunks(): string[] {
    const list = Array.from(this.dirtyChunks);
    this.dirtyChunks.clear();
    return list;
  }

  consumeChunkUpdates(): { x: number; y: number; z: number; block: BlockType }[] {
    const list = this.pendingChunkUpdates;
    this.pendingChunkUpdates = [];
    return list;
  }

  findSurfaceY(x: number, z: number): number {
    const ix = Math.max(0, Math.min(WORLD_WIDTH_X - 1, Math.floor(x)));
    const iz = Math.max(0, Math.min(WORLD_WIDTH_Z - 1, Math.floor(z)));
    for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
      if (isSolidBlock(this.getBlock(ix, y, iz))) {
        return y + 1;
      }
    }
    return 1;
  }

  connectPlayer(playerId: string, look?: Partial<PlayerLook>): PlayerState {
    const existing = this.players.get(playerId);
    if (existing) {
      existing.connected = true;
      existing.frozen = false;
      if (look?.colorIndex !== undefined) {
        const preset = PLAYER_PALETTE[Math.abs(look.colorIndex) % PLAYER_PALETTE.length];
        existing.look = { ...preset };
      }
      this.pendingEvents.push({ type: 'playerReconnected', playerId });
      return existing;
    }

    const idx = this.players.size;
    const preset =
      look?.colorIndex !== undefined
        ? PLAYER_PALETTE[Math.abs(look.colorIndex) % PLAYER_PALETTE.length]
        : PLAYER_PALETTE[idx % PLAYER_PALETTE.length];

    // Slight spiral offset so new players don't stack identically
    const offsetAngle = idx * 1.4;
    const offsetDist = idx === 0 ? 0 : Math.min(2.0, 0.8 + idx * 0.3);
    const sx = this.spawnPoint.x + Math.cos(offsetAngle) * offsetDist;
    const sz = this.spawnPoint.z + Math.sin(offsetAngle) * offsetDist;
    const sy = this.findSurfaceY(sx, sz);

    const player: PlayerState = {
      id: playerId,
      x: sx,
      y: sy,
      z: sz,
      vy: 0,
      yaw: 0,
      onGround: true,
      onLadder: false,
      atChasmEdge: false,
      connected: true,
      frozen: false,
      look: { ...preset },
      inventory: { ...STARTER_INVENTORY },
      moveTarget: null,
      ridingBalloonId: null,
      moving: false,
      lastActionTick: this.tickCount,
      personalSpiderId: null,
    };
    this.players.set(playerId, player);
    return player;
  }

  disconnectPlayer(playerId: string): boolean {
    const player = this.players.get(playerId);
    if (!player) return false;
    player.connected = false;
    player.frozen = true;
    player.moveTarget = null;
    player.moving = false;
    player.vy = 0;
    this.moveDirByPlayer.delete(playerId);
    this.jumpDirByPlayer.delete(playerId);
    this.pendingEvents.push({ type: 'playerFrozen', playerId });
    return true;
  }

  /** Explicit host cleanup of frozen disconnected players. */
  cleanupDisconnectedPlayers(): string[] {
    const removed: string[] = [];
    for (const [id, player] of this.players.entries()) {
      if (!player.connected && player.frozen) {
        if (player.ridingBalloonId) {
          const balloon = this.balloons.get(player.ridingBalloonId);
          if (balloon && balloon.riderId === id) {
            balloon.riderId = null;
            balloon.active = false;
          }
        }
        if (player.personalSpiderId) {
          this.personalSpiders.delete(player.personalSpiderId);
        }
        this.players.delete(id);
        this.moveDirByPlayer.delete(id);
        this.jumpDirByPlayer.delete(id);
        removed.push(id);
      }
    }
    return removed;
  }

  getPersonalSpiderCount(playerId: string): number {
    let count = 0;
    for (const spider of this.personalSpiders.values()) {
      if (spider.ownerId === playerId) count++;
    }
    return count;
  }

  getAvailableRecipes(playerId: string): RecipeId[] {
    const player = this.players.get(playerId);
    if (!player) return [];
    return RECIPE_ORDER.filter((recipeId) => {
      const def = CRAFTING_RECIPES[recipeId];
      for (const [item, needed] of Object.entries(def.inputs)) {
        if ((player.inventory[item as ItemType] ?? 0) < (needed ?? 0)) {
          return false;
        }
      }
      return true;
    });
  }

  canPlaceBlock(
    playerId: string,
    x: number,
    y: number,
    z: number,
    item: ItemType
  ): PlacementCheckResult {
    const player = this.players.get(playerId);
    if (!player) return { ok: false, reason: 'player_missing' };
    if (player.frozen) return { ok: false, reason: 'player_frozen' };
    if (!PLACEABLE_BLOCK_ITEMS.has(item)) return { ok: false, reason: 'invalid_item' };

    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);

    if (!this.inBounds(ix, iy, iz)) return { ok: false, reason: 'out_of_bounds' };
    if ((player.inventory[item] ?? 0) <= 0) return { ok: false, reason: 'no_item' };

    const dist = Math.hypot(
      ix + 0.5 - player.x,
      iy + 0.5 - (player.y + PLAYER_HEIGHT * 0.5),
      iz + 0.5 - player.z
    );
    if (dist > PLACE_RADIUS) return { ok: false, reason: 'out_of_range' };

    const incoming = item as BlockType;
    const current = this.getBlock(ix, iy, iz);
    if (!isBlockReplaceable(current, incoming)) {
      return { ok: false, reason: 'occupied' };
    }

    // Note: Other players' figures NEVER block placement!
    // Only check pillar collision for the placing player's OWN feet voxel.
    if (isSolidBlock(incoming)) {
      const pMinX = player.x - PLAYER_RADIUS * 0.8;
      const pMaxX = player.x + PLAYER_RADIUS * 0.8;
      const pMinZ = player.z - PLAYER_RADIUS * 0.8;
      const pMaxZ = player.z + PLAYER_RADIUS * 0.8;
      const overlapsHoriz = ix + 1 > pMinX && ix < pMaxX && iz + 1 > pMinZ && iz < pMaxZ;
      const feetY = Math.floor(player.y + 0.01);
      const headY = Math.floor(player.y + PLAYER_HEIGHT - 0.01);

      if (overlapsHoriz && iy >= feetY && iy <= headY) {
        // Placing directly at player's feet voxel: allow pillar lift ONLY if headroom directly above is free
        if (iy === feetY) {
          const above1 = this.getBlock(ix, iy + 1, iz);
          const above2 = this.getBlock(ix, iy + 2, iz);
          const headroomOk =
            this.inBounds(ix, iy + 2, iz) && !isSolidBlock(above1) && !isSolidBlock(above2);
          if (!headroomOk) {
            return { ok: false, reason: 'pillar_blocked' };
          }
          return { ok: true, pillarLift: true };
        }
        // Placing directly inside player's head space without feet lift slot
        return { ok: false, reason: 'pillar_blocked' };
      }
    }

    return { ok: true, pillarLift: false };
  }

  enqueueCommand(playerId: string, command: ClientCommand): void {
    this.commandQueue.push({ playerId, command });
  }

  tick(dtMs: number): SimEvent[] {
    const dtSec = Math.min(0.1, Math.max(0.001, dtMs / 1000));
    this.tickCount++;
    this.simTimeMs += dtMs;

    // 1. Process commands strictly in arrival order ("wer zuerst am Server ankommt, gewinnt")
    const queued = this.commandQueue;
    this.commandQueue = [];
    for (const item of queued) {
      this.executeCommand(item.playerId, item.command);
    }

    // 2. Step players (movement, auto-step, chasm edge stop, jump, ladder, balloon riding)
    for (const player of this.players.values()) {
      if (player.frozen) continue;
      this.updatePlayerPhysics(player, dtSec);
      this.collectNearbySilk(player);
    }

    // 3. Step personal spiders (gently follow their owners)
    for (const spider of this.personalSpiders.values()) {
      this.updatePersonalSpider(spider, dtMs, dtSec);
    }

    // 4. Step world spiders (drop silk balls with hard nearby cap)
    for (const spider of this.worldSpiders.values()) {
      this.updateWorldSpider(spider, dtMs);
    }

    // 5. Step balloons (smooth lift/bobbing according to BalloonKind specs)
    for (const balloon of this.balloons.values()) {
      this.updateBalloon(balloon, dtSec);
    }

    const events = this.pendingEvents;
    this.pendingEvents = [];
    return events;
  }

  private executeCommand(playerId: string, command: ClientCommand): void {
    const player = this.players.get(playerId);
    if (!player || player.frozen) return;

    player.lastActionTick = this.tickCount;

    switch (command.type) {
      case 'moveTo': {
        // While airborne (and not on ladder), clicks have NO effect per SPECS.md
        if (!player.onGround && !player.onLadder && !player.ridingBalloonId) {
          return;
        }
        // Dismount balloon if clicking somewhere on ground
        if (player.ridingBalloonId) {
          this.dismountBalloon(player);
        }
        const tx = Math.max(0.5, Math.min(WORLD_WIDTH_X - 0.5, command.x));
        const tz = Math.max(0.5, Math.min(WORLD_WIDTH_Z - 0.5, command.z));
        player.moveTarget = { x: tx, y: command.y, z: tz };
        player.atChasmEdge = false;
        this.moveDirByPlayer.delete(playerId);
        return;
      }

      case 'stopMove': {
        player.moveTarget = null;
        player.moving = false;
        this.moveDirByPlayer.delete(playerId);
        return;
      }

      case 'moveDir': {
        if (!player.onGround && !player.onLadder && !player.ridingBalloonId) {
          return;
        }
        if (Math.abs(command.dx) < 0.01 && Math.abs(command.dz) < 0.01) {
          this.moveDirByPlayer.delete(playerId);
          player.moving = false;
          return;
        }
        if (player.ridingBalloonId) {
          this.dismountBalloon(player);
        }
        const len = Math.hypot(command.dx, command.dz);
        this.moveDirByPlayer.set(playerId, { dx: command.dx / len, dz: command.dz / len });
        player.moveTarget = null;
        return;
      }

      case 'doubleClickJump': {
        // While airborne, clicks have NO effect per SPECS.md
        if (!player.onGround && !player.onLadder) {
          return;
        }
        player.onGround = false;
        player.onLadder = false;
        player.atChasmEdge = false;
        player.vy = JUMP_VELOCITY;

        let dirX = command.dirX ?? Math.sin(player.yaw);
        let dirZ = command.dirZ ?? Math.cos(player.yaw);
        const len = Math.hypot(dirX, dirZ);
        if (len > 0.001) {
          dirX /= len;
          dirZ /= len;
          player.yaw = Math.atan2(dirX, dirZ);
          this.jumpDirByPlayer.set(playerId, { x: dirX, z: dirZ });
        } else {
          this.jumpDirByPlayer.set(playerId, { x: 0, z: 0 });
        }
        player.moveTarget = null;
        this.pendingEvents.push({ type: 'jumped', playerId });
        return;
      }

      case 'placeBlock': {
        const check = this.canPlaceBlock(playerId, command.x, command.y, command.z, command.item);
        if (!check.ok) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'placeBlock',
            reason: check.reason ?? 'occupied',
            x: Math.floor(command.x),
            y: Math.floor(command.y),
            z: Math.floor(command.z),
          });
          return;
        }
        const ix = Math.floor(command.x);
        const iy = Math.floor(command.y);
        const iz = Math.floor(command.z);
        const block = command.item as BlockType;
        this.setBlock(ix, iy, iz, block);
        this.addInventory(player, command.item, -1);

        if (check.pillarLift) {
          player.y = iy + 1;
          player.vy = 0;
          player.onGround = true;
        }
        this.pendingEvents.push({
          type: 'placed',
          playerId,
          x: ix,
          y: iy,
          z: iz,
          block,
          pillarLift: Boolean(check.pillarLift),
        });
        return;
      }

      case 'placeBalloon': {
        const item: ItemType = command.kind === 'silk' ? 'silk_balloon' : 'rubber_balloon';
        if ((player.inventory[item] ?? 0) <= 0) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'placeBalloon',
            reason: 'no_item',
          });
          return;
        }
        const dist = Math.hypot(command.x - player.x, command.z - player.z);
        if (dist > PLACE_RADIUS + 1) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'placeBalloon',
            reason: 'out_of_range',
          });
          return;
        }
        this.addInventory(player, item, -1);
        const spec = BALLOON_SPECS[command.kind];
        const id = this.nextId('balloon');
        const anchorY = Math.max(1, command.y);
        const balloon: Balloon = {
          id,
          kind: command.kind,
          x: command.x,
          y: anchorY + 1.2,
          z: command.z,
          anchorX: command.x,
          anchorY,
          anchorZ: command.z,
          color: spec.color,
          riderId: null,
          active: false,
        };
        this.balloons.set(id, balloon);
        this.pendingEvents.push({
          type: 'balloonPlaced',
          playerId,
          balloonId: id,
          kind: command.kind,
        });
        return;
      }

      case 'mineBlock': {
        const ix = Math.floor(command.x);
        const iy = Math.floor(command.y);
        const iz = Math.floor(command.z);
        if (!this.inBounds(ix, iy, iz) || iy === 0) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'mineBlock',
            reason: 'out_of_bounds',
            x: ix,
            y: iy,
            z: iz,
          });
          return;
        }
        const dist = Math.hypot(
          ix + 0.5 - player.x,
          iy + 0.5 - (player.y + PLAYER_HEIGHT * 0.5),
          iz + 0.5 - player.z
        );
        if (dist > MINE_RADIUS) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'mineBlock',
            reason: 'out_of_range',
            x: ix,
            y: iy,
            z: iz,
          });
          return;
        }
        const block = this.getBlock(ix, iy, iz);
        if (block === 'air') {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'mineBlock',
            reason: 'occupied',
            x: ix,
            y: iy,
            z: iz,
          });
          return;
        }
        this.setBlock(ix, iy, iz, 'air');
        const dropped: ItemType = block === 'rubber_tree' ? 'rubber' : (block as ItemType);
        this.addInventory(player, dropped, 1);
        this.pendingEvents.push({
          type: 'mined',
          playerId,
          x: ix,
          y: iy,
          z: iz,
          block,
          dropped,
        });
        return;
      }

      case 'interact': {
        this.handleInteract(player, command);
        return;
      }

      case 'craft': {
        const def = CRAFTING_RECIPES[command.recipeId];
        if (!def) return;
        for (const [item, needed] of Object.entries(def.inputs)) {
          if ((player.inventory[item as ItemType] ?? 0) < (needed ?? 0)) {
            this.pendingEvents.push({
              type: 'rejected',
              playerId,
              action: 'craft',
              reason: 'no_item',
            });
            return;
          }
        }
        for (const [item, needed] of Object.entries(def.inputs)) {
          this.addInventory(player, item as ItemType, -(needed ?? 0));
        }
        this.addInventory(player, def.output.item, def.output.count);
        this.pendingEvents.push({
          type: 'crafted',
          playerId,
          recipeId: command.recipeId,
          item: def.output.item,
          count: def.output.count,
        });
        return;
      }

      case 'setLook': {
        const preset = PLAYER_PALETTE[Math.abs(command.colorIndex) % PLAYER_PALETTE.length];
        player.look = { ...preset };
        if (player.personalSpiderId) {
          const sp = this.personalSpiders.get(player.personalSpiderId);
          if (sp) sp.color = preset.accentColor;
        }
        return;
      }

      case 'callSpider': {
        if (!player.personalSpiderId) {
          // Adopt personal spider directly (max 1 per player)
          this.adoptPersonalSpider(player);
        } else {
          const sp = this.personalSpiders.get(player.personalSpiderId);
          if (sp) {
            sp.happyTimerMs = 1500;
            sp.x = player.x + 1.0;
            sp.y = player.y;
            sp.z = player.z;
            this.pendingEvents.push({ type: 'spiderPetted', playerId, spiderId: sp.id });
          }
        }
        return;
      }
    }
  }

  private handleInteract(
    player: PlayerState,
    command: Extract<ClientCommand, { type: 'interact' }>
  ): void {
    const dist = Math.hypot(command.x - player.x, command.z - player.z);
    if (dist > INTERACT_RADIUS + 1) {
      this.pendingEvents.push({
        type: 'rejected',
        playerId: player.id,
        action: 'interact',
        reason: 'out_of_range',
      });
      return;
    }

    if (command.targetType === 'balloon' && command.targetId) {
      const balloon = this.balloons.get(command.targetId);
      if (!balloon) return;
      if (player.ridingBalloonId === balloon.id) {
        this.dismountBalloon(player);
        this.pendingEvents.push({
          type: 'balloonToggled',
          playerId: player.id,
          balloonId: balloon.id,
          riding: false,
        });
      } else if (!balloon.riderId) {
        balloon.riderId = player.id;
        balloon.active = true;
        player.ridingBalloonId = balloon.id;
        player.moveTarget = null;
        player.vy = 0;
        this.pendingEvents.push({
          type: 'balloonToggled',
          playerId: player.id,
          balloonId: balloon.id,
          riding: true,
        });
      }
      return;
    }

    if (command.targetType === 'silk_ball' && command.targetId) {
      const silk = this.silkBalls.get(command.targetId);
      if (silk) {
        this.silkBalls.delete(silk.id);
        this.addInventory(player, 'silk', 1);
        this.pendingEvents.push({ type: 'silkCollected', playerId: player.id, silkId: silk.id });
      }
      return;
    }

    if (command.targetType === 'world_spider' || command.targetType === 'personal_spider') {
      if (this.getPersonalSpiderCount(player.id) < MAX_PERSONAL_SPIDERS_PER_PLAYER) {
        this.adoptPersonalSpider(player);
      } else if (player.personalSpiderId) {
        const sp = this.personalSpiders.get(player.personalSpiderId);
        if (sp) sp.happyTimerMs = 1500;
        this.pendingEvents.push({
          type: 'spiderPetted',
          playerId: player.id,
          spiderId: player.personalSpiderId,
        });
      }
      return;
    }

    // Block interactions
    const block = this.getBlock(command.x, command.y, command.z);
    if (block === 'rubber_tree') {
      this.addInventory(player, 'rubber', 1);
      this.pendingEvents.push({ type: 'rubberHarvested', playerId: player.id });
      return;
    }
    if (block === 'ladder') {
      player.moveTarget = {
        x: Math.floor(command.x) + 0.5,
        y: Math.floor(command.y) + 1,
        z: Math.floor(command.z) + 0.5,
      };
      return;
    }

    // Otherwise fall back to click-to-move for friendly 1-button UX
    if (player.onGround || player.onLadder) {
      player.moveTarget = {
        x: Math.max(0.5, Math.min(WORLD_WIDTH_X - 0.5, command.x)),
        y: command.y,
        z: Math.max(0.5, Math.min(WORLD_WIDTH_Z - 0.5, command.z)),
      };
    }
  }

  private adoptPersonalSpider(player: PlayerState): void {
    // Hard limit: max 1 personal spider per player
    if (this.getPersonalSpiderCount(player.id) >= MAX_PERSONAL_SPIDERS_PER_PLAYER) {
      return;
    }
    const id = this.nextId('personal-spider');
    const spider: PersonalSpider = {
      id,
      ownerId: player.id,
      x: player.x + 0.9,
      y: player.y,
      z: player.z + 0.5,
      yaw: player.yaw,
      color: player.look.accentColor,
      happyTimerMs: 1500,
    };
    this.personalSpiders.set(id, spider);
    player.personalSpiderId = id;
    this.pendingEvents.push({ type: 'spiderAdopted', playerId: player.id, spiderId: id });
  }

  private dismountBalloon(player: PlayerState): void {
    if (!player.ridingBalloonId) return;
    const balloon = this.balloons.get(player.ridingBalloonId);
    if (balloon && balloon.riderId === player.id) {
      balloon.riderId = null;
      balloon.active = false;
    }
    player.ridingBalloonId = null;
    player.vy = 0;
  }

  private addInventory(player: PlayerState, item: ItemType, delta: number): void {
    const next = Math.max(0, (player.inventory[item] ?? 0) + delta);
    player.inventory[item] = next;
  }

  private isColumnBlocked(x: number, feetY: number, z: number): boolean {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    if (ix < 0 || ix >= WORLD_WIDTH_X || iz < 0 || iz >= WORLD_WIDTH_Z) return true;
    const b1 = this.getBlock(ix, Math.floor(feetY + 0.1), iz);
    const b2 = this.getBlock(ix, Math.floor(feetY + PLAYER_HEIGHT - 0.05), iz);
    return isSolidBlock(b1) || isSolidBlock(b2);
  }

  private hasFloorAt(x: number, feetY: number, z: number): boolean {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const belowY = Math.floor(feetY - 0.05);
    if (belowY < 0) return true;
    const b = this.getBlock(ix, belowY, iz);
    return isSolidBlock(b) || b === 'ladder';
  }

  private isLadderAt(x: number, y: number, z: number): boolean {
    const b = this.getBlock(Math.floor(x), Math.floor(y + 0.2), Math.floor(z));
    return b === 'ladder';
  }

  private updatePlayerPhysics(player: PlayerState, dtSec: number): void {
    // Riding a balloon: smoothly track balloon height (no damage ever)
    if (player.ridingBalloonId) {
      const balloon = this.balloons.get(player.ridingBalloonId);
      if (!balloon) {
        player.ridingBalloonId = null;
      } else {
        player.x = balloon.x;
        player.z = balloon.z;
        player.y = Math.max(1, balloon.y - PLAYER_HEIGHT - 0.4);
        player.onGround = false;
        player.moving = false;
        return;
      }
    }

    // Check ladder state
    const touchingLadder =
      this.isLadderAt(player.x, player.y, player.z) ||
      this.isLadderAt(player.x, player.y + 0.6, player.z);

    // Airborne jump physics (ignore click-to-move while in air!)
    if (!player.onGround && !touchingLadder) {
      const jumpDir = this.jumpDirByPlayer.get(player.id);
      if (jumpDir) {
        const nx = player.x + jumpDir.x * JUMP_HORIZONTAL_SPEED * dtSec;
        const nz = player.z + jumpDir.z * JUMP_HORIZONTAL_SPEED * dtSec;
        if (!this.isColumnBlocked(nx, player.y, nz)) {
          player.x = Math.max(0.4, Math.min(WORLD_WIDTH_X - 0.4, nx));
          player.z = Math.max(0.4, Math.min(WORLD_WIDTH_Z - 0.4, nz));
        } else if (!this.isColumnBlocked(nx, player.y + 1, nz)) {
          // Allow landing on a 1-block ledge during jump
          player.x = Math.max(0.4, Math.min(WORLD_WIDTH_X - 0.4, nx));
          player.z = Math.max(0.4, Math.min(WORLD_WIDTH_Z - 0.4, nz));
          player.y = Math.floor(player.y) + 1;
        }
      }

      player.vy -= GRAVITY * dtSec;
      const nextY = player.y + player.vy * dtSec;

      if (player.vy <= 0 && this.hasFloorAt(player.x, nextY, player.z)) {
        const supportY = Math.floor(nextY - 0.05) + 1;
        player.y = Math.max(1, supportY);
        player.vy = 0;
        player.onGround = true;
        player.atChasmEdge = false;
        this.jumpDirByPlayer.delete(player.id);
      } else {
        player.y = nextY;
      }

      // Safety clamp: no void death ever!
      if (player.y < 1) {
        player.y = this.findSurfaceY(player.x, player.z);
        player.vy = 0;
        player.onGround = true;
        this.jumpDirByPlayer.delete(player.id);
      }

      player.moving = true;
      return;
    }

    // Ladder climbing
    if (touchingLadder) {
      player.onLadder = true;
      const ladderTopClear = !this.isLadderAt(player.x, player.y + 0.9, player.z);
      const nextY = player.y + CLIMB_SPEED * dtSec;
      if (
        !isSolidBlock(
          this.getBlock(Math.floor(player.x), Math.floor(nextY + PLAYER_HEIGHT), Math.floor(player.z))
        )
      ) {
        player.y = Math.min(WORLD_HEIGHT - 2, nextY);
        player.vy = 0;
        player.onGround = false;
        player.moving = true;
        if (ladderTopClear && player.moveTarget) {
          // Step smoothly onto top edge behind the ladder
          const stepDirs = [
            [0, -1],
            [0, 1],
            [1, 0],
            [-1, 0],
          ];
          for (const [sdx, sdz] of stepDirs) {
            const lx = Math.floor(player.x) + sdx + 0.5;
            const lz = Math.floor(player.z) + sdz + 0.5;
            if (
              this.hasFloorAt(lx, Math.floor(player.y), lz) &&
              !this.isColumnBlocked(lx, Math.floor(player.y), lz)
            ) {
              player.x = lx;
              player.z = lz;
              player.y = Math.floor(player.y);
              player.onLadder = false;
              player.onGround = true;
              player.moveTarget = null;
              break;
            }
          }
        }
        return;
      }
    } else {
      player.onLadder = false;
    }

    // Grounded movement (either click-to-move target or directional key input)
    let dirX = 0;
    let dirZ = 0;
    let stepDist = PLAYER_SPEED * dtSec;
    const heldDir = this.moveDirByPlayer.get(player.id);

    if (heldDir) {
      dirX = heldDir.dx;
      dirZ = heldDir.dz;
    } else if (player.moveTarget) {
      const dx = player.moveTarget.x - player.x;
      const dz = player.moveTarget.z - player.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= 0.12) {
        player.moveTarget = null;
        player.moving = false;
        return;
      }
      dirX = dx / dist;
      dirZ = dz / dist;
      stepDist = Math.min(stepDist, dist);
    } else {
      player.moving = false;
      // Check if floor vanished underneath (e.g. mined away)
      if (!this.hasFloorAt(player.x, player.y, player.z)) {
        player.onGround = false;
        player.vy = 0;
      }
      return;
    }

    player.yaw = Math.atan2(dirX, dirZ);
    const nx = Math.max(0.4, Math.min(WORLD_WIDTH_X - 0.4, player.x + dirX * stepDist));
    const nz = Math.max(0.4, Math.min(WORLD_WIDTH_Z - 0.4, player.z + dirZ * stepDist));

    // Check if next step enters a ladder voxel
    if (this.isLadderAt(nx, player.y, nz)) {
      player.x = Math.floor(nx) + 0.5;
      player.z = Math.floor(nz) + 0.5;
      player.onLadder = true;
      player.moving = true;
      return;
    }

    // Check blocked / 1-block auto-step-up
    if (this.isColumnBlocked(nx, player.y, nz)) {
      const canStepUp =
        !this.isColumnBlocked(nx, player.y + 1, nz) &&
        !isSolidBlock(
          this.getBlock(Math.floor(player.x), Math.floor(player.y + 2.0), Math.floor(player.z))
        );
      if (canStepUp) {
        player.x = nx;
        player.z = nz;
        player.y = Math.floor(player.y) + 1;
        player.onGround = true;
        player.atChasmEdge = false;
        player.moving = true;
        return;
      }
      // Obstacle >= 2 blocks: stop movement
      player.moveTarget = null;
      player.moving = false;
      return;
    }

    // Check ground depth at next position:
    // - 0 drop: flat walk
    // - 1 block drop: gentle step down
    // - >= 2 block drop: chasm edge stop! (double-click jumps across)
    if (this.hasFloorAt(nx, player.y, nz)) {
      player.x = nx;
      player.z = nz;
      player.onGround = true;
      player.atChasmEdge = false;
      player.moving = true;
    } else if (this.hasFloorAt(nx, player.y - 1, nz)) {
      player.x = nx;
      player.z = nz;
      player.y = Math.max(1, Math.floor(player.y) - 1);
      player.onGround = true;
      player.atChasmEdge = false;
      player.moving = true;
    } else {
      // Stop safely at the edge of the chasm!
      player.moveTarget = null;
      player.moving = false;
      player.atChasmEdge = true;
      this.pendingEvents.push({ type: 'chasmStop', playerId: player.id });
    }
  }

  private collectNearbySilk(player: PlayerState): void {
    for (const [id, silk] of this.silkBalls.entries()) {
      const d = Math.hypot(silk.x - player.x, silk.z - player.z);
      const dy = Math.abs(silk.y - (player.y + 0.5));
      if (d <= SILK_PICKUP_RADIUS && dy <= 3.0) {
        this.silkBalls.delete(id);
        this.addInventory(player, 'silk', 1);
        this.pendingEvents.push({ type: 'silkCollected', playerId: player.id, silkId: id });
      }
    }
  }

  private updatePersonalSpider(spider: PersonalSpider, dtMs: number, dtSec: number): void {
    if (spider.happyTimerMs > 0) {
      spider.happyTimerMs = Math.max(0, spider.happyTimerMs - dtMs);
    }
    const owner = this.players.get(spider.ownerId);
    if (!owner) return;

    const targetX = owner.x - Math.sin(owner.yaw) * 1.1 + 0.5;
    const targetZ = owner.z - Math.cos(owner.yaw) * 1.1;
    const dx = targetX - spider.x;
    const dz = targetZ - spider.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.6) {
      const speed = Math.min(3.8, dist * 2.2);
      spider.x += (dx / dist) * speed * dtSec;
      spider.z += (dz / dist) * speed * dtSec;
      spider.yaw = Math.atan2(dx, dz);
    }
    const groundY = this.findSurfaceY(spider.x, spider.z);
    spider.y = owner.ridingBalloonId ? owner.y + 0.2 : groundY;
  }

  private updateWorldSpider(spider: WorldSpider, dtMs: number): void {
    spider.dropTimerMs -= dtMs;
    if (spider.dropTimerMs > 0) return;
    spider.dropTimerMs = SILK_DROP_COOLDOWN_MS;

    // Enforce hard nearby cap around this spider: recycle oldest if at limit
    const nearby: SilkBall[] = [];
    for (const ball of this.silkBalls.values()) {
      const d = Math.hypot(ball.x - spider.homeX, ball.z - spider.homeZ);
      if (d <= SILK_BALL_NEARBY_RADIUS) {
        nearby.push(ball);
      }
    }
    while (nearby.length >= SILK_BALL_MAX_NEARBY) {
      nearby.sort((a, b) => a.seq - b.seq);
      const oldest = nearby.shift();
      if (oldest) this.silkBalls.delete(oldest.id);
    }

    // Enforce global cap too
    while (this.silkBalls.size >= SILK_BALL_MAX_GLOBAL) {
      let oldestGlobal: SilkBall | null = null;
      for (const ball of this.silkBalls.values()) {
        if (!oldestGlobal || ball.seq < oldestGlobal.seq) oldestGlobal = ball;
      }
      if (oldestGlobal) this.silkBalls.delete(oldestGlobal.id);
      else break;
    }

    // Deterministic gentle radial spread around the web
    const angle = ((this.nextEntitySeq * 2.39996) % (Math.PI * 2));
    const rad = 0.7 + ((this.nextEntitySeq % 3) * 0.45);
    const sx = Math.max(1, Math.min(WORLD_WIDTH_X - 1, spider.homeX + Math.cos(angle) * rad));
    const sz = Math.max(1, Math.min(WORLD_WIDTH_Z - 1, spider.homeZ + Math.sin(angle) * rad));
    const groundY = this.findSurfaceY(sx, sz);

    const seq = this.nextEntitySeq;
    const id = this.nextId('silk');
    this.silkBalls.set(id, {
      id,
      spiderId: spider.id,
      x: sx,
      y: groundY + 0.35,
      z: sz,
      createdAtMs: this.simTimeMs,
      seq,
    });
  }

  private updateBalloon(balloon: Balloon, dtSec: number): void {
    const spec = BALLOON_SPECS[balloon.kind];
    const targetY = balloon.active
      ? Math.min(WORLD_HEIGHT - 1.5, balloon.anchorY + spec.maxHeightOffset)
      : balloon.anchorY + 1.2;

    if (balloon.y < targetY) {
      balloon.y = Math.min(targetY, balloon.y + spec.ascentSpeed * dtSec);
    } else if (balloon.y > targetY) {
      balloon.y = Math.max(targetY, balloon.y - spec.descentSpeed * dtSec);
    }
  }

  getSnapshot(includeChunks: boolean, events: SimEvent[] = []): WorldSnapshot {
    return {
      tick: this.tickCount,
      seed: this.seed,
      chunkSize: CHUNK_SIZE,
      worldChunksX: WORLD_CHUNKS_X,
      worldChunksZ: WORLD_CHUNKS_Z,
      worldHeight: WORLD_HEIGHT,
      palette: [...BLOCK_PALETTE],
      chunks: includeChunks ? serializeChunks(this.chunks) : undefined,
      players: Array.from(this.players.values()).map((p) => ({
        ...p,
        look: { ...p.look },
        inventory: { ...p.inventory },
        moveTarget: p.moveTarget ? { ...p.moveTarget } : null,
      })),
      personalSpiders: Array.from(this.personalSpiders.values()).map((s) => ({ ...s })),
      worldSpiders: Array.from(this.worldSpiders.values()).map((s) => ({ ...s })),
      silkBalls: Array.from(this.silkBalls.values()).map((b) => ({ ...b })),
      balloons: Array.from(this.balloons.values()).map((b) => ({ ...b })),
      events,
    };
  }

  exportSave(): SpinnenlandSaveFile {
    return serializeSave({
      seed: this.seed,
      chunks: this.chunks,
      players: Array.from(this.players.values()),
      personalSpiders: Array.from(this.personalSpiders.values()),
      worldSpiders: Array.from(this.worldSpiders.values()),
      silkBalls: Array.from(this.silkBalls.values()),
      balloons: Array.from(this.balloons.values()),
    });
  }

  loadSave(saveData: string | SpinnenlandSaveFile): void {
    const loaded = deserializeSave(saveData);
    this.seed = loaded.seed;
    this.chunks = loaded.chunks;
    this.players.clear();
    for (const p of loaded.players) this.players.set(p.id, p);
    this.personalSpiders.clear();
    for (const s of loaded.personalSpiders) this.personalSpiders.set(s.id, s);
    this.worldSpiders.clear();
    for (const s of loaded.worldSpiders) this.worldSpiders.set(s.id, s);
    this.silkBalls.clear();
    for (const b of loaded.silkBalls) {
      this.silkBalls.set(b.id, b);
      if (b.seq >= this.nextEntitySeq) this.nextEntitySeq = b.seq + 1;
    }
    this.balloons.clear();
    for (const b of loaded.balloons) this.balloons.set(b.id, b);
    this.commandQueue = [];
    this.pendingEvents = [];
    this.pendingChunkUpdates = [];
    for (const key of this.chunks.keys()) {
      this.dirtyChunks.add(key);
    }
  }
}
