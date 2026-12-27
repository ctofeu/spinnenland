import {
  CHUNK_SIZE,
  CRAFTING_RECIPES,
  MINE_RADIUS,
  PLACE_RADIUS,
  SPIDER_COLOR_FLOWER,
  WORLD_HEIGHT,
  isFlowerBlock,
  isSolidBlock,
  isWaterBlock,
} from '@shared/constants';
import type {
  BlockType,
  ClientCommand,
  IntVec3,
  ItemType,
  PlayerState,
  RecipeId,
  SpiderColor,
  WorldSnapshot,
} from '@shared/types';
import type { DemoIdeaKind } from './thoughtBubbles';

export interface DemoControllerDeps {
  sendCommand(cmd: ClientCommand): void;
  getBlock(x: number, y: number, z: number): BlockType;
  getSnapshot(): WorldSnapshot | null;
  getPlayerId(): string;
  setPlayerIdea(playerId: string, idea: DemoIdeaKind | null): void;
}

export interface DemoFrameResult {
  demoCameraActive: boolean;
  yawDelta: number;
  desiredPitch: number;
  desiredDist: number;
}

type StoryId =
  | 'friendship'
  | 'build_cabin'
  | 'fountain_stream'
  | 'trampoline_tricks'
  | 'balloon_clouds'
  | 'cozy_night'
  | 'cleanup';

const STORY_CYCLE: StoryId[] = [
  'friendship',
  'build_cabin',
  'fountain_stream',
  'trampoline_tricks',
  'balloon_clouds',
];

function findSurfaceY(
  getBlock: (x: number, y: number, z: number) => BlockType,
  ix: number,
  iz: number
): number {
  for (let y = WORLD_HEIGHT - 2; y >= 1; y--) {
    const b = getBlock(ix, y, iz);
    if (b === 'grass' || b === 'dirt' || b === 'sand' || b === 'stone') {
      return y + 1;
    }
  }
  return 6;
}

export class DemoController {
  private deps: DemoControllerDeps;
  private active = false;
  private story: StoryId = 'friendship';
  private phase = 'idle';
  private phaseTime = 0;
  private storyIndex = 0;
  private buildStoriesCompleted = 0;
  private lastNightStoryDone = false;

  // Sub-step state
  private currentIdea: DemoIdeaKind | null = null;
  private walkTarget: { x: number; y: number; z: number } | null = null;
  private walkStuckSec = 0;
  private walkLastX = 0;
  private walkLastZ = 0;
  private lookDir = 1;
  private pendingWaypoints: { x: number; y: number; z: number }[] = [];
  private targetSpiderId: string | null = null;
  private targetFlower: ItemType | null = null;
  private targetVoxel: IntVec3 | null = null;
  private vaseVoxel: IntVec3 | null = null;
  private subCounter = 0;
  private subCooldown = 0;
  private pendingBuilds: { x: number; y: number; z: number; item: ItemType }[] = [];
  private pendingMined: IntVec3[] = [];
  private activeBalloonId: string | null = null;

  // Tracked world artifacts created during the demo (for cooperative cleanup!)
  private builtVoxels: IntVec3[] = [];
  private choppedSpots: IntVec3[] = [];

  constructor(deps: DemoControllerDeps) {
    this.deps = deps;
  }

  isActive(): boolean {
    return this.active;
  }

  start(): void {
    this.active = true;
    this.storyIndex = 0;
    this.buildStoriesCompleted = 0;
    this.lastNightStoryDone = false;
    this.beginNextStory();
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.setIdea(null);
    this.deps.sendCommand({ type: 'stopMove' });
    this.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0 });
    this.deps.sendCommand({ type: 'move3d', dx: 0, dy: 0, dz: 0 });
    this.walkTarget = null;
    this.pendingWaypoints = [];
    this.pendingBuilds = [];
    this.pendingMined = [];
  }

  private setIdea(idea: DemoIdeaKind | null): void {
    if (this.currentIdea === idea) return;
    this.currentIdea = idea;
    this.deps.setPlayerIdea(this.deps.getPlayerId(), idea);
  }

  private getMe(): PlayerState | null {
    const snap = this.deps.getSnapshot();
    if (!snap) return null;
    return snap.players.find((p) => p.id === this.deps.getPlayerId()) ?? null;
  }

  private getDims(): { widthX: number; widthZ: number } {
    const snap = this.deps.getSnapshot();
    return {
      widthX: (snap?.worldChunksX ?? 7) * CHUNK_SIZE,
      widthZ: (snap?.worldChunksZ ?? 7) * CHUNK_SIZE,
    };
  }

  private recordBuilt(x: number, y: number, z: number): void {
    if (!this.builtVoxels.some((v) => v.x === x && v.y === y && v.z === z)) {
      this.builtVoxels.push({ x, y, z });
    }
  }

  private pickNextStory(): StoryId {
    const snap = this.deps.getSnapshot();
    const isNight =
      Boolean(snap?.nightMode) &&
      ((snap?.dayTime ?? 0.15) >= 0.625 || (snap?.dayTime ?? 0.15) < 0.03);
    if (isNight && !this.lastNightStoryDone) {
      this.lastNightStoryDone = true;
      return 'cozy_night';
    }
    if (!isNight) {
      this.lastNightStoryDone = false;
    }
    if (this.builtVoxels.length >= 6 && this.buildStoriesCompleted >= 2) {
      return 'cleanup';
    }
    const next = STORY_CYCLE[this.storyIndex % STORY_CYCLE.length];
    this.storyIndex++;
    return next;
  }

  private beginNextStory(): void {
    this.story = this.pickNextStory();
    this.phase = 'ponder';
    this.phaseTime = 0;
    this.walkTarget = null;
    this.walkStuckSec = 0;
    this.pendingWaypoints = [];
    this.pendingBuilds = [];
    this.pendingMined = [];
    this.targetVoxel = null;
    this.subCounter = 0;
    this.subCooldown = 0;
    this.lookDir = Math.random() < 0.5 ? 1 : -1;
    this.setIdea('thinking');
    this.deps.sendCommand({ type: 'stopMove' });
  }

  private storyIdea(story: StoryId): DemoIdeaKind {
    switch (story) {
      case 'friendship':
        return 'spider';
      case 'build_cabin':
        return 'wood';
      case 'fountain_stream':
        return 'fountain';
      case 'trampoline_tricks':
        return 'trampoline';
      case 'balloon_clouds':
        return 'balloon';
      case 'cozy_night':
        return 'night';
      case 'cleanup':
        return 'cleanup';
    }
  }

  private startWalk(tx: number, ty: number, tz: number): void {
    const me = this.getMe();
    this.walkTarget = { x: tx, y: ty, z: tz };
    this.walkStuckSec = 0;
    this.walkLastX = me?.x ?? tx;
    this.walkLastZ = me?.z ?? tz;
    this.deps.sendCommand({ type: 'moveTo', x: tx, y: ty, z: tz });
  }

  /** Returns 'arrived' | 'walking' | 'stuck'. */
  private tickWalk(dtSec: number, arriveDist = 1.4): 'arrived' | 'walking' | 'stuck' {
    const me = this.getMe();
    if (!me || !this.walkTarget) return 'arrived';
    const d = Math.hypot(this.walkTarget.x - me.x, this.walkTarget.z - me.z);
    if (d <= arriveDist) {
      this.walkTarget = null;
      return 'arrived';
    }
    const moved = Math.hypot(me.x - this.walkLastX, me.z - this.walkLastZ);
    if (moved > 0.25) {
      this.walkLastX = me.x;
      this.walkLastZ = me.z;
      this.walkStuckSec = 0;
    } else {
      this.walkStuckSec += dtSec;
      if (this.walkStuckSec > 4.5) {
        this.walkTarget = null;
        return 'stuck';
      }
    }
    return 'walking';
  }

  private findNearestBlock(
    px: number,
    pz: number,
    predicate: (b: BlockType, x: number, y: number, z: number) => boolean,
    maxRadius = 22
  ): IntVec3 | null {
    const { widthX, widthZ } = this.getDims();
    const cx = Math.floor(px);
    const cz = Math.floor(pz);
    let best: IntVec3 | null = null;
    let bestD = Infinity;
    for (let dx = -maxRadius; dx <= maxRadius; dx++) {
      for (let dz = -maxRadius; dz <= maxRadius; dz++) {
        const x = cx + dx;
        const z = cz + dz;
        if (x < 2 || x >= widthX - 2 || z < 2 || z >= widthZ - 2) continue;
        const dist = dx * dx + dz * dz;
        if (dist >= bestD) continue;
        for (let y = 1; y < WORLD_HEIGHT - 2; y++) {
          const b = this.deps.getBlock(x, y, z);
          if (predicate(b, x, y, z)) {
            bestD = dist;
            best = { x, y, z };
            break;
          }
        }
      }
    }
    return best;
  }

  private findFlatMeadow(px: number, pz: number, radius = 2, startDist = 5): IntVec3 | null {
    const { widthX, widthZ } = this.getDims();
    const base = Math.atan2(pz - widthZ / 2, px - widthX / 2) + Math.PI;
    for (let r = startDist; r <= 18; r += 3) {
      for (let i = 0; i < 8; i++) {
        const a = base + (i / 8) * Math.PI * 2;
        const cx = Math.floor(px + Math.cos(a) * r);
        const cz = Math.floor(pz + Math.sin(a) * r);
        if (cx < radius + 3 || cx >= widthX - radius - 3 || cz < radius + 3 || cz >= widthZ - radius - 3) {
          continue;
        }
        const sy = findSurfaceY(this.deps.getBlock, cx, cz);
        let flat = true;
        for (let dx = -radius; dx <= radius && flat; dx++) {
          for (let dz = -radius; dz <= radius; dz++) {
            const ground = this.deps.getBlock(cx + dx, sy - 1, cz + dz);
            const above = this.deps.getBlock(cx + dx, sy, cz + dz);
            const above2 = this.deps.getBlock(cx + dx, sy + 1, cz + dz);
            if (
              (ground !== 'grass' && ground !== 'dirt') ||
              (above !== 'air' && !isFlowerBlock(above)) ||
              above2 !== 'air'
            ) {
              flat = false;
              break;
            }
          }
        }
        if (flat) return { x: cx, y: sy, z: cz };
      }
    }
    return null;
  }

  private findScenicGrassWaypoint(px: number, pz: number, angle: number, dist: number): { x: number; y: number; z: number } {
    const { widthX, widthZ } = this.getDims();
    const tx = Math.max(4, Math.min(widthX - 4, px + Math.cos(angle) * dist));
    const tz = Math.max(4, Math.min(widthZ - 4, pz + Math.sin(angle) * dist));
    const ix = Math.floor(tx);
    const iz = Math.floor(tz);
    const sy = findSurfaceY(this.deps.getBlock, ix, iz);
    if (isWaterBlock(this.deps.getBlock(ix, sy - 1, iz)) || isSolidBlock(this.deps.getBlock(ix, sy, iz))) {
      return { x: px + Math.cos(angle + 1.2) * 5, y: findSurfaceY(this.deps.getBlock, Math.floor(px), Math.floor(pz)), z: pz + Math.sin(angle + 1.2) * 5 };
    }
    return { x: ix + 0.5, y: sy, z: iz + 0.5 };
  }

  private tryCraft(recipeId: RecipeId, me: PlayerState): boolean {
    const def = CRAFTING_RECIPES[recipeId];
    const ok = Object.entries(def.inputs).every(([k, n]) => (me.inventory[k as ItemType] ?? 0) >= (n ?? 0));
    if (ok) {
      this.deps.sendCommand({ type: 'craft', recipeId });
      return true;
    }
    return false;
  }

  private pickWildSpiderFor(
    snap: WorldSnapshot,
    me: PlayerState,
    role?: string
  ): { id: string; x: number; y: number; z: number; spiderColor: SpiderColor } | null {
    let best: { id: string; x: number; y: number; z: number; spiderColor: SpiderColor } | null = null;
    let bestD = Infinity;
    for (const ws of snap.worldSpiders) {
      if (ws.nocturnal) continue;
      if ((ws.grumpyUntilDay ?? 0) > (snap.dayCount ?? 1)) continue;
      if (role && ws.role !== role) continue;
      const d = Math.hypot(ws.x - me.x, ws.z - me.z);
      if (d < bestD) {
        bestD = d;
        best = {
          id: ws.id,
          x: ws.x,
          y: ws.y,
          z: ws.z,
          spiderColor: ws.spiderColor ?? 'purple',
        };
      }
    }
    return best;
  }

  update(dtSec: number, timeSec: number): DemoFrameResult {
    const baseCam: DemoFrameResult = {
      demoCameraActive: true,
      yawDelta: dtSec * 0.14,
      desiredPitch: 0.3,
      desiredDist: 12.2,
    };
    if (!this.active) {
      return { ...baseCam, demoCameraActive: false, yawDelta: 0 };
    }
    const snap = this.deps.getSnapshot();
    const me = this.getMe();
    if (!snap || !me) return baseCam;

    this.phaseTime += dtSec;
    if (this.subCooldown > 0) this.subCooldown = Math.max(0, this.subCooldown - dtSec);

    // 1. Universal calm pondering phase: look slowly left/right with '•••' bubble
    if (this.phase === 'ponder') {
      this.setIdea('thinking');
      if (this.phaseTime < 1.3) {
        this.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: this.lookDir * 0.55 });
      } else if (this.phaseTime < 2.6) {
        this.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: -this.lookDir * 0.55 });
      } else {
        this.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0 });
        this.phase = 'inspire';
        this.phaseTime = 0;
        this.setIdea(this.storyIdea(this.story));
      }
      return baseCam;
    }

    // 2. Pop up the chosen story's icon thought-bubble briefly before acting
    if (this.phase === 'inspire') {
      if (this.phaseTime >= 2.0) {
        this.phase = 'start';
        this.phaseTime = 0;
        this.setIdea(null);
      }
      return baseCam;
    }

    switch (this.story) {
      case 'friendship':
        this.stepFriendship(snap, me, dtSec, timeSec);
        break;
      case 'build_cabin':
        this.stepBuildCabin(me, dtSec);
        break;
      case 'fountain_stream':
        this.stepFountain(snap, me, dtSec);
        break;
      case 'trampoline_tricks':
        return this.stepTrampoline(snap, me, dtSec, baseCam);
      case 'balloon_clouds':
        return this.stepBalloon(snap, me, dtSec, baseCam);
      case 'cozy_night':
        this.stepNight(snap, me, dtSec);
        break;
      case 'cleanup':
        this.stepCleanup(me, dtSec);
        break;
    }
    return baseCam;
  }

  private stepFriendship(snap: WorldSnapshot, me: PlayerState, dtSec: number, timeSec: number): void {
    const myPet = me.personalSpiderId
      ? snap.personalSpiders.find((s) => s.id === me.personalSpiderId) ?? null
      : null;

    if (this.phase === 'start') {
      if (myPet) {
        this.phase = 'stroll_setup';
        this.phaseTime = 0;
        return;
      }
      const wild =
        this.pickWildSpiderFor(snap, me, 'trampoline') ??
        this.pickWildSpiderFor(snap, me, 'fountain') ??
        this.pickWildSpiderFor(snap, me, 'balloon') ??
        this.pickWildSpiderFor(snap, me);
      if (!wild) {
        this.beginNextStory();
        return;
      }
      this.targetSpiderId = wild.id;
      const needed = SPIDER_COLOR_FLOWER[wild.spiderColor];
      this.targetFlower = needed;
      if ((me.inventory[needed] ?? 0) >= 1) {
        this.phase = 'walk_to_spider';
        this.setIdea('spider');
        this.startWalk(wild.x, wild.y, wild.z);
        return;
      }
      const flPos = this.findNearestBlock(me.x, me.z, (b) => b === needed, 28);
      if (!flPos) {
        // Fallback: skip straight to next story cleanly
        this.beginNextStory();
        return;
      }
      this.targetVoxel = flPos;
      this.setIdea('flower');
      this.phase = 'walk_to_flower';
      this.startWalk(flPos.x + 0.5, flPos.y, flPos.z + 0.5);
      return;
    }

    if (this.phase === 'walk_to_flower') {
      const st = this.tickWalk(dtSec, 2.2);
      if (st === 'arrived' && this.targetVoxel) {
        this.deps.sendCommand({
          type: 'mineBlock',
          x: this.targetVoxel.x,
          y: this.targetVoxel.y,
          z: this.targetVoxel.z,
        });
        this.phase = 'walk_to_spider';
        this.phaseTime = 0;
        this.setIdea('spider');
      } else if (st === 'stuck') {
        this.beginNextStory();
      }
      return;
    }

    if (this.phase === 'walk_to_spider') {
      const ws = snap.worldSpiders.find((s) => s.id === this.targetSpiderId);
      if (!ws) {
        this.phase = 'stroll_setup';
        return;
      }
      if (!this.walkTarget && this.phaseTime < 0.2) {
        this.startWalk(ws.x, ws.y, ws.z);
      }
      const d = Math.hypot(ws.x - me.x, ws.z - me.z);
      if (d <= 2.6 && this.targetFlower && (me.inventory[this.targetFlower] ?? 0) >= 1) {
        this.deps.sendCommand({ type: 'stopMove' });
        this.deps.sendCommand({ type: 'feedSpider', spiderId: ws.id, flower: this.targetFlower });
        this.phase = 'watch_lure';
        this.phaseTime = 0;
        this.setIdea(null);
      } else if (this.tickWalk(dtSec, 2.4) === 'stuck' || this.phaseTime > 12) {
        this.beginNextStory();
      }
      return;
    }

    if (this.phase === 'watch_lure') {
      if (myPet || this.phaseTime > 3.6) {
        this.phase = myPet ? 'stroll_setup' : 'done';
        this.phaseTime = 0;
      }
      return;
    }

    if (this.phase === 'stroll_setup') {
      const baseAngle = timeSec * 0.37;
      this.pendingWaypoints = [
        this.findScenicGrassWaypoint(me.x, me.z, baseAngle, 9),
        this.findScenicGrassWaypoint(me.x, me.z, baseAngle + 0.9, 12),
        this.findScenicGrassWaypoint(me.x, me.z, baseAngle + 1.8, 9),
      ];
      this.deps.sendCommand({ type: 'setSpiderMode', mode: 'follow' });
      const first = this.pendingWaypoints.shift()!;
      this.startWalk(first.x, first.y, first.z);
      this.phase = 'stroll';
      this.phaseTime = 0;
      return;
    }

    if (this.phase === 'stroll') {
      const st = this.tickWalk(dtSec, 1.8);
      if (st === 'arrived' || st === 'stuck' || this.phaseTime > 8.5) {
        if (this.pendingWaypoints.length > 0) {
          const next = this.pendingWaypoints.shift()!;
          this.startWalk(next.x, next.y, next.z);
          this.phaseTime = 0;
        } else {
          // Wait & Call mini-scene!
          this.deps.sendCommand({ type: 'setSpiderMode', mode: 'stay' });
          const away = this.findScenicGrassWaypoint(me.x, me.z, timeSec + 2.4, 8.5);
          this.startWalk(away.x, away.y, away.z);
          this.phase = 'walk_away';
          this.phaseTime = 0;
        }
      }
      return;
    }

    if (this.phase === 'walk_away') {
      const st = this.tickWalk(dtSec, 1.8);
      if (st === 'arrived' || st === 'stuck' || this.phaseTime > 6.5) {
        this.deps.sendCommand({ type: 'stopMove' });
        this.phase = 'call_spider';
        this.phaseTime = 0;
        this.setIdea('spider');
      }
      return;
    }

    if (this.phase === 'call_spider') {
      if (this.phaseTime >= 1.2 && this.subCounter === 0) {
        this.subCounter = 1;
        this.deps.sendCommand({ type: 'callSpider' });
        this.deps.sendCommand({ type: 'setSpiderMode', mode: 'follow' });
      }
      if (myPet && Math.hypot(myPet.x - me.x, myPet.z - me.z) <= 2.3 && this.phaseTime > 2.2) {
        this.phase = 'pet_spider';
        this.phaseTime = 0;
        this.subCounter = 0;
        this.subCooldown = 0.2;
        this.setIdea('pet');
      } else if (this.phaseTime > 7.5) {
        this.phase = 'pet_spider';
        this.phaseTime = 0;
        this.subCounter = 0;
        this.subCooldown = 0.2;
        this.setIdea('pet');
      }
      return;
    }

    if (this.phase === 'pet_spider') {
      if (this.subCounter < 3 && this.subCooldown <= 0) {
        this.deps.sendCommand({ type: 'petSpider' });
        this.subCounter++;
        this.subCooldown = 1.25;
      }
      if (this.subCounter >= 3 && this.phaseTime > 4.2) {
        this.setIdea('bouquet');
        this.phase = 'wait_bouquet';
        this.phaseTime = 0;
      }
      return;
    }

    if (this.phase === 'wait_bouquet') {
      if ((me.inventory.flower_vase ?? 0) >= 1) {
        const spot = this.findFlatMeadow(me.x, me.z, 1, 2) ?? {
          x: Math.floor(me.x) + 1,
          y: Math.floor(me.y),
          z: Math.floor(me.z),
        };
        this.vaseVoxel = spot;
        this.startWalk(spot.x + 2.0, spot.y, spot.z + 0.5);
        this.phase = 'place_bouquet';
        this.phaseTime = 0;
      } else if (this.phaseTime > 26) {
        // Move on gently if bouquet gathering took longer than expected
        this.beginNextStory();
      }
      return;
    }

    if (this.phase === 'place_bouquet') {
      if (this.vaseVoxel) {
        const d = Math.hypot(this.vaseVoxel.x + 0.5 - me.x, this.vaseVoxel.z + 0.5 - me.z);
        if (d <= PLACE_RADIUS - 0.6) {
          this.deps.sendCommand({
            type: 'placeBlock',
            x: this.vaseVoxel.x,
            y: this.vaseVoxel.y,
            z: this.vaseVoxel.z,
            item: 'flower_vase',
          });
          this.deps.sendCommand({
            type: 'moveDir',
            dx: 0,
            dz: 0,
            forward: 0,
            turn: 0,
          });
          this.phase = 'admire_bouquet';
          this.phaseTime = 0;
          this.setIdea('bouquet');
          return;
        }
      }
      if (this.tickWalk(dtSec, 2.2) === 'stuck' || this.phaseTime > 6) {
        this.beginNextStory();
      }
      return;
    }

    if (this.phase === 'admire_bouquet') {
      if (this.subCounter === 0 && myPet && Math.hypot(myPet.x - me.x, myPet.z - me.z) > 3.0) {
        this.subCounter = 1;
        this.deps.sendCommand({ type: 'callSpider' });
        this.deps.sendCommand({ type: 'setSpiderMode', mode: 'follow' });
      }
      if (this.phaseTime > 6.0) {
        this.beginNextStory();
      }
      return;
    }

    this.beginNextStory();
  }

  private stepBuildCabin(me: PlayerState, dtSec: number): void {
    if (this.phase === 'start') {
      this.pendingMined = [];
      const trunk = this.findNearestBlock(me.x, me.z, (b) => b === 'tree_trunk', 24);
      if (!trunk && (me.inventory.wood ?? 0) < 4) {
        this.beginNextStory();
        return;
      }
      if ((me.inventory.wood ?? 0) >= 6 || !trunk) {
        this.phase = 'craft_parts';
        this.phaseTime = 0;
        return;
      }
      // Collect up to 4 stacked trunk blocks
      for (let dy = 0; dy < 4; dy++) {
        if (this.deps.getBlock(trunk.x, trunk.y + dy, trunk.z) === 'tree_trunk') {
          this.pendingMined.push({ x: trunk.x, y: trunk.y + dy, z: trunk.z });
        }
      }
      this.choppedSpots.push({ x: trunk.x, y: trunk.y, z: trunk.z });
      this.startWalk(trunk.x + 1.8, trunk.y, trunk.z + 0.5);
      this.phase = 'chop_tree';
      this.phaseTime = 0;
      return;
    }

    if (this.phase === 'chop_tree') {
      if (this.pendingMined.length === 0) {
        this.phase = 'craft_parts';
        this.phaseTime = 0;
        return;
      }
      const next = this.pendingMined[0];
      const d = Math.hypot(next.x + 0.5 - me.x, next.z + 0.5 - me.z);
      if (d <= MINE_RADIUS - 0.3 && this.subCooldown <= 0) {
        this.deps.sendCommand({ type: 'mineBlock', x: next.x, y: next.y, z: next.z });
        this.pendingMined.shift();
        this.subCooldown = 0.7;
      } else if (this.tickWalk(dtSec, 2.2) === 'stuck' || this.phaseTime > 9) {
        this.phase = 'craft_parts';
        this.phaseTime = 0;
      }
      return;
    }

    if (this.phase === 'craft_parts') {
      if (this.subCooldown <= 0) {
        this.subCooldown = 0.4;
        if ((me.inventory.wood_wall ?? 0) < 6 && this.tryCraft('wood_wall', me)) return;
        if ((me.inventory.wood_window ?? 0) < 2 && this.tryCraft('wood_window', me)) return;
        if ((me.inventory.wood_door ?? 0) < 1 && this.tryCraft('wood_door', me)) return;

        // Replant sapling if carrying one and a tree was chopped
        if ((me.inventory.sapling ?? 0) >= 1 && this.choppedSpots.length > 0) {
          const sp = this.choppedSpots.shift()!;
          if (Math.hypot(sp.x + 0.5 - me.x, sp.z + 0.5 - me.z) <= PLACE_RADIUS) {
            this.deps.sendCommand({ type: 'placeBlock', x: sp.x, y: sp.y, z: sp.z, item: 'sapling' });
          }
        }

        const site = this.findFlatMeadow(me.x, me.z, 2, 5);
        if (!site || ((me.inventory.wood_wall ?? 0) < 3 && (me.inventory.wood ?? 0) < 2)) {
          this.beginNextStory();
          return;
        }
        this.setIdea('house');
        this.pendingBuilds = [
          { x: site.x - 1, y: site.y, z: site.z - 1, item: 'wood_wall' },
          { x: site.x, y: site.y, z: site.z - 1, item: 'wood_window' },
          { x: site.x + 1, y: site.y, z: site.z - 1, item: 'wood_wall' },
          { x: site.x - 1, y: site.y, z: site.z, item: 'wood_wall' },
          { x: site.x + 1, y: site.y, z: site.z, item: 'wood_window' },
          { x: site.x - 1, y: site.y, z: site.z + 1, item: 'wood_wall' },
          { x: site.x + 1, y: site.y, z: site.z + 1, item: 'wood_wall' },
          { x: site.x, y: site.y, z: site.z + 1, item: 'wood_door' },
        ];
        this.startWalk(site.x, site.y, site.z + 3.2);
        this.phase = 'build_walls';
        this.phaseTime = 0;
      }
      return;
    }

    if (this.phase === 'build_walls') {
      if (this.pendingBuilds.length === 0) {
        this.buildStoriesCompleted++;
        this.phase = 'paint_check';
        this.phaseTime = 0;
        return;
      }
      const next = this.pendingBuilds[0];
      const d = Math.hypot(next.x + 0.5 - me.x, next.z + 0.5 - me.z);
      if (d <= PLACE_RADIUS - 0.5 && this.subCooldown <= 0) {
        this.pendingBuilds.shift();
        const item = (me.inventory[next.item] ?? 0) >= 1 ? next.item : 'wood_wall';
        if ((me.inventory[item] ?? 0) >= 1) {
          this.deps.sendCommand({
            type: 'placeBlock',
            x: next.x,
            y: next.y,
            z: next.z,
            item,
          });
          this.recordBuilt(next.x, next.y, next.z);
          if (item === 'wood_door') this.recordBuilt(next.x, next.y + 1, next.z);
          this.subCooldown = 0.65;
        }
      } else if (!this.walkTarget) {
        this.startWalk(next.x + 0.5, next.y, next.z + 2.5);
      } else if (this.tickWalk(dtSec, 2.5) === 'stuck' || this.phaseTime > 18) {
        this.buildStoriesCompleted++;
        this.phase = 'paint_check';
        this.phaseTime = 0;
      }
      return;
    }

    if (this.phase === 'paint_check') {
      const paintColors: SpiderColor[] = ['red', 'yellow', 'blue', 'purple'];
      const avail = paintColors.find((c) => (me.inventory[`paint_${c}` as ItemType] ?? 0) >= 1);
      if (avail && this.builtVoxels.length > 0 && this.subCounter < 2 && this.subCooldown <= 0) {
        this.setIdea('paint');
        const tgt = this.builtVoxels[this.builtVoxels.length - 1 - this.subCounter];
        if (tgt && Math.hypot(tgt.x + 0.5 - me.x, tgt.z + 0.5 - me.z) <= PLACE_RADIUS) {
          this.deps.sendCommand({
            type: 'paint',
            targetType: 'block',
            x: tgt.x,
            y: tgt.y,
            z: tgt.z,
            color: avail,
          });
          this.subCounter++;
          this.subCooldown = 0.9;
          return;
        }
      }
      if (this.phaseTime > 3.2) {
        this.beginNextStory();
      }
    }
  }

  private stepFountain(snap: WorldSnapshot, me: PlayerState, dtSec: number): void {
    const myPet = me.personalSpiderId
      ? snap.personalSpiders.find((s) => s.id === me.personalSpiderId) ?? null
      : null;

    if (this.phase === 'start') {
      if ((me.inventory.water ?? 0) < 1) {
        if (myPet?.role === 'fountain' && myPet.workState === 'idle') {
          this.deps.sendCommand({ type: 'commandSpiderWork' });
          this.phase = 'wait_order';
          this.phaseTime = 0;
          return;
        }
        this.beginNextStory();
        return;
      }
      const spot = this.findFlatMeadow(me.x, me.z, 2, 4);
      if (!spot) {
        this.beginNextStory();
        return;
      }
      this.targetVoxel = spot;
      this.startWalk(spot.x + 2.2, spot.y, spot.z + 0.5);
      this.phase = 'place_fountain';
      this.phaseTime = 0;
      return;
    }

    if (this.phase === 'wait_order') {
      if ((me.inventory.water ?? 0) >= 1) {
        this.phase = 'start';
        this.phaseTime = 0;
      } else if (this.phaseTime > 20) {
        this.beginNextStory();
      }
      return;
    }

    if (this.phase === 'place_fountain' && this.targetVoxel) {
      const d = Math.hypot(this.targetVoxel.x + 0.5 - me.x, this.targetVoxel.z + 0.5 - me.z);
      if (d <= PLACE_RADIUS - 0.5) {
        this.deps.sendCommand({
          type: 'placeBlock',
          x: this.targetVoxel.x,
          y: this.targetVoxel.y,
          z: this.targetVoxel.z,
          item: 'water',
        });
        this.recordBuilt(this.targetVoxel.x, this.targetVoxel.y, this.targetVoxel.z);
        this.buildStoriesCompleted++;
        this.phase = 'play_fountain';
        this.phaseTime = 0;
        this.subCounter = 0;
        this.subCooldown = 1.0;
        return;
      }
      if (this.tickWalk(dtSec, 2.2) === 'stuck') this.beginNextStory();
      return;
    }

    if (this.phase === 'play_fountain' && this.targetVoxel) {
      if (this.subCounter === 0 && this.subCooldown <= 0) {
        this.deps.sendCommand({
          type: 'interact',
          x: this.targetVoxel.x + 0.5,
          y: this.targetVoxel.y,
          z: this.targetVoxel.z + 0.5,
          targetType: 'block',
        });
        this.subCounter = 1;
        this.subCooldown = 1.4;
      } else if (this.subCounter === 1 && this.subCooldown <= 0) {
        // Carve 2 adjacent shallow grass/dirt tiles so the fountain forms a little splashing stream
        const fx = this.targetVoxel.x + 1;
        const fy = this.targetVoxel.y - 1;
        const fz = this.targetVoxel.z;
        const b = this.deps.getBlock(fx, fy, fz);
        if (b === 'grass' || b === 'dirt') {
          this.deps.sendCommand({ type: 'mineBlock', x: fx, y: fy, z: fz });
        }
        this.subCounter = 2;
        this.subCooldown = 0.8;
      } else if (this.subCounter === 2 && this.subCooldown <= 0) {
        const fx = this.targetVoxel.x + 2;
        const fy = this.targetVoxel.y - 1;
        const fz = this.targetVoxel.z;
        const b = this.deps.getBlock(fx, fy, fz);
        if (b === 'grass' || b === 'dirt') {
          this.deps.sendCommand({ type: 'mineBlock', x: fx, y: fy, z: fz });
        }
        this.subCounter = 3;
        this.subCooldown = 1.4;
      } else if (this.subCounter === 3 && this.subCooldown <= 0) {
        this.startWalk(this.targetVoxel.x + 1.5, this.targetVoxel.y, this.targetVoxel.z + 0.5);
        this.subCounter = 4;
      } else if (this.phaseTime > 9.0) {
        this.beginNextStory();
      }
    }
  }

  private stepTrampoline(
    snap: WorldSnapshot,
    me: PlayerState,
    dtSec: number,
    baseCam: DemoFrameResult
  ): DemoFrameResult {
    const myPet = me.personalSpiderId
      ? snap.personalSpiders.find((s) => s.id === me.personalSpiderId) ?? null
      : null;

    if (this.phase === 'start') {
      const existing = this.findNearestBlock(me.x, me.z, (b) => b === 'web_trampoline', 18);
      if (existing) {
        this.targetVoxel = existing;
        this.startWalk(existing.x + 0.5, existing.y + 0.5, existing.z + 0.5);
        this.phase = 'walk_tramp';
        this.phaseTime = 0;
        return baseCam;
      }
      if ((me.inventory.web_trampoline ?? 0) >= 1) {
        const spot = this.findFlatMeadow(me.x, me.z, 2, 4);
        if (!spot) {
          this.beginNextStory();
          return baseCam;
        }
        this.targetVoxel = spot;
        this.startWalk(spot.x + 2.5, spot.y, spot.z + 0.5);
        this.phase = 'place_tramp';
        this.phaseTime = 0;
        return baseCam;
      }
      if (myPet?.role === 'trampoline' && myPet.workState === 'idle') {
        this.deps.sendCommand({ type: 'commandSpiderWork' });
        this.phase = 'wait_order';
        this.phaseTime = 0;
        return baseCam;
      }
      this.beginNextStory();
      return baseCam;
    }

    if (this.phase === 'wait_order') {
      if ((me.inventory.web_trampoline ?? 0) >= 1) {
        this.phase = 'start';
        this.phaseTime = 0;
      } else if (this.phaseTime > 20) {
        this.beginNextStory();
      }
      return baseCam;
    }

    if (this.phase === 'place_tramp' && this.targetVoxel) {
      const d = Math.hypot(this.targetVoxel.x + 0.5 - me.x, this.targetVoxel.z + 0.5 - me.z);
      if (d <= PLACE_RADIUS - 0.6) {
        this.deps.sendCommand({
          type: 'placeBlock',
          x: this.targetVoxel.x,
          y: this.targetVoxel.y,
          z: this.targetVoxel.z,
          item: 'web_trampoline',
        });
        this.recordBuilt(this.targetVoxel.x, this.targetVoxel.y, this.targetVoxel.z);
        this.buildStoriesCompleted++;
        this.startWalk(this.targetVoxel.x + 0.5, this.targetVoxel.y + 0.5, this.targetVoxel.z + 0.5);
        this.phase = 'walk_tramp';
        this.phaseTime = 0;
        return baseCam;
      }
      if (this.tickWalk(dtSec, 2.2) === 'stuck') this.beginNextStory();
      return baseCam;
    }

    if (this.phase === 'walk_tramp') {
      if (me.onTrampolineJump) {
        this.phase = 'bounce_tricks';
        this.phaseTime = 0;
        this.subCounter = 0;
        this.subCooldown = 0.6;
      } else if (this.tickWalk(dtSec, 0.9) === 'stuck' || this.phaseTime > 7) {
        this.beginNextStory();
      }
      return baseCam;
    }

    if (this.phase === 'bounce_tricks') {
      const tricks: ('frontflip' | 'star' | 'spin')[] = ['frontflip', 'star', 'spin'];
      if (this.subCounter < tricks.length && this.subCooldown <= 0) {
        this.deps.sendCommand({ type: 'performAirTrick', trick: tricks[this.subCounter] });
        this.subCounter++;
        this.subCooldown = 1.9;
      } else if (this.subCounter >= tricks.length && this.subCooldown <= 0) {
        this.deps.sendCommand({ type: 'performAirTrick', trick: 'exit', dirX: 1, dirZ: 0 });
        this.beginNextStory();
      }
      return { ...baseCam, desiredDist: 15.5, desiredPitch: 0.28, yawDelta: dtSec * 0.1 };
    }

    return baseCam;
  }

  private stepBalloon(snap: WorldSnapshot, me: PlayerState, dtSec: number, baseCam: DemoFrameResult): DemoFrameResult {
    const myPet = me.personalSpiderId
      ? snap.personalSpiders.find((s) => s.id === me.personalSpiderId) ?? null
      : null;

    if (this.phase === 'start') {
      const nearby = snap.balloons.find((b) => !b.riderId && Math.hypot(b.x - me.x, b.z - me.z) <= 18);
      if (nearby) {
        this.activeBalloonId = nearby.id;
        this.startWalk(nearby.x, nearby.anchorY, nearby.z);
        this.phase = 'walk_balloon';
        this.phaseTime = 0;
        return baseCam;
      }
      if ((me.inventory.silk_balloon ?? 0) >= 1) {
        const spot = this.findFlatMeadow(me.x, me.z, 1, 3);
        if (!spot) {
          this.beginNextStory();
          return baseCam;
        }
        this.targetVoxel = spot;
        this.startWalk(spot.x + 1.8, spot.y, spot.z + 0.5);
        this.phase = 'place_balloon';
        this.phaseTime = 0;
        return baseCam;
      }
      if (myPet?.role === 'balloon' && myPet.workState === 'idle') {
        this.deps.sendCommand({ type: 'commandSpiderWork' });
        this.phase = 'wait_order';
        this.phaseTime = 0;
        return baseCam;
      }
      this.beginNextStory();
      return baseCam;
    }

    if (this.phase === 'wait_order') {
      if ((me.inventory.silk_balloon ?? 0) >= 1) {
        this.phase = 'start';
        this.phaseTime = 0;
      } else if (this.phaseTime > 20) {
        this.beginNextStory();
      }
      return baseCam;
    }

    if (this.phase === 'place_balloon' && this.targetVoxel) {
      if (Math.hypot(this.targetVoxel.x + 0.5 - me.x, this.targetVoxel.z + 0.5 - me.z) <= PLACE_RADIUS - 0.5) {
        this.deps.sendCommand({
          type: 'placeBalloon',
          x: this.targetVoxel.x + 0.5,
          y: this.targetVoxel.y,
          z: this.targetVoxel.z + 0.5,
          kind: 'silk',
        });
        this.phase = 'wait_balloon';
        this.phaseTime = 0;
        return baseCam;
      }
      if (this.tickWalk(dtSec, 2.2) === 'stuck') this.beginNextStory();
      return baseCam;
    }

    if (this.phase === 'wait_balloon') {
      const b = snap.balloons.find((bl) => !bl.riderId && Math.hypot(bl.x - me.x, bl.z - me.z) <= 6);
      if (b) {
        this.activeBalloonId = b.id;
        this.phase = 'walk_balloon';
        this.phaseTime = 0;
      } else if (this.phaseTime > 3) {
        this.beginNextStory();
      }
      return baseCam;
    }

    if (this.phase === 'walk_balloon') {
      const b = snap.balloons.find((bl) => bl.id === this.activeBalloonId);
      if (!b) {
        this.beginNextStory();
        return baseCam;
      }
      if (Math.hypot(b.x - me.x, b.z - me.z) <= 3.0) {
        this.deps.sendCommand({
          type: 'interact',
          x: b.x,
          y: b.y,
          z: b.z,
          targetType: 'balloon',
          targetId: b.id,
        });
        this.phase = 'fly_up';
        this.phaseTime = 0;
        return baseCam;
      }
      if (this.tickWalk(dtSec, 2.2) === 'stuck') this.beginNextStory();
      return baseCam;
    }

    if (this.phase === 'fly_up') {
      this.deps.sendCommand({ type: 'move3d', dx: 0, dy: 1, dz: 0 });
      if (this.phaseTime > 3.8) {
        this.phase = 'fly_glide';
        this.phaseTime = 0;
      }
      return { ...baseCam, desiredPitch: 0.2, desiredDist: 14 };
    }

    if (this.phase === 'fly_glide') {
      this.deps.sendCommand({ type: 'move3d', dx: 0.6, dy: 0, dz: 0.4 });
      if (this.phaseTime > 3.8) {
        this.phase = 'fly_down';
        this.phaseTime = 0;
      }
      return { ...baseCam, desiredPitch: 0.18, desiredDist: 14.5 };
    }

    if (this.phase === 'fly_down') {
      this.deps.sendCommand({ type: 'move3d', dx: 0, dy: -1, dz: 0 });
      if (!me.ridingBalloonId || this.phaseTime > 4.5) {
        this.deps.sendCommand({ type: 'dismountBalloon' });
        this.deps.sendCommand({ type: 'move3d', dx: 0, dy: 0, dz: 0 });
        this.beginNextStory();
      }
      return baseCam;
    }

    return baseCam;
  }

  private stepNight(snap: WorldSnapshot, me: PlayerState, dtSec: number): void {
    if (this.phase === 'start') {
      if (snap.nightBalloon) {
        this.startWalk(snap.nightBalloon.x + 5.5, snap.nightBalloon.anchorY ?? me.y, snap.nightBalloon.z);
        this.phase = 'watch_night';
        this.phaseTime = 0;
        return;
      }
      const mush = this.findNearestBlock(me.x, me.z, (b) => b === 'glow_mushroom', 24);
      if (mush) {
        this.targetVoxel = mush;
        this.startWalk(mush.x + 0.5, mush.y, mush.z + 0.5);
        this.phase = 'pick_mush';
        this.phaseTime = 0;
        return;
      }
      this.beginNextStory();
      return;
    }

    if (this.phase === 'pick_mush' && this.targetVoxel) {
      if (Math.hypot(this.targetVoxel.x + 0.5 - me.x, this.targetVoxel.z + 0.5 - me.z) <= MINE_RADIUS - 0.3) {
        this.deps.sendCommand({
          type: 'mineBlock',
          x: this.targetVoxel.x,
          y: this.targetVoxel.y,
          z: this.targetVoxel.z,
        });
        this.phase = 'watch_night';
        this.phaseTime = 0;
      } else if (this.tickWalk(dtSec, 2.0) === 'stuck') {
        this.beginNextStory();
      }
      return;
    }

    if (this.phase === 'watch_night') {
      if (this.phaseTime > 8.5) {
        this.beginNextStory();
      }
    }
  }

  private stepCleanup(me: PlayerState, dtSec: number): void {
    if (this.phase === 'start') {
      // Find existing placed flower_vase or place one from inventory to summon all spiders!
      const placed = this.vaseVoxel ?? this.findNearestBlock(me.x, me.z, (b) => b === 'flower_vase', 26);
      if (placed && this.deps.getBlock(placed.x, placed.y, placed.z) === 'flower_vase') {
        this.vaseVoxel = placed;
        this.setIdea('bouquet');
        this.startWalk(placed.x + 1.8, placed.y, placed.z + 0.5);
        this.phase = 'summon_spiders';
        this.phaseTime = 0;
        return;
      }
      if ((me.inventory.flower_vase ?? 0) >= 1) {
        const spot = this.findFlatMeadow(me.x, me.z, 1, 2);
        if (spot) {
          this.vaseVoxel = spot;
          this.deps.sendCommand({ type: 'placeBlock', x: spot.x, y: spot.y, z: spot.z, item: 'flower_vase' });
          this.phase = 'summon_spiders';
          this.phaseTime = 0;
          return;
        }
      }
      // Dispatch cleanup right away if no vase exists
      this.deps.sendCommand({ type: 'spiderCleanup', targets: [...this.builtVoxels] });
      this.phase = 'watch_cleanup';
      this.phaseTime = 0;
      return;
    }

    if (this.phase === 'summon_spiders' && this.vaseVoxel) {
      const d = Math.hypot(this.vaseVoxel.x + 0.5 - me.x, this.vaseVoxel.z + 0.5 - me.z);
      if (d <= PLACE_RADIUS - 0.3 || this.tickWalk(dtSec, 2.2) === 'stuck' || this.phaseTime > 6) {
        this.deps.sendCommand({
          type: 'interact',
          x: this.vaseVoxel.x + 0.5,
          y: this.vaseVoxel.y,
          z: this.vaseVoxel.z + 0.5,
          targetType: 'block',
        });
        this.setIdea('cleanup');
        this.phase = 'gather_pause';
        this.phaseTime = 0;
      }
      return;
    }

    if (this.phase === 'gather_pause') {
      if (this.phaseTime >= 4.2) {
        this.deps.sendCommand({ type: 'spiderCleanup', targets: [...this.builtVoxels] });
        this.phase = 'watch_cleanup';
        this.phaseTime = 0;
        this.subCooldown = 1.0;
      }
      return;
    }

    if (this.phase === 'watch_cleanup') {
      // Help mine any remaining demo-built blocks alongside the spider helpers
      this.builtVoxels = this.builtVoxels.filter((v) => this.deps.getBlock(v.x, v.y, v.z) !== 'air');
      if (this.builtVoxels.length > 0 && this.subCooldown <= 0) {
        const tgt = this.builtVoxels[0];
        if (Math.hypot(tgt.x + 0.5 - me.x, tgt.z + 0.5 - me.z) <= MINE_RADIUS - 0.2) {
          this.deps.sendCommand({ type: 'mineBlock', x: tgt.x, y: tgt.y, z: tgt.z });
          this.subCooldown = 1.4;
        } else if (!this.walkTarget) {
          this.startWalk(tgt.x + 1.8, tgt.y, tgt.z + 0.5);
        }
        this.tickWalk(dtSec, 2.2);
      }
      if (this.builtVoxels.length === 0 || this.phaseTime > 22) {
        // Replant any saplings we carry so the meadow grows lush again
        if ((me.inventory.sapling ?? 0) >= 1 && this.choppedSpots.length > 0) {
          const sp = this.choppedSpots.shift()!;
          this.deps.sendCommand({ type: 'placeBlock', x: sp.x, y: sp.y, z: sp.z, item: 'sapling' });
        }
        this.builtVoxels = [];
        this.buildStoriesCompleted = 0;
        this.beginNextStory();
      }
    }
  }
}
