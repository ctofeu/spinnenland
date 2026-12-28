import {
  CHUNK_SIZE,
  DAY_PHASE_DAWN_START,
  DAY_PHASE_DUSK_START,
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
  SpiderRole,
  WorldSnapshot,
} from '@shared/types';
import {
  HOUSE_CATALOG,
  computeBlueprintWoodNeed,
  hasAllBlueprintMaterials,
  orderBlueprintBottomUp,
  type HouseBlockSpec,
  type HouseBlueprint,
} from './demoHouseCatalog';
import type { DemoIdeaKind } from './thoughtBubbles';

export interface DemoControllerDeps {
  sendCommand(cmd: ClientCommand): void;
  getBlock(x: number, y: number, z: number): BlockType;
  getSnapshot(): WorldSnapshot | null;
  getPlayerId(): string;
  setPlayerIdea(playerId: string, idea: DemoIdeaKind | null): void;
  getSunDirection(): { x: number; y: number; z: number };
  getMoonDirection(): { x: number; y: number; z: number };
}

export interface DemoFrameResult {
  demoCameraActive: boolean;
  yawDelta?: number;
  targetYaw?: number;
  desiredPitch: number;
  desiredDist: number;
}

type StoryId =
  | 'explore_walk'
  | 'friendship'
  | 'build_cabin'
  | 'dig_tunnel'
  | 'get_lamp'
  | 'fountain_stream'
  | 'trampoline_tricks'
  | 'balloon_clouds'
  | 'gaze_sky'
  | 'cleanup';

interface SavedDemoActivity {
  story: StoryId;
  phase: string;
  phaseTime: number;
  pendingWaypoints: { x: number; y: number; z: number }[];
  targetVoxel: IntVec3 | null;
  subCounter: number;
  activeBlueprint: HouseBlueprint | null;
  activeSite: IntVec3 | null;
  pendingBuildSpecs: HouseBlockSpec[];
  craftQueue: RecipeId[];
  midAdmireDone: boolean;
  pendingMined: IntVec3[];
  neededWoodTotal: number;
  treesChoppedThisStory: number;
  fountainCenter: IntVec3 | null;
  digQueue: IntVec3[];
  canalTargets: IntVec3[];
  activeBalloonId: string | null;
  tunnelDigQueue: { x: number; z: number }[];
  tunnelLampSpot: IntVec3 | null;
  tunnelNeedLadders: number;
}

const STORY_CYCLE: StoryId[] = [
  'explore_walk',
  'friendship',
  'build_cabin',
  'dig_tunnel',
  'fountain_stream',
  'trampoline_tricks',
  'explore_walk',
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
  private story: StoryId = 'explore_walk';
  private phase = 'idle';
  private phaseTime = 0;
  private storyIndex = 0;
  private houseCatalogIdx = 0;
  private buildStoriesCompleted = 0;

  // Track sky interludes & interrupts so every sunset, spider dance, and sunrise is watched in full
  private lastSkyTag: string | null = null;
  private skySubMode: 'sunrise' | 'sunset' | 'dance' | 'night' = 'sunrise';
  private savedActivity: SavedDemoActivity | null = null;
  private seenSunsetTag: string | null = null;
  private seenSunriseTag: string | null = null;
  private seenDanceBalloonId: string | null = null;
  private danceWrapTimer = 0;

  // Sub-step state
  private currentIdea: DemoIdeaKind | null = null;
  private walkTarget: { x: number; y: number; z: number } | null = null;
  private walkStuckSec = 0;
  private walkLastX = 0;
  private walkLastZ = 0;
  private ledgeEdgeSec = 0;
  private ledgeJumpCooldown = 0;
  private resumeWalkAfterJump = false;
  private lookDir = 1;
  private pendingWaypoints: { x: number; y: number; z: number }[] = [];
  private targetSpiderId: string | null = null;
  private targetFlower: ItemType | null = null;
  private targetVoxel: IntVec3 | null = null;
  private vaseVoxel: IntVec3 | null = null;
  private subCounter = 0;
  private subCooldown = 0;
  private turnSendCooldown = 0;
  private lockedGazeYaw: number | null = null;

  // House building state
  private activeBlueprint: HouseBlueprint | null = null;
  private activeSite: IntVec3 | null = null;
  private pendingBuildSpecs: HouseBlockSpec[] = [];
  private craftQueue: RecipeId[] = [];
  private midAdmireDone = false;
  private pendingMined: IntVec3[] = [];
  private neededWoodTotal = 0;
  private treesChoppedThisStory = 0;

  // Fountain basin & canal state
  private fountainCenter: IntVec3 | null = null;
  private digQueue: IntVec3[] = [];
  private canalTargets: IntVec3[] = [];

  // Obstacle negotiation & persistent tunnel-building state
  private terrainActionCooldown = 0;
  private pillarStepsThisWalk = 0;
  private tunnelShaft: { x: number; z: number; surfaceY: number } | null = null;
  private tunnelBranches: { x: number; z: number; dx: number; dz: number; length: number }[] = [];
  private tunnelDigQueue: { x: number; z: number }[] = [];
  private tunnelLampSpot: IntVec3 | null = null;
  private tunnelNeedLadders = 0;
  private tunnelWoodNeeded = 0;
  private tunnelLampCountBefore = 0;
  private lastLampNightDay = -1;
  private tunnelWaitSec = 0;

  // Reusable spider-item acquisition state
  private ensureRole: SpiderRole | null = null;
  private ensureItem: ItemType | null = null;
  private ensureReturnPhase = 'after_ensure';
  private ensureTimeoutSec = 0;
  private activeBalloonId: string | null = null;
  private currentGazeYaw = 0;

  // Tracked world artifacts created during the demo (for cooperative cleanup when alone!)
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
    this.lastSkyTag = null;
    this.savedActivity = null;
    this.seenSunsetTag = null;
    this.seenSunriseTag = null;
    this.seenDanceBalloonId = null;
    this.danceWrapTimer = 0;
    this.terrainActionCooldown = 0;
    this.pillarStepsThisWalk = 0;
    this.tunnelShaft = null;
    this.tunnelBranches = [];
    this.tunnelDigQueue = [];
    this.tunnelLampSpot = null;
    this.tunnelNeedLadders = 0;
    this.tunnelWoodNeeded = 0;
    this.tunnelLampCountBefore = 0;
    this.lastLampNightDay = -1;
    this.tunnelWaitSec = 0;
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
    this.ledgeEdgeSec = 0;
    this.ledgeJumpCooldown = 0;
    this.resumeWalkAfterJump = false;
    this.terrainActionCooldown = 0;
    this.pillarStepsThisWalk = 0;
    this.tunnelShaft = null;
    this.tunnelBranches = [];
    this.tunnelDigQueue = [];
    this.tunnelLampSpot = null;
    this.tunnelNeedLadders = 0;
    this.tunnelWoodNeeded = 0;
    this.tunnelLampCountBefore = 0;
    this.lastLampNightDay = -1;
    this.tunnelWaitSec = 0;
    this.savedActivity = null;
    this.seenSunsetTag = null;
    this.seenSunriseTag = null;
    this.seenDanceBalloonId = null;
    this.danceWrapTimer = 0;
    this.pendingWaypoints = [];
    this.pendingBuildSpecs = [];
    this.pendingMined = [];
    this.digQueue = [];
    this.craftQueue = [];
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

  private isAloneInWorld(snap: WorldSnapshot): boolean {
    const myId = this.deps.getPlayerId();
    return snap.players.filter((p) => p.id !== myId && p.connected && !p.frozen).length === 0;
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

  private calmCam(pitch = 0.28, dist = 12.2, dtSec = 0.016): DemoFrameResult {
    return {
      demoCameraActive: true,
      yawDelta: dtSec * 0.022, // Ultra-gentle panoramic steadycam drift (~1.25°/s)
      desiredPitch: pitch,
      desiredDist: dist,
    };
  }

  private gazeCamera(lookYaw: number, pitch = 0.14, dist = 10.5, sway = 0): DemoFrameResult {
    // Camera rests calmly behind and slightly off-shoulder of the player facing lookYaw
    return {
      demoCameraActive: true,
      targetYaw: lookYaw + Math.PI + 0.18 + sway,
      desiredPitch: pitch,
      desiredDist: dist,
    };
  }

  private faceToward(me: PlayerState, tx: number, tz: number): number {
    const yaw = Math.atan2(tx - me.x, tz - me.z);
    this.currentGazeYaw = yaw;
    if (this.turnSendCooldown > 0) return yaw;
    this.turnSendCooldown = 0.16;
    let diff = yaw - me.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (Math.abs(diff) > 0.22) {
      this.deps.sendCommand({
        type: 'moveDir',
        dx: 0,
        dz: 0,
        forward: 0,
        turn: diff > 0 ? 0.42 : -0.42,
      });
    } else {
      this.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0 });
    }
    return yaw;
  }

  private isCurrentActivitySpiderInvolved(): boolean {
    return (
      this.story === 'friendship' ||
      this.story === 'get_lamp' ||
      this.story === 'cleanup' ||
      this.story === 'gaze_sky' ||
      this.phase.startsWith('ensure_')
    );
  }

  private captureCurrentActivity(): SavedDemoActivity {
    const resumePhase =
      this.phase === 'ponder' || this.phase === 'inspire' ? 'start' : this.phase;
    const resumeTime = resumePhase === 'start' ? 0 : this.phaseTime;
    return {
      story: this.story,
      phase: resumePhase,
      phaseTime: resumeTime,
      pendingWaypoints: [...this.pendingWaypoints],
      targetVoxel: this.targetVoxel ? { ...this.targetVoxel } : null,
      subCounter: this.subCounter,
      activeBlueprint: this.activeBlueprint,
      activeSite: this.activeSite ? { ...this.activeSite } : null,
      pendingBuildSpecs: [...this.pendingBuildSpecs],
      craftQueue: [...this.craftQueue],
      midAdmireDone: this.midAdmireDone,
      pendingMined: [...this.pendingMined],
      neededWoodTotal: this.neededWoodTotal,
      treesChoppedThisStory: this.treesChoppedThisStory,
      fountainCenter: this.fountainCenter ? { ...this.fountainCenter } : null,
      digQueue: [...this.digQueue],
      canalTargets: [...this.canalTargets],
      activeBalloonId: this.activeBalloonId,
      tunnelDigQueue: this.tunnelDigQueue.map((c) => ({ ...c })),
      tunnelLampSpot: this.tunnelLampSpot ? { ...this.tunnelLampSpot } : null,
      tunnelNeedLadders: this.tunnelNeedLadders,
    };
  }

  private finishGazeSky(): void {
    this.setIdea(null);
    this.lockedGazeYaw = null;
    this.walkTarget = null;
    this.danceWrapTimer = 0;
    if (this.savedActivity) {
      const saved = this.savedActivity;
      this.savedActivity = null;
      this.story = saved.story;
      this.phase = saved.phase;
      this.phaseTime = saved.phaseTime;
      this.pendingWaypoints = saved.pendingWaypoints;
      this.targetVoxel = saved.targetVoxel;
      this.subCounter = saved.subCounter;
      this.activeBlueprint = saved.activeBlueprint;
      this.activeSite = saved.activeSite;
      this.pendingBuildSpecs = saved.pendingBuildSpecs;
      this.craftQueue = saved.craftQueue;
      this.midAdmireDone = saved.midAdmireDone;
      this.pendingMined = saved.pendingMined;
      this.neededWoodTotal = saved.neededWoodTotal;
      this.treesChoppedThisStory = saved.treesChoppedThisStory;
      this.fountainCenter = saved.fountainCenter;
      this.digQueue = saved.digQueue;
      this.canalTargets = saved.canalTargets;
      this.activeBalloonId = saved.activeBalloonId;
      this.tunnelDigQueue = saved.tunnelDigQueue;
      this.tunnelLampSpot = saved.tunnelLampSpot;
      this.tunnelNeedLadders = saved.tunnelNeedLadders;
      this.subCooldown = 0.6;
      this.walkStuckSec = 0;
      this.ledgeEdgeSec = 0;
      this.setIdea(this.storyIdea(this.story));
      return;
    }
    this.beginNextStory();
  }

  private interruptForSkyEvent(mode: 'sunrise' | 'sunset' | 'dance', me: PlayerState): void {
    // Only capture when interrupting a non-sky activity; keep savedActivity intact across sunset -> dance!
    if (this.story !== 'gaze_sky') {
      if (!this.isCurrentActivitySpiderInvolved() && this.phase !== 'idle') {
        this.savedActivity = this.captureCurrentActivity();
      } else {
        this.savedActivity = null;
      }
    }
    if (me.ridingBalloonId) {
      this.deps.sendCommand({ type: 'dismountBalloon' });
    }
    this.deps.sendCommand({ type: 'stopMove' });
    this.walkTarget = null;
    this.lockedGazeYaw = null;
    this.danceWrapTimer = 0;
    this.story = 'gaze_sky';
    this.skySubMode = mode;
    this.phase = 'start';
    this.phaseTime = 0;
  }

  private maybeInterruptForCelestialEvent(snap: WorldSnapshot, me: PlayerState): void {
    if (!snap.nightMode) return;
    if (me.onTrampolineJump && !me.onGround) return;
    // Never interrupt underground tunnel digging (player cannot see the sky from inside a cave)
    if (
      this.story === 'dig_tunnel' &&
      this.tunnelShaft &&
      me.y < this.tunnelShaft.surfaceY - 0.5
    ) {
      return;
    }
    const t = snap.dayTime ?? 0.15;
    const day = snap.dayCount ?? 1;

    // 1. Spider Dance (serenade) takes top priority so we never miss a single beat!
    if (
      snap.nightBalloon?.phase === 'serenade' &&
      this.seenDanceBalloonId !== snap.nightBalloon.id
    ) {
      this.seenDanceBalloonId = snap.nightBalloon.id;
      this.interruptForSkyEvent('dance', me);
      return;
    }

    // 2. Full Sunrise watching
    if (t >= 0.935 || t < 0.02) {
      const tag = `sunrise-${t >= 0.935 ? day + 1 : day}`;
      if (this.seenSunriseTag !== tag) {
        this.seenSunriseTag = tag;
        this.interruptForSkyEvent('sunrise', me);
        return;
      }
    }

    // 3. Full Sunset watching (do not override an active spider dance)
    if (t >= 0.608 && t < 0.684) {
      const tag = `sunset-${day}`;
      if (
        this.seenSunsetTag !== tag &&
        !(this.story === 'gaze_sky' && this.skySubMode === 'dance')
      ) {
        this.seenSunsetTag = tag;
        this.interruptForSkyEvent('sunset', me);
      }
    }
  }

  private detectSkyTag(snap: WorldSnapshot): { tag: string; mode: 'sunrise' | 'sunset' | 'night' } | null {
    if (!snap.nightMode) return null;
    const t = snap.dayTime ?? 0.15;
    const day = snap.dayCount ?? 1;
    if (t >= 0.70 && t < 0.925) {
      return { tag: `night-${day}`, mode: 'night' };
    }
    return null;
  }

  private pickNextStory(): StoryId {
    const snap = this.deps.getSnapshot();
    const me = this.getMe();
    if (snap) {
      const t = snap.dayTime ?? 0.15;
      const day = snap.dayCount ?? 1;
      const isNight = Boolean(snap.nightMode) && t >= 0.69 && t < 0.91;
      const hasGlowSpider = Boolean(
        snap.worldSpiders.some((s) => s.nocturnal && s.role === 'firefly_lamp') ||
          (me?.personalSpiderId &&
            snap.personalSpiders.some(
              (s) => s.id === me.personalSpiderId && s.role === 'firefly_lamp'
            ))
      );
      if (
        isNight &&
        me &&
        (me.inventory.firefly_lamp ?? 0) < 1 &&
        this.lastLampNightDay !== day &&
        hasGlowSpider
      ) {
        this.lastLampNightDay = day;
        return 'get_lamp';
      }
      const sky = this.detectSkyTag(snap);
      if (sky && sky.tag !== this.lastSkyTag) {
        this.lastSkyTag = sky.tag;
        this.skySubMode = sky.mode;
        return 'gaze_sky';
      }
      // Strictly run cooperative landscape cleanup ONLY when completely alone!
      if (this.isAloneInWorld(snap) && this.builtVoxels.length >= 6 && this.buildStoriesCompleted >= 2) {
        return 'cleanup';
      }
    }
    const hasLamp = (me?.inventory.firefly_lamp ?? 0) >= 1;
    for (let i = 0; i < STORY_CYCLE.length; i++) {
      const next = STORY_CYCLE[this.storyIndex % STORY_CYCLE.length];
      this.storyIndex++;
      if (next === 'dig_tunnel' && !hasLamp) continue;
      return next;
    }
    return 'explore_walk';
  }

  private beginNextStory(forced?: StoryId): void {
    this.story = forced ?? this.pickNextStory();
    this.phase = 'ponder';
    this.phaseTime = 0;
    this.walkTarget = null;
    this.walkStuckSec = 0;
    this.ledgeEdgeSec = 0;
    this.ledgeJumpCooldown = 0;
    this.resumeWalkAfterJump = false;
    this.pillarStepsThisWalk = 0;
    this.tunnelDigQueue = [];
    this.tunnelLampSpot = null;
    this.tunnelWaitSec = 0;
    this.pendingWaypoints = [];
    this.pendingBuildSpecs = [];
    this.craftQueue = [];
    this.pendingMined = [];
    this.digQueue = [];
    this.canalTargets = [];
    this.targetVoxel = null;
    this.ensureRole = null;
    this.ensureItem = null;
    this.ensureTimeoutSec = 0;
    this.subCounter = 0;
    this.subCooldown = 0;
    this.midAdmireDone = false;
    this.treesChoppedThisStory = 0;
    this.lookDir = Math.random() < 0.5 ? 1 : -1;
    this.setIdea('thinking');
    this.deps.sendCommand({ type: 'stopMove' });
  }

  private storyIdea(story: StoryId): DemoIdeaKind {
    switch (story) {
      case 'explore_walk':
        return 'walk';
      case 'friendship':
        return 'spider';
      case 'build_cabin':
        return 'house';
      case 'dig_tunnel':
        return 'tunnel';
      case 'get_lamp':
        return 'lamp';
      case 'fountain_stream':
        return 'fountain';
      case 'trampoline_tricks':
        return 'trampoline';
      case 'balloon_clouds':
        return 'balloon';
      case 'gaze_sky':
        return this.skySubMode === 'night'
          ? 'moon'
          : this.skySubMode === 'dance'
          ? 'night'
          : 'sunrise';
      case 'cleanup':
        return 'cleanup';
    }
  }

  private startWalk(tx: number, ty: number, tz: number): void {
    const me = this.getMe();
    this.walkTarget = { x: tx, y: ty, z: tz };
    this.walkStuckSec = 0;
    this.pillarStepsThisWalk = 0;
    this.walkLastX = me?.x ?? tx;
    this.walkLastZ = me?.z ?? tz;
    this.deps.sendCommand({
      type: 'moveTo',
      x: tx,
      y: ty,
      z: tz,
      speedScale: 0.56,
      avoidChasms: true,
    });
  }

  private pickPillarBlock(me: PlayerState): ItemType | null {
    const candidates: ItemType[] = ['dirt', 'stone', 'sand', 'wood'];
    for (const item of candidates) {
      if ((me.inventory[item] ?? 0) >= 1) return item;
    }
    return null;
  }

  private isBuiltVoxel(x: number, y: number, z: number): boolean {
    return this.builtVoxels.some((v) => v.x === x && v.y === y && v.z === z);
  }

  private tryObstaclePillarUp(me: PlayerState): boolean {
    if (
      !me.onGround ||
      me.ridingBalloonId ||
      me.onLadder ||
      this.terrainActionCooldown > 0 ||
      this.pillarStepsThisWalk >= 5
    ) {
      return false;
    }
    const item = this.pickPillarBlock(me);
    if (!item) return false;
    const px = Math.floor(me.x);
    const py = Math.floor(me.y + 0.01);
    const pz = Math.floor(me.z);
    if (py >= WORLD_HEIGHT - 3) return false;
    if (
      isSolidBlock(this.deps.getBlock(px, py + 1, pz)) ||
      isSolidBlock(this.deps.getBlock(px, py + 2, pz))
    ) {
      return false;
    }
    this.deps.sendCommand({ type: 'stopMove' });
    this.deps.sendCommand({ type: 'placeBlock', x: px, y: py, z: pz, item });
    this.terrainActionCooldown = 1.0;
    this.pillarStepsThisWalk++;
    this.walkStuckSec = 0;
    this.resumeWalkAfterJump = Boolean(this.walkTarget);
    return true;
  }

  private tryObstacleDigDown(me: PlayerState, allowBuilt = false): boolean {
    if (!me.onGround || me.ridingBalloonId || me.onLadder || this.terrainActionCooldown > 0) {
      return false;
    }
    const bx = Math.floor(me.x);
    const by = Math.floor(me.y + 0.01) - 1;
    const bz = Math.floor(me.z);
    if (by < 1) return false; // Never mine y=0 bedrock
    const b = this.deps.getBlock(bx, by, bz);
    const isNatural = b === 'dirt' || b === 'grass' || b === 'sand' || b === 'stone';
    const isAllowedBuilt = allowBuilt && (b === 'wood' || b === 'wood_wall' || b === 'wood_stairs');
    if (!isNatural && !isAllowedBuilt) return false;
    this.deps.sendCommand({ type: 'stopMove' });
    this.deps.sendCommand({ type: 'mineBlock', x: bx, y: by, z: bz });
    this.terrainActionCooldown = 1.05;
    this.walkStuckSec = 0;
    this.ledgeEdgeSec = 0;
    this.resumeWalkAfterJump = Boolean(this.walkTarget);
    return true;
  }

  private tryObstacleMineAhead(me: PlayerState): boolean {
    if (!me.onGround || !this.walkTarget || this.terrainActionCooldown > 0) {
      return false;
    }
    const dx = this.walkTarget.x - me.x;
    const dz = this.walkTarget.z - me.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) return false;
    const ax = Math.floor(me.x + (dx / len) * 0.95);
    const az = Math.floor(me.z + (dz / len) * 0.95);
    const baseY = Math.floor(me.y + 0.01);
    for (const ty of [baseY + 1, baseY]) {
      if (ty < 1 || ty >= WORLD_HEIGHT - 1) continue;
      if (this.isBuiltVoxel(ax, ty, az)) continue;
      const b = this.deps.getBlock(ax, ty, az);
      if (b === 'dirt' || b === 'grass' || b === 'sand' || b === 'stone') {
        this.deps.sendCommand({ type: 'mineBlock', x: ax, y: ty, z: az });
        this.terrainActionCooldown = 1.05;
        this.walkStuckSec = 0;
        return true;
      }
    }
    return false;
  }

  private tryLedgeEscapeJump(me: PlayerState): boolean {
    if (!me.onGround || me.ridingBalloonId || me.onLadder || me.inWater || this.ledgeJumpCooldown > 0) {
      return false;
    }
    const { widthX, widthZ } = this.getDims();
    const candidates: { dx: number; dz: number }[] = [];
    if (this.walkTarget) {
      const tx = this.walkTarget.x - me.x;
      const tz = this.walkTarget.z - me.z;
      const tl = Math.hypot(tx, tz);
      if (tl > 0.2) candidates.push({ dx: tx / tl, dz: tz / tl });
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      candidates.push({ dx: Math.cos(a), dz: Math.sin(a) });
    }

    const baseY = Math.floor(me.y + 0.05);
    const goalDx = this.walkTarget ? this.walkTarget.x - me.x : 0;
    const goalDz = this.walkTarget ? this.walkTarget.z - me.z : 0;
    const goalLen = Math.hypot(goalDx, goalDz);

    let best: { dx: number; dz: number; score: number } | null = null;
    for (const c of candidates) {
      let valid = true;
      let landingWater = false;
      let dropY = baseY;
      for (const dist of [1.3, 2.1]) {
        const sx = Math.floor(me.x + c.dx * dist);
        const sz = Math.floor(me.z + c.dz * dist);
        if (sx < 1 || sx >= widthX - 1 || sz < 1 || sz >= widthZ - 1) {
          valid = false;
          break;
        }
        if (
          isSolidBlock(this.deps.getBlock(sx, baseY, sz)) ||
          isSolidBlock(this.deps.getBlock(sx, baseY + 1, sz))
        ) {
          valid = false;
          break;
        }
        if (dist > 1.8) {
          let foundY = -1;
          for (let y = baseY - 1; y >= 1; y--) {
            const b = this.deps.getBlock(sx, y, sz);
            if (isSolidBlock(b) || isWaterBlock(b)) {
              foundY = y + 1;
              landingWater = isWaterBlock(b);
              break;
            }
          }
          if (foundY < 0) {
            valid = false;
            break;
          }
          dropY = foundY;
        }
      }
      if (!valid || dropY > me.y - 1.5) continue;
      let score = landingWater ? -10 : 10;
      if (goalLen > 0.2) {
        score += (c.dx * (goalDx / goalLen) + c.dz * (goalDz / goalLen)) * 5;
      }
      if (!best || score > best.score) {
        best = { dx: c.dx, dz: c.dz, score };
      }
    }

    if (!best) return false;
    this.deps.sendCommand({ type: 'doubleClickJump', dirX: best.dx, dirZ: best.dz });
    this.ledgeJumpCooldown = 2.4;
    this.ledgeEdgeSec = 0;
    this.walkStuckSec = 0;
    this.resumeWalkAfterJump = Boolean(this.walkTarget);
    return true;
  }

  private tickWalk(dtSec: number, arriveDist = 1.4): 'arrived' | 'walking' | 'stuck' {
    const me = this.getMe();
    if (!me || !this.walkTarget) return 'arrived';
    if (this.resumeWalkAfterJump) {
      if (!me.onGround || this.terrainActionCooldown > 0.35) return 'walking';
      this.resumeWalkAfterJump = false;
      this.walkLastX = me.x;
      this.walkLastZ = me.z;
      this.walkStuckSec = 0;
      this.deps.sendCommand({
        type: 'moveTo',
        x: this.walkTarget.x,
        y: this.walkTarget.y,
        z: this.walkTarget.z,
        speedScale: 0.56,
        avoidChasms: true,
      });
    }
    const d = Math.hypot(this.walkTarget.x - me.x, this.walkTarget.z - me.z);
    if (d <= arriveDist) {
      this.walkTarget = null;
      this.ledgeEdgeSec = 0;
      return 'arrived';
    }
    if (me.atChasmEdge && me.onGround) {
      this.ledgeEdgeSec += dtSec;
      this.faceToward(me, this.walkTarget.x, this.walkTarget.z);
      if (this.ledgeEdgeSec >= 0.7) {
        if (this.walkTarget.y <= me.y - 1.5 && this.tryObstacleDigDown(me, false)) {
          return 'walking';
        }
        if (this.tryLedgeEscapeJump(me)) {
          return 'walking';
        }
        if (this.tryObstacleDigDown(me, true)) {
          return 'walking';
        }
      }
    } else {
      this.ledgeEdgeSec = 0;
    }
    const moved = Math.hypot(me.x - this.walkLastX, me.z - this.walkLastZ);
    if (moved > 0.22) {
      this.walkLastX = me.x;
      this.walkLastZ = me.z;
      this.walkStuckSec = 0;
    } else {
      this.walkStuckSec += dtSec;
      if (this.walkStuckSec >= 2.2 && me.onGround) {
        if (this.walkTarget.y >= me.y + 1.4 && this.tryObstaclePillarUp(me)) {
          return 'walking';
        }
        if (
          this.walkTarget.y <= me.y - 1.4 &&
          (this.tryObstacleDigDown(me, false) || this.tryLedgeEscapeJump(me))
        ) {
          return 'walking';
        }
      }
      if (this.walkStuckSec >= 3.2 && me.onGround) {
        const dx = this.walkTarget.x - me.x;
        const dz = this.walkTarget.z - me.z;
        const len = Math.hypot(dx, dz) || 1;
        const ax = Math.floor(me.x + (dx / len) * 0.95);
        const az = Math.floor(me.z + (dz / len) * 0.95);
        const by = Math.floor(me.y + 0.01);
        const wallAhead =
          isSolidBlock(this.deps.getBlock(ax, by, az)) &&
          isSolidBlock(this.deps.getBlock(ax, by + 1, az));
        if (wallAhead && this.tryObstaclePillarUp(me)) {
          return 'walking';
        }
        if (this.tryLedgeEscapeJump(me)) {
          return 'walking';
        }
        if (this.tryObstacleMineAhead(me)) {
          return 'walking';
        }
        if (this.tryObstacleDigDown(me, true)) {
          return 'walking';
        }
      }
      if (this.walkStuckSec > 8.0) {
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
    maxRadius = 26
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
    for (let r = startDist; r <= 24; r += 3) {
      for (let i = 0; i < 10; i++) {
        const a = base + (i / 10) * Math.PI * 2;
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

  private findScenicWaypoint(px: number, pz: number, angle: number, dist: number): { x: number; y: number; z: number } {
    const { widthX, widthZ } = this.getDims();
    for (let attempt = 0; attempt < 6; attempt++) {
      const a = angle + attempt * 0.55;
      const tx = Math.max(5, Math.min(widthX - 5, px + Math.cos(a) * dist));
      const tz = Math.max(5, Math.min(widthZ - 5, pz + Math.sin(a) * dist));
      const ix = Math.floor(tx);
      const iz = Math.floor(tz);
      const sy = findSurfaceY(this.deps.getBlock, ix, iz);
      if (!isWaterBlock(this.deps.getBlock(ix, sy - 1, iz)) && !isSolidBlock(this.deps.getBlock(ix, sy, iz))) {
        return { x: ix + 0.5, y: sy, z: iz + 0.5 };
      }
    }
    const cx = Math.floor(px);
    const cz = Math.floor(pz);
    return { x: cx + 0.5, y: findSurfaceY(this.deps.getBlock, cx, cz), z: cz + 0.5 };
  }

  private isDaytimeSleepTime(snap: WorldSnapshot): boolean {
    if (!snap.nightMode) return false;
    const t = snap.dayTime ?? 0.15;
    return t >= DAY_PHASE_DUSK_START && t < DAY_PHASE_DAWN_START;
  }

  private pickWildSpiderFor(
    snap: WorldSnapshot,
    me: PlayerState,
    role?: SpiderRole
  ): { id: string; x: number; y: number; z: number; spiderColor: SpiderColor } | null {
    if (this.isDaytimeSleepTime(snap)) return null;
    const sleepingIds =
      snap.nightBalloon?.phase === 'floating' ? new Set(snap.nightBalloon.spiderIds) : null;
    let best: { id: string; x: number; y: number; z: number; spiderColor: SpiderColor } | null = null;
    let bestD = Infinity;
    for (const ws of snap.worldSpiders) {
      if (ws.nocturnal) continue;
      if ((ws.grumpyUntilDay ?? 0) > (snap.dayCount ?? 1)) continue;
      if (sleepingIds?.has(ws.id)) continue;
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

  /** Starts a reusable sub-flow ensuring the player owns at least 1 `item` crafted by a `role` spider. */
  private beginEnsureSpiderItem(role: SpiderRole, item: ItemType, returnPhase: string): void {
    this.ensureRole = role;
    this.ensureItem = item;
    this.ensureReturnPhase = returnPhase;
    this.ensureTimeoutSec = 0;
    this.phase = 'ensure_item';
    this.phaseTime = 0;
    this.walkTarget = null;
    this.subCounter = 0;
    this.subCooldown = 0;
  }

  /** Returns 'done' | 'working' | 'failed'. */
  private stepEnsureSpiderItem(snap: WorldSnapshot, me: PlayerState, dtSec: number): 'done' | 'working' | 'failed' {
    if (!this.ensureRole || !this.ensureItem) return 'failed';
    if ((me.inventory[this.ensureItem] ?? 0) >= 1) {
      return 'done';
    }

    const myPet = me.personalSpiderId
      ? snap.personalSpiders.find((s) => s.id === me.personalSpiderId) ?? null
      : null;

    const petActivelyCrafting =
      Boolean(myPet && myPet.role === this.ensureRole && myPet.workState && myPet.workState !== 'idle');
    if (!petActivelyCrafting) {
      this.ensureTimeoutSec += dtSec;
      if (this.ensureTimeoutSec > 90) {
        return 'failed';
      }
    }

    if (myPet && myPet.role === this.ensureRole) {
      if (myPet.workState === 'idle') {
        this.deps.sendCommand({ type: 'commandSpiderWork' });
        this.setIdea('spider');
      }
      this.faceToward(me, myPet.x, myPet.z);
      return 'working';
    }

    if (this.phase === 'ensure_farewell') {
      if (myPet) {
        this.lockedGazeYaw = this.faceToward(me, myPet.x, myPet.z);
        if (this.subCounter === 0) {
          this.deps.sendCommand({ type: 'petSpider' });
          this.subCounter = 1;
        } else if (this.phaseTime >= 2.0 && this.subCounter === 1) {
          this.deps.sendCommand({ type: 'releaseSpider' });
          this.subCounter = 2;
        }
        return 'working';
      }
      if (this.phaseTime >= 3.8) {
        this.setIdea(null);
        this.lockedGazeYaw = null;
        this.subCounter = 0;
        this.phase = 'ensure_item';
        this.phaseTime = 0;
      }
      return 'working';
    }

    if (this.phase === 'ensure_item') {
      const target = this.pickWildSpiderFor(snap, me, this.ensureRole);
      if (!target) return 'failed';
      // Say a loving, visible goodbye to the current pet spider before fetching a flower or approaching another spider
      if (myPet && myPet.role !== this.ensureRole) {
        this.deps.sendCommand({ type: 'stopMove' });
        this.walkTarget = null;
        this.phase = 'ensure_farewell';
        this.phaseTime = 0;
        this.subCounter = 0;
        this.lockedGazeYaw = null;
        this.setIdea('pet');
        return 'working';
      }
      this.targetSpiderId = target.id;
      this.targetFlower = SPIDER_COLOR_FLOWER[target.spiderColor];
      if ((me.inventory[this.targetFlower] ?? 0) >= 1) {
        this.setIdea('spider');
        this.startWalk(target.x, target.y, target.z);
        this.phase = 'ensure_walk_spider';
        this.phaseTime = 0;
        this.subCooldown = 2.2;
        return 'working';
      }
      const { widthX, widthZ } = this.getDims();
      const fl = this.findNearestBlock(me.x, me.z, (b) => b === this.targetFlower, Math.max(widthX, widthZ));
      if (!fl) return 'failed';
      this.targetVoxel = fl;
      this.setIdea('flower');
      this.startWalk(fl.x + 0.5, fl.y, fl.z + 0.5);
      this.phase = 'ensure_walk_flower';
      this.phaseTime = 0;
      return 'working';
    }

    if (this.phase === 'ensure_walk_flower') {
      const st = this.tickWalk(dtSec, 2.4);
      if (st === 'arrived' && this.targetVoxel) {
        this.deps.sendCommand({
          type: 'mineBlock',
          x: this.targetVoxel.x,
          y: this.targetVoxel.y,
          z: this.targetVoxel.z,
        });
        this.phase = 'ensure_walk_spider';
        this.phaseTime = 0;
        this.walkTarget = null;
        this.subCooldown = 0;
        this.setIdea('spider');
      } else if (st === 'stuck') {
        return 'failed';
      }
      return 'working';
    }

    if (this.phase === 'ensure_walk_spider') {
      const ws = snap.worldSpiders.find((s) => s.id === this.targetSpiderId);
      if (!ws) {
        this.phase = 'ensure_item';
        this.phaseTime = 0;
        return 'working';
      }
      if (
        !this.walkTarget ||
        (this.subCooldown <= 0 && Math.hypot(ws.x - this.walkTarget.x, ws.z - this.walkTarget.z) > 2.0)
      ) {
        this.startWalk(ws.x, ws.y, ws.z);
        this.subCooldown = 2.2;
      }
      const d = Math.hypot(ws.x - me.x, ws.z - me.z);
      if (d <= 2.8 && this.targetFlower && (me.inventory[this.targetFlower] ?? 0) >= 1) {
        if (me.personalSpiderId) {
          this.deps.sendCommand({ type: 'stopMove' });
          this.deps.sendCommand({ type: 'releaseSpider' });
          return 'working';
        }
        this.deps.sendCommand({ type: 'stopMove' });
        this.deps.sendCommand({ type: 'feedSpider', spiderId: ws.id, flower: this.targetFlower });
        this.phase = 'ensure_wait_lure';
        this.phaseTime = 0;
        this.setIdea(null);
      } else if (this.tickWalk(dtSec, 2.4) === 'stuck' || this.phaseTime > 28) {
        return 'failed';
      }
      return 'working';
    }

    if (this.phase === 'ensure_wait_lure') {
      if (myPet && myPet.role === this.ensureRole) {
        this.deps.sendCommand({ type: 'commandSpiderWork' });
        this.phase = 'ensure_item';
        this.phaseTime = 0;
      } else if (this.phaseTime > 6.0) {
        return 'failed';
      }
      return 'working';
    }

    return 'working';
  }

  private clearFlowersInArea(cx: number, sy: number, cz: number, xMin: number, xMax: number, zMin: number, zMax: number): void {
    for (let dx = xMin; dx <= xMax; dx++) {
      for (let dz = zMin; dz <= zMax; dz++) {
        const b = this.deps.getBlock(cx + dx, sy, cz + dz);
        if (isFlowerBlock(b)) {
          this.deps.sendCommand({ type: 'mineBlock', x: cx + dx, y: sy, z: cz + dz });
        }
      }
    }
  }

  update(dtSec: number, timeSec: number): DemoFrameResult {
    const fallbackCam = this.calmCam(0.28, 12.2, dtSec);
    if (!this.active) {
      return { demoCameraActive: false, yawDelta: 0, desiredPitch: 0.28, desiredDist: 12.2 };
    }
    const snap = this.deps.getSnapshot();
    const me = this.getMe();
    if (!snap || !me) return fallbackCam;

    // Never continue cleanup if another player joins mid-cleanup!
    if (this.story === 'cleanup' && !this.isAloneInWorld(snap)) {
      this.beginNextStory('explore_walk');
      return fallbackCam;
    }

    // Always interrupt to watch full sunset, spider dance, and sunrise!
    this.maybeInterruptForCelestialEvent(snap, me);

    this.phaseTime += dtSec;
    if (this.subCooldown > 0) this.subCooldown = Math.max(0, this.subCooldown - dtSec);
    if (this.turnSendCooldown > 0) this.turnSendCooldown = Math.max(0, this.turnSendCooldown - dtSec);
    if (this.ledgeJumpCooldown > 0) {
      this.ledgeJumpCooldown = Math.max(0, this.ledgeJumpCooldown - dtSec);
    }
    if (this.terrainActionCooldown > 0) {
      this.terrainActionCooldown = Math.max(0, this.terrainActionCooldown - dtSec);
    }

    // 1. Calm contemplative pondering phase: look slowly left/right with '•••' bubble
    if (this.phase === 'ponder') {
      this.setIdea('thinking');
      if (this.phaseTime < 2.6) {
        if (this.turnSendCooldown <= 0) {
          this.turnSendCooldown = 0.2;
          this.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: this.lookDir * 0.26 });
        }
      } else if (this.phaseTime < 5.2) {
        if (this.turnSendCooldown <= 0) {
          this.turnSendCooldown = 0.2;
          this.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: -this.lookDir * 0.26 });
        }
      } else {
        this.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0 });
        this.phase = 'inspire';
        this.phaseTime = 0;
        this.setIdea(this.storyIdea(this.story));
      }
      return this.calmCam(0.26, 11.4, dtSec);
    }

    // 2. Pop up the chosen story's icon thought-bubble peacefully before acting
    if (this.phase === 'inspire') {
      if (this.phaseTime >= 3.8) {
        this.phase = 'start';
        this.phaseTime = 0;
        this.lockedGazeYaw = null;
        this.setIdea(null);
      }
      return this.calmCam(0.26, 11.2, dtSec);
    }

    // Handle shared spider-item acquisition sub-phases transparently
    if (this.phase.startsWith('ensure_')) {
      const res = this.stepEnsureSpiderItem(snap, me, dtSec);
      if (res === 'done') {
        this.phase = this.ensureReturnPhase;
        this.phaseTime = 0;
        this.setIdea(null);
      } else if (res === 'failed') {
        this.beginNextStory();
      } else if (this.phase === 'ensure_farewell') {
        return this.gazeCamera(this.lockedGazeYaw ?? this.currentGazeYaw, 0.2, 9.2);
      }
      return this.calmCam(0.26, 11.5, dtSec);
    }

    switch (this.story) {
      case 'explore_walk':
        return this.stepExploreWalk(snap, me, dtSec, timeSec);
      case 'friendship':
        return this.stepFriendship(snap, me, dtSec, timeSec);
      case 'build_cabin':
        return this.stepBuildCabin(me, dtSec);
      case 'dig_tunnel':
        return this.stepDigTunnel(me, dtSec);
      case 'get_lamp':
        return this.stepGetLamp(snap, me, dtSec);
      case 'fountain_stream':
        return this.stepFountain(me, dtSec);
      case 'trampoline_tricks':
        return this.stepTrampoline(me, dtSec);
      case 'balloon_clouds':
        return this.stepBalloon(snap, me, dtSec);
      case 'gaze_sky':
        return this.stepGazeSky(snap, me, dtSec);
      case 'cleanup':
        return this.stepCleanup(me, dtSec);
    }
  }

  private stepExploreWalk(
    snap: WorldSnapshot,
    me: PlayerState,
    dtSec: number,
    timeSec: number
  ): DemoFrameResult {
    if (this.phase === 'start') {
      const base = timeSec * 0.27;
      this.pendingWaypoints = [
        this.findScenicWaypoint(me.x, me.z, base, 13),
        this.findScenicWaypoint(me.x, me.z, base + 0.85, 16),
        this.findScenicWaypoint(me.x, me.z, base + 1.65, 14),
      ];
      this.setIdea('walk');
      const first = this.pendingWaypoints.shift()!;
      this.startWalk(first.x, first.y, first.z);
      this.phase = 'walk_leg';
      this.phaseTime = 0;
      return this.calmCam(0.28, 12.6, dtSec);
    }

    if (this.phase === 'walk_leg') {
      const st = this.tickWalk(dtSec, 1.8);
      if (st === 'arrived' || st === 'stuck' || this.phaseTime > 12.5) {
        this.deps.sendCommand({ type: 'stopMove' });
        this.setIdea(null);
        // Check if a sky event started while strolling!
        const sky = this.detectSkyTag(snap);
        if (sky && sky.tag !== this.lastSkyTag) {
          this.lastSkyTag = sky.tag;
          this.skySubMode = sky.mode;
          this.beginNextStory('gaze_sky');
          return this.calmCam(0.24, 11.5, dtSec);
        }
        this.currentGazeYaw = me.yaw;
        this.lockedGazeYaw = me.yaw;
        this.phase = 'scenic_pause';
        this.phaseTime = 0;
      }
      return this.calmCam(0.27, 12.4, dtSec);
    }

    if (this.phase === 'scenic_pause') {
      if (this.lockedGazeYaw === null) this.lockedGazeYaw = me.yaw;
      if (this.phaseTime < 3.5) {
        if (this.turnSendCooldown <= 0) {
          this.turnSendCooldown = 0.22;
          this.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0.25 });
        }
      } else if (this.phaseTime < 7.0) {
        if (this.turnSendCooldown <= 0) {
          this.turnSendCooldown = 0.22;
          this.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: -0.25 });
        }
      } else {
        this.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0 });
      }
      if (this.phaseTime >= 9.0) {
        this.lockedGazeYaw = null;
        if (this.pendingWaypoints.length > 0) {
          const next = this.pendingWaypoints.shift()!;
          this.startWalk(next.x, next.y, next.z);
          this.phase = 'walk_leg';
          this.phaseTime = 0;
        } else {
          this.beginNextStory();
        }
      }
      const sway = Math.sin(this.phaseTime * 0.42) * 0.16;
      return this.gazeCamera(this.lockedGazeYaw ?? this.currentGazeYaw, 0.14, 10.6, sway);
    }

    this.beginNextStory();
    return this.calmCam(0.28, 12.2, dtSec);
  }

  private stepGazeSky(snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult {
    const t = snap.dayTime ?? 0.15;

    if (this.phase === 'start') {
      this.deps.sendCommand({ type: 'stopMove' });
      this.lockedGazeYaw = null;
      this.phaseTime = 0;
      this.danceWrapTimer = 0;
      if (this.skySubMode === 'dance') {
        this.setIdea('night');
        const nb = snap.nightBalloon;
        if (nb) {
          this.phase = 'watch_dance';
          if (Math.hypot(nb.x - me.x, nb.z - me.z) > 9.5) {
            const ang = Math.atan2(me.z - nb.z, me.x - nb.x);
            const tx = nb.x + Math.cos(ang) * 6.5;
            const tz = nb.z + Math.sin(ang) * 6.5;
            this.walkTarget = { x: tx, y: nb.anchorY ?? me.y, z: tz };
            this.walkStuckSec = 0;
            this.walkLastX = me.x;
            this.walkLastZ = me.z;
            this.deps.sendCommand({
              type: 'moveTo',
              x: tx,
              y: nb.anchorY ?? me.y,
              z: tz,
              speedScale: 0.85,
              avoidChasms: true,
            });
          }
          return this.calmCam(0.22, 11.4, dtSec);
        }
        this.finishGazeSky();
        return this.calmCam(0.24, 11.8, dtSec);
      }
      if (this.skySubMode === 'sunset') {
        this.setIdea('sunrise');
        this.phase = 'watch_sunset';
      } else if (this.skySubMode === 'sunrise') {
        this.setIdea('sunrise');
        this.phase = 'watch_sunrise';
      } else {
        this.setIdea('moon');
        this.phase = 'watch_moon';
      }
      return this.calmCam(0.12, 10.0, dtSec);
    }

    if (this.phase === 'watch_sunset') {
      const sunDir = this.deps.getSunDirection();
      const targetYaw = Math.atan2(sunDir.x, sunDir.z);
      const sunElev = Math.asin(Math.max(-1, Math.min(1, sunDir.y)));
      this.faceToward(me, me.x + sunDir.x * 12, me.z + sunDir.z * 12);
      if (t >= 0.688 || t < 0.5 || this.phaseTime >= 45.0) {
        this.finishGazeSky();
        return this.calmCam(0.24, 11.8, dtSec);
      }
      const sway = Math.sin(this.phaseTime * 0.25) * 0.12;
      const desiredPitch = -Math.max(0.06, Math.min(0.42, sunElev * 0.72 + 0.04));
      return this.gazeCamera(targetYaw, desiredPitch, 9.8, sway);
    }

    if (this.phase === 'watch_sunrise') {
      const sunDir = this.deps.getSunDirection();
      const targetYaw = Math.atan2(sunDir.x, sunDir.z);
      const sunElev = Math.asin(Math.max(-1, Math.min(1, sunDir.y)));
      this.faceToward(me, me.x + sunDir.x * 12, me.z + sunDir.z * 12);
      if ((t >= 0.025 && t < 0.5) || this.phaseTime >= 50.0) {
        this.finishGazeSky();
        return this.calmCam(0.24, 11.8, dtSec);
      }
      const sway = Math.sin(this.phaseTime * 0.25) * 0.12;
      const desiredPitch = -Math.max(0.06, Math.min(0.42, sunElev * 0.72 + 0.04));
      return this.gazeCamera(targetYaw, desiredPitch, 9.8, sway);
    }

    if (this.phase === 'watch_dance') {
      const nb = snap.nightBalloon;
      if (!nb) {
        this.finishGazeSky();
        return this.calmCam(0.24, 11.8, dtSec);
      }
      const dist = Math.hypot(nb.x - me.x, nb.z - me.z);
      if (dist > 8.5 && nb.phase === 'serenade') {
        if (!this.walkTarget) {
          const ang = Math.atan2(me.z - nb.z, me.x - nb.x);
          const tx = nb.x + Math.cos(ang) * 6.5;
          const tz = nb.z + Math.sin(ang) * 6.5;
          this.walkTarget = { x: tx, y: nb.anchorY ?? me.y, z: tz };
          this.walkStuckSec = 0;
          this.walkLastX = me.x;
          this.walkLastZ = me.z;
          this.deps.sendCommand({
            type: 'moveTo',
            x: tx,
            y: nb.anchorY ?? me.y,
            z: tz,
            speedScale: 0.85,
            avoidChasms: true,
          });
        }
        const st = this.tickWalk(dtSec, 2.0);
        if (st === 'arrived' || st === 'stuck') {
          this.deps.sendCommand({ type: 'stopMove' });
          this.walkTarget = null;
        }
        return this.calmCam(0.22, 11.4, dtSec);
      }
      if (this.walkTarget) {
        this.deps.sendCommand({ type: 'stopMove' });
        this.walkTarget = null;
      }
      const yaw = this.faceToward(me, nb.x, nb.z);
      if (nb.phase !== 'serenade') {
        this.danceWrapTimer += dtSec;
        if (this.danceWrapTimer >= 3.5) {
          this.finishGazeSky();
          return this.calmCam(0.24, 11.8, dtSec);
        }
      } else {
        this.danceWrapTimer = 0;
      }
      const sway = Math.sin(this.phaseTime * 0.24) * 0.18;
      return this.gazeCamera(yaw, 0.14, 10.8, sway);
    }

    if (this.phase === 'watch_moon') {
      const moonDir = this.deps.getMoonDirection();
      const targetYaw = Math.atan2(moonDir.x, moonDir.z);
      const moonElev = Math.asin(Math.max(-1, Math.min(1, moonDir.y)));
      this.faceToward(me, me.x + moonDir.x * 12, me.z + moonDir.z * 12);
      if (this.phaseTime >= 15.0) {
        this.lockedGazeYaw = null;
        if (snap.nightBalloon) {
          this.setIdea('night');
          this.startWalk(
            snap.nightBalloon.x + 5.5,
            snap.nightBalloon.anchorY ?? me.y,
            snap.nightBalloon.z
          );
          this.phase = 'walk_night_balloon';
          this.phaseTime = 0;
        } else if (snap.fireflies && snap.fireflies.length > 0) {
          this.setIdea('fireflies');
          const ff = snap.fireflies[0];
          this.targetVoxel = { x: Math.floor(ff.homeX), y: Math.floor(ff.homeY), z: Math.floor(ff.homeZ) };
          this.startWalk(ff.homeX + 3.0, findSurfaceY(this.deps.getBlock, Math.floor(ff.homeX + 3), Math.floor(ff.homeZ)), ff.homeZ);
          this.phase = 'watch_fireflies';
          this.phaseTime = 0;
        } else {
          this.finishGazeSky();
        }
      }
      const sway = Math.sin(this.phaseTime * 0.28) * 0.12;
      const desiredPitch = -Math.max(0.10, Math.min(0.44, moonElev * 0.74 + 0.04));
      return this.gazeCamera(targetYaw, desiredPitch, 10.0, sway);
    }

    if (this.phase === 'walk_night_balloon' && snap.nightBalloon) {
      const st = this.tickWalk(dtSec, 2.2);
      if (st === 'arrived' || st === 'stuck' || this.phaseTime > 12.0) {
        this.deps.sendCommand({ type: 'stopMove' });
        this.lockedGazeYaw = null;
        this.phase = 'watch_night_balloon';
        this.phaseTime = 0;
      }
      return this.calmCam(0.24, 11.8, dtSec);
    }

    if (this.phase === 'watch_night_balloon' && snap.nightBalloon) {
      const yaw = this.faceToward(me, snap.nightBalloon.x, snap.nightBalloon.z);
      if (this.lockedGazeYaw === null) this.lockedGazeYaw = yaw;
      if (this.phaseTime >= 16.0) {
        this.finishGazeSky();
      }
      const sway = Math.sin(this.phaseTime * 0.24) * 0.18;
      return this.gazeCamera(this.lockedGazeYaw, 0.14, 11.0, sway);
    }

    if (this.phase === 'watch_fireflies' && this.targetVoxel) {
      this.tickWalk(dtSec, 2.2);
      const yaw = this.faceToward(me, this.targetVoxel.x + 0.5, this.targetVoxel.z + 0.5);
      if (this.lockedGazeYaw === null) this.lockedGazeYaw = yaw;
      if (this.phaseTime >= 16.0) {
        this.finishGazeSky();
      }
      const sway = Math.sin(this.phaseTime * 0.24) * 0.16;
      return this.gazeCamera(this.lockedGazeYaw, 0.08, 9.8, sway);
    }

    this.finishGazeSky();
    return this.calmCam(0.28, 12.2, dtSec);
  }

  private stepFriendship(
    snap: WorldSnapshot,
    me: PlayerState,
    dtSec: number,
    timeSec: number
  ): DemoFrameResult {
    const myPet = me.personalSpiderId
      ? snap.personalSpiders.find((s) => s.id === me.personalSpiderId) ?? null
      : null;

    if (this.phase === 'start') {
      if (myPet) {
        this.phase = 'stroll_setup';
        this.phaseTime = 0;
        return this.calmCam(0.28, 11.8, dtSec);
      }
      const wild =
        this.pickWildSpiderFor(snap, me, 'trampoline') ??
        this.pickWildSpiderFor(snap, me, 'fountain') ??
        this.pickWildSpiderFor(snap, me, 'balloon') ??
        this.pickWildSpiderFor(snap, me);
      if (!wild) {
        this.beginNextStory();
        return this.calmCam(0.28, 12.2, dtSec);
      }
      this.targetSpiderId = wild.id;
      const needed = SPIDER_COLOR_FLOWER[wild.spiderColor];
      this.targetFlower = needed;
      if ((me.inventory[needed] ?? 0) >= 1) {
        this.phase = 'walk_to_spider';
        this.setIdea('spider');
        this.startWalk(wild.x, wild.y, wild.z);
        return this.calmCam(0.26, 11.5, dtSec);
      }
      const { widthX, widthZ } = this.getDims();
      const flPos = this.findNearestBlock(me.x, me.z, (b) => b === needed, Math.max(widthX, widthZ));
      if (!flPos) {
        this.beginNextStory();
        return this.calmCam(0.28, 12.2, dtSec);
      }
      this.targetVoxel = flPos;
      this.setIdea('flower');
      this.startWalk(flPos.x + 0.5, flPos.y, flPos.z + 0.5);
      this.phase = 'walk_to_flower';
      return this.calmCam(0.26, 11.5, dtSec);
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
      return this.calmCam(0.26, 11.5, dtSec);
    }

    if (this.phase === 'walk_to_spider') {
      const ws = snap.worldSpiders.find((s) => s.id === this.targetSpiderId);
      if (!ws || this.isDaytimeSleepTime(snap)) {
        this.beginNextStory();
        return this.calmCam(0.28, 12.2, dtSec);
      }
      if (
        !this.walkTarget ||
        (this.subCooldown <= 0 && Math.hypot(ws.x - this.walkTarget.x, ws.z - this.walkTarget.z) > 2.0)
      ) {
        this.startWalk(ws.x, ws.y, ws.z);
        this.subCooldown = 2.2;
      }
      const d = Math.hypot(ws.x - me.x, ws.z - me.z);
      if (d <= 2.6 && this.targetFlower && (me.inventory[this.targetFlower] ?? 0) >= 1) {
        this.deps.sendCommand({ type: 'stopMove' });
        this.deps.sendCommand({ type: 'feedSpider', spiderId: ws.id, flower: this.targetFlower });
        this.phase = 'watch_lure';
        this.phaseTime = 0;
        this.setIdea(null);
      } else if (this.tickWalk(dtSec, 2.4) === 'stuck' || this.phaseTime > 28) {
        this.beginNextStory();
      }
      return this.calmCam(0.26, 11.0, dtSec);
    }

    if (this.phase === 'watch_lure') {
      if (myPet || this.phaseTime > 6.0) {
        this.phase = myPet ? 'stroll_setup' : 'done';
        this.phaseTime = 0;
      }
      return this.gazeCamera(me.yaw, 0.22, 8.8);
    }

    // All post-adoption friendship phases require an active pet spider
    if (
      !myPet &&
      (this.phase === 'stroll_setup' ||
        this.phase === 'stroll' ||
        this.phase === 'stroll_pause' ||
        this.phase === 'walk_away' ||
        this.phase === 'call_spider' ||
        this.phase === 'pet_spider' ||
        this.phase === 'wait_bouquet')
    ) {
      this.beginNextStory();
      return this.calmCam(0.28, 12.2, dtSec);
    }

    if (this.phase === 'stroll_setup') {
      const baseAngle = timeSec * 0.37;
      this.pendingWaypoints = [
        this.findScenicWaypoint(me.x, me.z, baseAngle, 10),
        this.findScenicWaypoint(me.x, me.z, baseAngle + 0.9, 13),
        this.findScenicWaypoint(me.x, me.z, baseAngle + 1.8, 10),
      ];
      this.deps.sendCommand({ type: 'setSpiderMode', mode: 'follow' });
      const first = this.pendingWaypoints.shift()!;
      this.startWalk(first.x, first.y, first.z);
      this.phase = 'stroll';
      this.phaseTime = 0;
      return this.calmCam(0.28, 12.2, dtSec);
    }

    if (this.phase === 'stroll') {
      const st = this.tickWalk(dtSec, 1.8);
      if (st === 'arrived' || st === 'stuck' || this.phaseTime > 10.5) {
        this.deps.sendCommand({ type: 'stopMove' });
        this.phase = 'stroll_pause';
        this.phaseTime = 0;
      }
      return this.calmCam(0.28, 12.2, dtSec);
    }

    if (this.phase === 'stroll_pause') {
      if (this.phaseTime > 2.6) {
        if (this.pendingWaypoints.length > 0) {
          const next = this.pendingWaypoints.shift()!;
          this.startWalk(next.x, next.y, next.z);
          this.phase = 'stroll';
          this.phaseTime = 0;
        } else {
          // Wait & Call mini-scene
          this.deps.sendCommand({ type: 'setSpiderMode', mode: 'stay' });
          const away = this.findScenicWaypoint(me.x, me.z, timeSec + 2.4, 9.0);
          this.startWalk(away.x, away.y, away.z);
          this.phase = 'walk_away';
          this.phaseTime = 0;
        }
      }
      return this.gazeCamera(me.yaw, 0.16, 10.6);
    }

    if (this.phase === 'walk_away') {
      const st = this.tickWalk(dtSec, 1.8);
      if (st === 'arrived' || st === 'stuck' || this.phaseTime > 7.5) {
        this.deps.sendCommand({ type: 'stopMove' });
        this.phase = 'call_spider';
        this.phaseTime = 0;
        this.setIdea('spider');
      }
      return this.calmCam(0.28, 12.2, dtSec);
    }

    if (this.phase === 'call_spider') {
      if (myPet) {
        this.faceToward(me, myPet.x, myPet.z);
      }
      if (this.phaseTime >= 1.5 && this.subCounter === 0) {
        this.subCounter = 1;
        this.deps.sendCommand({ type: 'callSpider' });
        this.deps.sendCommand({ type: 'setSpiderMode', mode: 'follow' });
      }
      if ((myPet && Math.hypot(myPet.x - me.x, myPet.z - me.z) <= 2.3 && this.phaseTime > 2.5) || this.phaseTime > 8.5) {
        this.phase = 'pet_spider';
        this.phaseTime = 0;
        this.subCounter = 0;
        this.subCooldown = 0.4;
        this.setIdea('pet');
      }
      return myPet ? this.gazeCamera(this.currentGazeYaw, 0.2, 10.2) : this.calmCam(0.26, 11.2, dtSec);
    }

    if (this.phase === 'pet_spider') {
      if (myPet) this.faceToward(me, myPet.x, myPet.z);
      if (this.subCounter < 3 && this.subCooldown <= 0) {
        this.deps.sendCommand({ type: 'petSpider' });
        this.subCounter++;
        this.subCooldown = 2.6;
      }
      if (this.subCounter >= 3 && this.phaseTime > 8.5) {
        this.setIdea('bouquet');
        this.phase = 'wait_bouquet';
        this.phaseTime = 0;
      }
      return this.gazeCamera(this.currentGazeYaw, 0.22, 9.0);
    }

    if (this.phase === 'wait_bouquet') {
      if (me.inWater) {
        if (!this.walkTarget) {
          const drySpot = this.findFlatMeadow(me.x, me.z, 1, 1);
          if (drySpot) {
            this.startWalk(drySpot.x + 0.5, drySpot.y, drySpot.z + 0.5);
          }
        } else {
          this.tickWalk(dtSec, 1.4);
        }
      }
      if ((me.inventory.flower_vase ?? 0) >= 1) {
        const spot = this.findFlatMeadow(me.x, me.z, 1, 2) ?? {
          x: Math.floor(me.x) + 1,
          y: Math.floor(me.y),
          z: Math.floor(me.z),
        };
        this.vaseVoxel = spot;
        this.startWalk(spot.x + 2.2, spot.y, spot.z + 0.5);
        this.phase = 'place_bouquet';
        this.phaseTime = 0;
      } else if (this.phaseTime > 28) {
        this.beginNextStory();
      }
      return this.calmCam(0.26, 11.4, dtSec);
    }

    if (this.phase === 'place_bouquet' && this.vaseVoxel) {
      const d = Math.hypot(this.vaseVoxel.x + 0.5 - me.x, this.vaseVoxel.z + 0.5 - me.z);
      if (d <= PLACE_RADIUS - 0.6) {
        this.deps.sendCommand({
          type: 'placeBlock',
          x: this.vaseVoxel.x,
          y: this.vaseVoxel.y,
          z: this.vaseVoxel.z,
          item: 'flower_vase',
        });
        this.deps.sendCommand({ type: 'stopMove' });
        this.phase = 'admire_bouquet';
        this.phaseTime = 0;
        this.subCounter = 0;
        this.setIdea('bouquet');
        return this.calmCam(0.22, 9.2, dtSec);
      }
      if (this.tickWalk(dtSec, 2.2) === 'stuck' || this.phaseTime > 7) {
        this.beginNextStory();
      }
      return this.calmCam(0.24, 10.6, dtSec);
    }

    if (this.phase === 'admire_bouquet' && this.vaseVoxel) {
      const yaw = this.faceToward(me, this.vaseVoxel.x + 0.5, this.vaseVoxel.z + 0.5);
      if (this.lockedGazeYaw === null) this.lockedGazeYaw = yaw;
      if (this.subCounter === 0 && myPet && Math.hypot(myPet.x - me.x, myPet.z - me.z) > 3.0) {
        this.subCounter = 1;
        this.deps.sendCommand({ type: 'callSpider' });
        this.deps.sendCommand({ type: 'setSpiderMode', mode: 'follow' });
      }
      if (this.phaseTime > 13.0) {
        this.beginNextStory();
      }
      const sway = Math.sin(this.phaseTime * 0.28) * 0.16;
      return this.gazeCamera(this.lockedGazeYaw, 0.18, 9.0, sway);
    }

    this.beginNextStory();
    return this.calmCam(0.28, 12.2, dtSec);
  }

  private stepBuildCabin(me: PlayerState, dtSec: number): DemoFrameResult {
    if (this.phase === 'start') {
      const bp = HOUSE_CATALOG[this.houseCatalogIdx % HOUSE_CATALOG.length];
      this.houseCatalogIdx++;
      this.activeBlueprint = bp;
      this.pendingBuildSpecs = orderBlueprintBottomUp(bp.blocks);
      this.midAdmireDone = false;
      this.treesChoppedThisStory = 0;

      if (hasAllBlueprintMaterials(bp, me.inventory)) {
        this.craftQueue = [];
        this.phase = 'choose_site';
        this.phaseTime = 0;
        return this.calmCam(0.26, 12.2, dtSec);
      }

      const need = computeBlueprintWoodNeed(bp, me.inventory);
      this.neededWoodTotal = need.targetWoodInventory;
      this.craftQueue = [];
      for (const [recipeId, count] of Object.entries(need.craftCounts) as [RecipeId, number][]) {
        for (let i = 0; i < count; i++) this.craftQueue.push(recipeId);
      }
      this.setIdea('wood');
      this.phase = (me.inventory.wood ?? 0) >= this.neededWoodTotal ? 'craft_parts' : 'gather_wood';
      this.phaseTime = 0;
      return this.calmCam(0.28, 12.2, dtSec);
    }

    if (this.phase === 'gather_wood') {
      const bp = this.activeBlueprint;
      if (!bp) {
        this.beginNextStory('explore_walk');
        return this.calmCam(0.28, 12.2, dtSec);
      }
      const need = computeBlueprintWoodNeed(bp, me.inventory);
      this.neededWoodTotal = need.targetWoodInventory;

      if ((me.inventory.wood ?? 0) >= this.neededWoodTotal) {
        this.craftQueue = [];
        for (const [recipeId, count] of Object.entries(need.craftCounts) as [RecipeId, number][]) {
          for (let i = 0; i < count; i++) this.craftQueue.push(recipeId);
        }
        this.phase = 'craft_parts';
        this.phaseTime = 0;
        return this.calmCam(0.26, 11.8, dtSec);
      }
      if (this.pendingMined.length === 0) {
        const { widthX, widthZ } = this.getDims();
        const trunk = this.findNearestBlock(
          me.x,
          me.z,
          (b) => b === 'tree_trunk',
          Math.max(widthX, widthZ)
        );
        if (!trunk) {
          // Never start a half-finished house if no wood remains in the world!
          this.beginNextStory('explore_walk');
          return this.calmCam(0.28, 12.2, dtSec);
        }
        this.treesChoppedThisStory++;
        for (let dy = 0; dy < 6; dy++) {
          if (this.deps.getBlock(trunk.x, trunk.y + dy, trunk.z) === 'tree_trunk') {
            this.pendingMined.push({ x: trunk.x, y: trunk.y + dy, z: trunk.z });
          }
        }
        this.choppedSpots.push({ x: trunk.x, y: trunk.y, z: trunk.z });
        this.startWalk(trunk.x + 1.8, trunk.y, trunk.z + 0.5);
        this.phaseTime = 0;
      }
      const next = this.pendingMined[0];
      const d = Math.hypot(next.x + 0.5 - me.x, next.z + 0.5 - me.z);
      if (d <= MINE_RADIUS - 0.3 && this.subCooldown <= 0) {
        this.faceToward(me, next.x + 0.5, next.z + 0.5);
        this.deps.sendCommand({ type: 'mineBlock', x: next.x, y: next.y, z: next.z });
        this.pendingMined.shift();
        this.subCooldown = 1.7; // Calm, unhurried chopping rhythm
        if (this.pendingMined.length === 0 && (me.inventory.sapling ?? 0) >= 1 && this.choppedSpots.length > 0) {
          const sp = this.choppedSpots[this.choppedSpots.length - 1];
          this.deps.sendCommand({ type: 'placeBlock', x: sp.x, y: sp.y, z: sp.z, item: 'sapling' });
          this.subCooldown = 2.0;
        }
      } else if (this.tickWalk(dtSec, 2.2) === 'stuck' || this.phaseTime > 18) {
        this.pendingMined = [];
      }
      return this.calmCam(0.28, 12.2, dtSec);
    }

    if (this.phase === 'craft_parts') {
      const bp = this.activeBlueprint;
      if (!bp) {
        this.beginNextStory('explore_walk');
        return this.calmCam(0.28, 12.2, dtSec);
      }

      if (this.craftQueue.length > 0) {
        if (this.subCooldown <= 0) {
          const rid = this.craftQueue.shift()!;
          this.deps.sendCommand({ type: 'craft', recipeId: rid });
          this.subCooldown = 0.85;
        }
        return this.calmCam(0.26, 11.4, dtSec);
      }

      // Strict gate: ONLY begin building once ALL required items are actually in inventory!
      if (!hasAllBlueprintMaterials(bp, me.inventory)) {
        const need = computeBlueprintWoodNeed(bp, me.inventory);
        this.neededWoodTotal = need.targetWoodInventory;
        if ((me.inventory.wood ?? 0) < this.neededWoodTotal) {
          this.setIdea('wood');
          this.phase = 'gather_wood';
          this.phaseTime = 0;
          return this.calmCam(0.28, 12.2, dtSec);
        }
        for (const [recipeId, count] of Object.entries(need.craftCounts) as [RecipeId, number][]) {
          for (let i = 0; i < count; i++) this.craftQueue.push(recipeId);
        }
        return this.calmCam(0.26, 11.4, dtSec);
      }

      this.phase = 'choose_site';
      this.phaseTime = 0;
      return this.calmCam(0.26, 12.2, dtSec);
    }

    if (this.phase === 'choose_site') {
      const bp = this.activeBlueprint;
      if (!bp) {
        this.beginNextStory('explore_walk');
        return this.calmCam(0.28, 12.2, dtSec);
      }
      const site = this.findFlatMeadow(me.x, me.z, bp.radius + 1, 6);
      if (!site) {
        this.beginNextStory('explore_walk');
        return this.calmCam(0.28, 12.2, dtSec);
      }
      this.activeSite = site;
      this.clearFlowersInArea(site.x, site.y, site.z, -bp.radius, bp.radius, -bp.radius, bp.radius);
      this.setIdea('house');
      this.startWalk(site.x, site.y, site.z + bp.radius + 1.4);
      this.phase = 'build_walls';
      this.phaseTime = 0;
      return this.calmCam(0.28, 13.0, dtSec);
    }

    if (this.phase === 'build_walls' && this.activeSite && this.activeBlueprint) {
      if (this.pendingBuildSpecs.length === 0) {
        this.buildStoriesCompleted++;
        const ax = this.activeSite.x + this.activeBlueprint.admireOffset.dx;
        const az = this.activeSite.z + this.activeBlueprint.admireOffset.dz;
        this.startWalk(ax, this.activeSite.y, az);
        this.phase = 'admire_house';
        this.phaseTime = 0;
        return this.calmCam(0.24, 13.8, dtSec);
      }

      const spec = this.pendingBuildSpecs[0];
      // Mid-build pause right after finishing walls (dy <= 1), before starting the roof (dy >= 2)!
      if (!this.midAdmireDone && spec.dy >= 2) {
        this.midAdmireDone = true;
        const ax = this.activeSite.x + this.activeBlueprint.admireOffset.dx * 0.9;
        const az = this.activeSite.z + this.activeBlueprint.admireOffset.dz * 0.9;
        this.startWalk(ax, this.activeSite.y, az);
        this.phase = 'mid_admire';
        this.phaseTime = 0;
        return this.calmCam(0.24, 13.2, dtSec);
      }

      const tx = this.activeSite.x + spec.dx;
      const ty = this.activeSite.y + spec.dy;
      const tz = this.activeSite.z + spec.dz;
      const d = Math.hypot(tx + 0.5 - me.x, ty + 0.5 - (me.y + 0.6), tz + 0.5 - me.z);

      if ((me.inventory[spec.item] ?? 0) < 1) {
        const need = computeBlueprintWoodNeed(this.activeBlueprint, me.inventory);
        this.neededWoodTotal = need.targetWoodInventory;
        this.phase = (me.inventory.wood ?? 0) >= this.neededWoodTotal ? 'craft_parts' : 'gather_wood';
        this.phaseTime = 0;
        return this.calmCam(0.28, 12.2, dtSec);
      }

      if (d <= PLACE_RADIUS - 0.35 && this.subCooldown <= 0) {
        this.faceToward(me, tx + 0.5, tz + 0.5);
        this.pendingBuildSpecs.shift();
        this.deps.sendCommand({
          type: 'placeBlock',
          x: tx,
          y: ty,
          z: tz,
          item: spec.item,
          rotation: spec.rotation,
        });
        this.recordBuilt(tx, ty, tz);
        if (spec.item === 'wood_door') this.recordBuilt(tx, ty + 1, tz);
        this.subCooldown = 1.85; // Calm, watchable bottom-to-top building tempo
        this.phaseTime = 0;
      } else if (!this.walkTarget) {
        // Walk to a clear exterior spot pushed outward along the nearest facade normal
        const r = this.activeBlueprint.radius;
        const clampedDx = Math.max(-r, Math.min(r, spec.dx));
        const clampedDz = Math.max(-r, Math.min(r, spec.dz));
        const pushX = Math.abs(spec.dx) >= Math.abs(spec.dz) ? (spec.dx >= 0 ? 1.4 : -1.4) : 0;
        const pushZ = Math.abs(spec.dz) > Math.abs(spec.dx) ? (spec.dz >= 0 ? 1.4 : -1.4) : 0;
        const wx = this.activeSite.x + clampedDx + pushX;
        const wz = this.activeSite.z + clampedDz + pushZ;
        this.startWalk(wx, this.activeSite.y, wz);
      } else if (this.tickWalk(dtSec, 1.5) === 'stuck' || this.phaseTime > 12) {
        this.pendingBuildSpecs.shift();
        this.phaseTime = 0;
      }
      return this.calmCam(0.28, 13.8, dtSec);
    }

    if (this.phase === 'mid_admire' && this.activeSite) {
      this.tickWalk(dtSec, 1.8);
      const yaw = this.faceToward(me, this.activeSite.x + 0.5, this.activeSite.z + 0.5);
      if (this.lockedGazeYaw === null) this.lockedGazeYaw = yaw;
      if (this.phaseTime >= 7.5) {
        this.lockedGazeYaw = null;
        this.phase = 'build_walls';
        this.phaseTime = 0;
      }
      const sway = Math.sin(this.phaseTime * 0.35) * 0.2;
      return this.gazeCamera(this.lockedGazeYaw ?? yaw, 0.16, 12.8, sway);
    }

    if (this.phase === 'admire_house' && this.activeSite) {
      this.tickWalk(dtSec, 1.8);
      const yaw = this.faceToward(me, this.activeSite.x + 0.5, this.activeSite.z + 0.5);
      if (this.lockedGazeYaw === null) this.lockedGazeYaw = yaw;
      // Optional bright paint accents after a long calm admiration!
      if (this.phaseTime >= 15.0) {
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
            this.subCooldown = 1.6;
            return this.gazeCamera(this.lockedGazeYaw, 0.16, 13.4, 0.12);
          }
        }
        this.beginNextStory();
      }
      const sway = Math.sin(this.phaseTime * 0.26) * 0.26;
      return this.gazeCamera(this.lockedGazeYaw, 0.14, 13.8, sway);
    }

    this.beginNextStory();
    return this.calmCam(0.28, 12.2, dtSec);
  }

  private stepFountain(me: PlayerState, dtSec: number): DemoFrameResult {
    if (this.phase === 'start') {
      if ((me.inventory.water ?? 0) < 1) {
        this.beginEnsureSpiderItem('fountain', 'water', 'choose_site');
        return this.calmCam(0.26, 11.8, dtSec);
      }
      this.phase = 'choose_site';
      this.phaseTime = 0;
    }

    if (this.phase === 'choose_site') {
      const spot = this.findFlatMeadow(me.x, me.z, 3, 5);
      if (!spot) {
        this.beginNextStory();
        return this.calmCam(0.28, 12.2, dtSec);
      }
      this.fountainCenter = spot;
      // Excavate a neat 3×3 basin at sy - 1 FIRST!
      this.digQueue = [];
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          this.digQueue.push({ x: spot.x + dx, y: spot.y - 1, z: spot.z + dz });
        }
      }
      // Plus a charming 4-block canal extending out from the basin edge!
      this.canalTargets = [
        { x: spot.x + 2, y: spot.y - 1, z: spot.z },
        { x: spot.x + 3, y: spot.y - 1, z: spot.z },
        { x: spot.x + 4, y: spot.y - 1, z: spot.z },
        { x: spot.x + 4, y: spot.y - 1, z: spot.z + 1 },
      ];
      this.clearFlowersInArea(spot.x, spot.y, spot.z, -2, 4, -2, 2);
      this.startWalk(spot.x, spot.y, spot.z + 2.6);
      this.phase = 'excavate';
      this.phaseTime = 0;
      return this.calmCam(0.32, 12.6, dtSec);
    }

    if (this.phase === 'excavate' && this.fountainCenter) {
      if (this.digQueue.length === 0) {
        this.digQueue = [...this.canalTargets];
        this.canalTargets = [];
        if (this.digQueue.length > 0) {
          this.startWalk(this.fountainCenter.x + 2.8, this.fountainCenter.y, this.fountainCenter.z + 2.2);
          return this.calmCam(0.32, 13.0, dtSec);
        }
        this.phase = 'place_fountain';
        this.phaseTime = 0;
        return this.calmCam(0.3, 12.6, dtSec);
      }
      const next = this.digQueue[0];
      const d = Math.hypot(next.x + 0.5 - me.x, next.z + 0.5 - me.z);
      if (d <= MINE_RADIUS - 0.3 && this.subCooldown <= 0) {
        this.faceToward(me, next.x + 0.5, next.z + 0.5);
        this.digQueue.shift();
        const b = this.deps.getBlock(next.x, next.y, next.z);
        if (b === 'grass' || b === 'dirt' || b === 'sand') {
          this.deps.sendCommand({ type: 'mineBlock', x: next.x, y: next.y, z: next.z });
          this.subCooldown = 1.75; // Unhurried excavation rhythm
        }
      } else if (this.tickWalk(dtSec, 2.0) === 'stuck' || this.phaseTime > 12) {
        this.digQueue.shift();
        this.phaseTime = 0;
      }
      return this.calmCam(0.32, 12.8, dtSec);
    }

    if (this.phase === 'place_fountain' && this.fountainCenter) {
      const fc = this.fountainCenter;
      const d = Math.hypot(fc.x + 0.5 - me.x, fc.z + 0.5 - me.z);
      if (d <= PLACE_RADIUS - 0.5) {
        this.deps.sendCommand({
          type: 'placeBlock',
          x: fc.x,
          y: fc.y,
          z: fc.z,
          item: 'water',
        });
        this.recordBuilt(fc.x, fc.y, fc.z);
        this.buildStoriesCompleted++;
        this.startWalk(fc.x + 0.5, fc.y + 1, fc.z + 3.8);
        this.phase = 'admire_fountain';
        this.phaseTime = 0;
        this.subCounter = 0;
        this.subCooldown = 1.6;
        return this.calmCam(0.28, 12.2, dtSec);
      }
      if (!this.walkTarget) {
        this.startWalk(fc.x, fc.y + 1, fc.z + 2.4);
      }
      if (this.tickWalk(dtSec, 2.2) === 'stuck') this.beginNextStory();
      return this.calmCam(0.28, 12.4, dtSec);
    }

    if (this.phase === 'admire_fountain' && this.fountainCenter) {
      const fc = this.fountainCenter;
      const yaw = this.faceToward(me, fc.x + 0.5, fc.z + 0.5);
      if (this.lockedGazeYaw === null) this.lockedGazeYaw = yaw;
      if (this.subCounter === 0 && this.subCooldown <= 0) {
        this.deps.sendCommand({
          type: 'interact',
          x: fc.x + 0.5,
          y: fc.y,
          z: fc.z + 0.5,
          targetType: 'block',
        });
        this.subCounter = 1;
      }
      if (this.phaseTime >= 13.0) {
        this.startWalk(fc.x + 3.2, fc.y + 1, fc.z + 0.5);
        this.phase = 'wade_canal';
        this.phaseTime = 0;
      }
      const sway = Math.sin(this.phaseTime * 0.28) * 0.18;
      return this.gazeCamera(this.lockedGazeYaw, 0.22, 11.6, sway);
    }

    if (this.phase === 'wade_canal') {
      if (this.tickWalk(dtSec, 1.5) === 'arrived' || this.phaseTime > 5.0) {
        this.beginNextStory();
      }
      return this.calmCam(0.28, 11.8, dtSec);
    }

    this.beginNextStory();
    return this.calmCam(0.28, 12.2, dtSec);
  }

  private stepTrampoline(me: PlayerState, dtSec: number): DemoFrameResult {
    if (this.phase === 'start') {
      const existing = this.findNearestBlock(me.x, me.z, (b) => b === 'web_trampoline', 20);
      if (existing) {
        this.targetVoxel = existing;
        this.startWalk(existing.x + 0.8, existing.y + 0.2, existing.z + 0.8);
        this.phase = 'walk_tramp';
        this.phaseTime = 0;
        return this.calmCam(0.28, 13.5, dtSec);
      }
      if ((me.inventory.web_trampoline ?? 0) < 1) {
        this.beginEnsureSpiderItem('trampoline', 'web_trampoline', 'choose_site');
        return this.calmCam(0.26, 11.8, dtSec);
      }
      this.phase = 'choose_site';
      this.phaseTime = 0;
    }

    if (this.phase === 'choose_site') {
      const spot = this.findFlatMeadow(me.x, me.z, 2, 4);
      if (!spot) {
        this.beginNextStory();
        return this.calmCam(0.28, 12.2, dtSec);
      }
      this.targetVoxel = spot;
      this.clearFlowersInArea(spot.x, spot.y, spot.z, 0, 1, 0, 1);
      this.startWalk(spot.x + 2.5, spot.y, spot.z + 0.5);
      this.phase = 'place_tramp';
      this.phaseTime = 0;
      return this.calmCam(0.28, 12.4, dtSec);
    }

    if (this.phase === 'place_tramp' && this.targetVoxel) {
      const d = Math.hypot(this.targetVoxel.x + 0.5 - me.x, this.targetVoxel.z + 0.5 - me.z);
      if (d <= PLACE_RADIUS - 0.5) {
        this.deps.sendCommand({
          type: 'placeBlock',
          x: this.targetVoxel.x,
          y: this.targetVoxel.y,
          z: this.targetVoxel.z,
          item: 'web_trampoline',
        });
        this.recordBuilt(this.targetVoxel.x, this.targetVoxel.y, this.targetVoxel.z);
        this.buildStoriesCompleted++;
        // True center of the 2×2 trampoline placed at (x, z) is (x + 1.0, z + 1.0)!
        this.startWalk(this.targetVoxel.x + 1.0, this.targetVoxel.y, this.targetVoxel.z + 1.0);
        this.phase = 'walk_tramp';
        this.phaseTime = 0;
        return this.calmCam(0.28, 13.5, dtSec);
      }
      if (this.tickWalk(dtSec, 2.2) === 'stuck') this.beginNextStory();
      return this.calmCam(0.28, 12.4, dtSec);
    }

    if (this.phase === 'walk_tramp') {
      if (me.onTrampolineJump) {
        this.phase = 'bounce_tricks';
        this.phaseTime = 0;
        this.subCounter = 0;
        this.subCooldown = 0.8;
      } else if (this.tickWalk(dtSec, 0.8) === 'stuck' || this.phaseTime > 9) {
        this.beginNextStory();
      }
      return this.calmCam(0.26, 14.5, dtSec);
    }

    if (this.phase === 'bounce_tricks') {
      const tricks: ('frontflip' | 'star' | 'spin')[] = ['frontflip', 'star', 'spin'];
      if (this.subCounter < tricks.length && this.subCooldown <= 0) {
        this.deps.sendCommand({ type: 'performAirTrick', trick: tricks[this.subCounter] });
        this.subCounter++;
        this.subCooldown = 2.2;
      } else if (this.subCounter >= tricks.length && this.subCooldown <= 0) {
        this.deps.sendCommand({ type: 'performAirTrick', trick: 'exit', dirX: 1, dirZ: 0 });
        this.phase = 'admire_tramp';
        this.phaseTime = 0;
      }
      return this.calmCam(0.26, 15.8, dtSec);
    }

    if (this.phase === 'admire_tramp' && this.targetVoxel) {
      const yaw = this.faceToward(me, this.targetVoxel.x + 1.0, this.targetVoxel.z + 1.0);
      if (this.phaseTime >= 3.5) {
        this.beginNextStory();
      }
      return this.gazeCamera(yaw, 0.2, 11.4);
    }

    this.beginNextStory();
    return this.calmCam(0.28, 12.2, dtSec);
  }

  private stepBalloon(snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult {
    if (this.phase === 'start') {
      const nearby = snap.balloons.find((b) => !b.riderId && Math.hypot(b.x - me.x, b.z - me.z) <= 20);
      if (nearby) {
        this.activeBalloonId = nearby.id;
        this.startWalk(nearby.x, nearby.anchorY, nearby.z);
        this.phase = 'walk_balloon';
        this.phaseTime = 0;
        return this.calmCam(0.26, 12.6, dtSec);
      }
      if ((me.inventory.silk_balloon ?? 0) < 1) {
        this.beginEnsureSpiderItem('balloon', 'silk_balloon', 'choose_site');
        return this.calmCam(0.26, 11.8, dtSec);
      }
      this.phase = 'choose_site';
      this.phaseTime = 0;
    }

    if (this.phase === 'choose_site') {
      const spot = this.findFlatMeadow(me.x, me.z, 1, 3);
      if (!spot) {
        this.beginNextStory();
        return this.calmCam(0.28, 12.2, dtSec);
      }
      this.targetVoxel = spot;
      this.startWalk(spot.x + 1.8, spot.y, spot.z + 0.5);
      this.phase = 'place_balloon';
      this.phaseTime = 0;
      return this.calmCam(0.28, 12.4, dtSec);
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
        return this.calmCam(0.26, 12.2, dtSec);
      }
      if (this.tickWalk(dtSec, 2.2) === 'stuck') this.beginNextStory();
      return this.calmCam(0.26, 12.2, dtSec);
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
      return this.calmCam(0.26, 12.2, dtSec);
    }

    if (this.phase === 'walk_balloon') {
      const b = snap.balloons.find((bl) => bl.id === this.activeBalloonId);
      if (!b) {
        this.beginNextStory();
        return this.calmCam(0.26, 12.2, dtSec);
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
        return this.calmCam(0.18, 13.8, dtSec);
      }
      if (this.tickWalk(dtSec, 2.2) === 'stuck') this.beginNextStory();
      return this.calmCam(0.26, 12.2, dtSec);
    }

    if (this.phase === 'fly_up') {
      this.deps.sendCommand({ type: 'move3d', dx: 0, dy: 1, dz: 0 });
      if (this.phaseTime > 4.5) {
        this.phase = 'fly_panorama';
        this.phaseTime = 0;
      }
      return this.calmCam(0.14, 14.5, dtSec);
    }

    if (this.phase === 'fly_panorama') {
      const hasFan = (me.inventory.silk_fan ?? 0) >= 1;
      this.deps.sendCommand({
        type: 'move3d',
        dx: hasFan ? 0.45 : 0,
        dy: 0,
        dz: hasFan ? 0.35 : 0,
      });
      if (this.phaseTime > 14.0) {
        this.phase = 'fly_down';
        this.phaseTime = 0;
      }
      return this.calmCam(0.1, 15.6, dtSec);
    }

    if (this.phase === 'fly_down') {
      this.deps.sendCommand({ type: 'move3d', dx: 0, dy: -1, dz: 0 });
      if (!me.ridingBalloonId || this.phaseTime > 5.5) {
        this.deps.sendCommand({ type: 'dismountBalloon' });
        this.deps.sendCommand({ type: 'move3d', dx: 0, dy: 0, dz: 0 });
        this.beginNextStory();
      }
      return this.calmCam(0.2, 13.8, dtSec);
    }

    this.beginNextStory();
    return this.calmCam(0.28, 12.2, dtSec);
  }

  private stepCleanup(me: PlayerState, dtSec: number): DemoFrameResult {
    if (this.phase === 'start') {
      const placed = this.vaseVoxel ?? this.findNearestBlock(me.x, me.z, (b) => b === 'flower_vase', 26);
      if (placed && this.deps.getBlock(placed.x, placed.y, placed.z) === 'flower_vase') {
        this.vaseVoxel = placed;
        this.setIdea('bouquet');
        this.startWalk(placed.x + 1.8, placed.y, placed.z + 0.5);
        this.phase = 'summon_spiders';
        this.phaseTime = 0;
        return this.calmCam(0.26, 12.6, dtSec);
      }
      if ((me.inventory.flower_vase ?? 0) >= 1) {
        const spot = this.findFlatMeadow(me.x, me.z, 1, 2);
        if (spot) {
          this.vaseVoxel = spot;
          this.deps.sendCommand({ type: 'placeBlock', x: spot.x, y: spot.y, z: spot.z, item: 'flower_vase' });
          this.phase = 'summon_spiders';
          this.phaseTime = 0;
          return this.calmCam(0.26, 12.6, dtSec);
        }
      }
      this.deps.sendCommand({ type: 'spiderCleanup', targets: [...this.builtVoxels] });
      this.phase = 'watch_cleanup';
      this.phaseTime = 0;
      return this.calmCam(0.3, 14.2, dtSec);
    }

    if (this.phase === 'summon_spiders' && this.vaseVoxel) {
      const d = Math.hypot(this.vaseVoxel.x + 0.5 - me.x, this.vaseVoxel.z + 0.5 - me.z);
      if (d <= PLACE_RADIUS - 0.3 || this.tickWalk(dtSec, 2.2) === 'stuck' || this.phaseTime > 7) {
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
      return this.calmCam(0.26, 12.8, dtSec);
    }

    if (this.phase === 'gather_pause') {
      if (this.phaseTime >= 5.0) {
        this.deps.sendCommand({ type: 'spiderCleanup', targets: [...this.builtVoxels] });
        this.phase = 'watch_cleanup';
        this.phaseTime = 0;
        this.subCooldown = 1.2;
      }
      return this.calmCam(0.28, 13.8, dtSec);
    }

    if (this.phase === 'watch_cleanup') {
      this.builtVoxels = this.builtVoxels.filter((v) => this.deps.getBlock(v.x, v.y, v.z) !== 'air');
      if (this.builtVoxels.length > 0 && this.subCooldown <= 0) {
        const tgt = this.builtVoxels[0];
        if (Math.hypot(tgt.x + 0.5 - me.x, tgt.z + 0.5 - me.z) <= MINE_RADIUS - 0.2) {
          this.faceToward(me, tgt.x + 0.5, tgt.z + 0.5);
          this.deps.sendCommand({ type: 'mineBlock', x: tgt.x, y: tgt.y, z: tgt.z });
          this.subCooldown = 1.4;
        } else if (!this.walkTarget) {
          this.startWalk(tgt.x + 1.8, tgt.y, tgt.z + 0.5);
        }
        this.tickWalk(dtSec, 2.2);
      }
      if (this.builtVoxels.length === 0 || this.phaseTime > 26) {
        if ((me.inventory.sapling ?? 0) >= 1 && this.choppedSpots.length > 0) {
          const sp = this.choppedSpots.shift()!;
          this.deps.sendCommand({ type: 'placeBlock', x: sp.x, y: sp.y, z: sp.z, item: 'sapling' });
        }
        this.builtVoxels = [];
        this.buildStoriesCompleted = 0;
        this.beginNextStory();
      }
      return this.calmCam(0.3, 14.5, dtSec);
    }

    this.beginNextStory();
    return this.calmCam(0.28, 12.2, dtSec);
  }

  private stepGetLamp(snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult {
    const myPet = me.personalSpiderId
      ? snap.personalSpiders.find((s) => s.id === me.personalSpiderId) ?? null
      : null;

    if (this.phase === 'start') {
      this.tunnelLampCountBefore = me.inventory.firefly_lamp ?? 0;
      this.tunnelWaitSec = 0;
      if (myPet?.role === 'firefly_lamp') {
        this.setIdea('lamp');
        if (myPet.workState === 'idle') {
          this.deps.sendCommand({ type: 'commandSpiderWork' });
        }
        this.phase = 'wait_lamp';
        this.phaseTime = 0;
        return this.calmCam(0.22, 10.6, dtSec);
      }
      const glowWild = snap.worldSpiders.find((s) => s.nocturnal && s.role === 'firefly_lamp');
      if (!glowWild) {
        this.beginNextStory();
        return this.calmCam(0.28, 12.2, dtSec);
      }
      if (myPet) {
        this.deps.sendCommand({ type: 'releaseSpider' });
      }
      this.targetSpiderId = glowWild.id;
      this.setIdea('lamp');
      if ((me.inventory.glow_mushroom ?? 0) >= 1) {
        this.startWalk(glowWild.x, glowWild.y, glowWild.z);
        this.phase = 'walk_glow_spider';
        this.phaseTime = 0;
        this.subCooldown = 2.2;
        return this.calmCam(0.24, 11.2, dtSec);
      }
      const { widthX, widthZ } = this.getDims();
      const mush = this.findNearestBlock(
        me.x,
        me.z,
        (b) => b === 'glow_mushroom',
        Math.max(widthX, widthZ)
      );
      if (!mush) {
        this.beginNextStory();
        return this.calmCam(0.28, 12.2, dtSec);
      }
      this.targetVoxel = mush;
      this.startWalk(mush.x + 0.5, mush.y, mush.z + 0.5);
      this.phase = 'walk_mushroom';
      this.phaseTime = 0;
      return this.calmCam(0.24, 11.2, dtSec);
    }

    if (this.phase === 'walk_mushroom') {
      const st = this.tickWalk(dtSec, 2.2);
      if (st === 'arrived' && this.targetVoxel) {
        this.deps.sendCommand({
          type: 'mineBlock',
          x: this.targetVoxel.x,
          y: this.targetVoxel.y,
          z: this.targetVoxel.z,
        });
        this.phase = 'walk_glow_spider';
        this.phaseTime = 0;
        this.walkTarget = null;
        this.subCooldown = 0;
      } else if (st === 'stuck' || this.phaseTime > 24) {
        this.beginNextStory();
      }
      return this.calmCam(0.24, 11.2, dtSec);
    }

    if (this.phase === 'walk_glow_spider') {
      const ws = snap.worldSpiders.find((s) => s.id === this.targetSpiderId);
      if (!ws) {
        this.beginNextStory();
        return this.calmCam(0.28, 12.2, dtSec);
      }
      if (
        !this.walkTarget ||
        (this.subCooldown <= 0 && Math.hypot(ws.x - this.walkTarget.x, ws.z - this.walkTarget.z) > 2.0)
      ) {
        this.startWalk(ws.x, ws.y, ws.z);
        this.subCooldown = 2.2;
      }
      const d = Math.hypot(ws.x - me.x, ws.z - me.z);
      if (d <= 2.8 && (me.inventory.glow_mushroom ?? 0) >= 1) {
        if (me.personalSpiderId) {
          this.deps.sendCommand({ type: 'stopMove' });
          this.deps.sendCommand({ type: 'releaseSpider' });
          return this.calmCam(0.24, 10.6, dtSec);
        }
        this.deps.sendCommand({ type: 'stopMove' });
        this.deps.sendCommand({
          type: 'feedSpider',
          spiderId: ws.id,
          flower: 'glow_mushroom',
        });
        this.phase = 'watch_glow_lure';
        this.phaseTime = 0;
      } else if (this.tickWalk(dtSec, 2.4) === 'stuck' || this.phaseTime > 28) {
        this.beginNextStory();
      }
      return this.calmCam(0.24, 10.8, dtSec);
    }

    if (this.phase === 'watch_glow_lure') {
      if (myPet?.role === 'firefly_lamp') {
        this.deps.sendCommand({ type: 'commandSpiderWork' });
        this.phase = 'wait_lamp';
        this.phaseTime = 0;
        this.tunnelWaitSec = 0;
      } else if (this.phaseTime > 6.0) {
        this.beginNextStory();
      }
      return this.gazeCamera(me.yaw, 0.2, 8.8);
    }

    if (this.phase === 'wait_lamp') {
      if ((me.inventory.firefly_lamp ?? 0) > this.tunnelLampCountBefore) {
        this.phase = 'admire_lamp';
        this.phaseTime = 0;
        this.setIdea('lamp');
        return this.calmCam(0.2, 9.6, dtSec);
      }
      if (!myPet || myPet.role !== 'firefly_lamp') {
        this.beginNextStory();
        return this.calmCam(0.28, 12.2, dtSec);
      }
      this.faceToward(me, myPet.x, myPet.z);
      if (myPet.workState === 'idle') {
        this.deps.sendCommand({ type: 'commandSpiderWork' });
        this.tunnelWaitSec += dtSec;
        if (this.tunnelWaitSec > 18) {
          this.beginNextStory();
        }
      }
      return this.gazeCamera(this.currentGazeYaw, 0.2, 10.2);
    }

    if (this.phase === 'admire_lamp') {
      if (this.phaseTime >= 4.0) {
        this.setIdea(null);
        this.beginNextStory();
      }
      return this.calmCam(0.18, 9.4, dtSec);
    }

    this.beginNextStory();
    return this.calmCam(0.28, 12.2, dtSec);
  }

  private findTunnelShaftSite(px: number, pz: number): IntVec3 | null {
    const { widthX, widthZ } = this.getDims();
    const candidate = this.findFlatMeadow(px, pz, 2, 6);
    if (candidate) {
      let dry = true;
      for (let dx = -3; dx <= 3 && dry; dx++) {
        for (let dz = -3; dz <= 3; dz++) {
          if (
            isWaterBlock(this.deps.getBlock(candidate.x + dx, candidate.y - 1, candidate.z + dz)) ||
            isWaterBlock(this.deps.getBlock(candidate.x + dx, candidate.y, candidate.z + dz))
          ) {
            dry = false;
            break;
          }
        }
      }
      if (
        dry &&
        candidate.x >= 9 &&
        candidate.x < widthX - 9 &&
        candidate.z >= 9 &&
        candidate.z < widthZ - 9
      ) {
        return candidate;
      }
    }
    return null;
  }

  private planNextTunnelBranch(): boolean {
    const shaft = this.tunnelShaft;
    if (!shaft) return false;
    const { widthX, widthZ } = this.getDims();
    const inTunnelBounds = (x: number, z: number) =>
      x >= 4 && x < widthX - 4 && z >= 4 && z < widthZ - 4;

    const queue: { x: number; z: number }[] = [];

    if (this.tunnelBranches.length === 0) {
      const dirs: [number, number][] = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      const chosen =
        dirs.find(([dx, dz]) => inTunnelBounds(shaft.x + dx * 6, shaft.z + dz * 6)) ?? [1, 0];
      const [dx, dz] = chosen;
      const pdx = -dz;
      const pdz = dx;

      for (let i = 1; i <= 5; i++) {
        const cx = shaft.x + dx * i;
        const cz = shaft.z + dz * i;
        if (inTunnelBounds(cx, cz)) queue.push({ x: cx, z: cz });
      }
      const forkX = shaft.x + dx * 3;
      const forkZ = shaft.z + dz * 3;
      const sideSign = inTunnelBounds(forkX + pdx * 4, forkZ + pdz * 4) ? 1 : -1;
      for (let j = 1; j <= 3; j++) {
        const bx = forkX + pdx * sideSign * j;
        const bz = forkZ + pdz * sideSign * j;
        if (inTunnelBounds(bx, bz)) queue.push({ x: bx, z: bz });
      }
      this.tunnelBranches.push({ x: shaft.x, z: shaft.z, dx, dz, length: 5 });
      this.tunnelBranches.push({
        x: forkX,
        z: forkZ,
        dx: pdx * sideSign,
        dz: pdz * sideSign,
        length: 3,
      });
    } else {
      const anchor = this.tunnelBranches[this.tunnelBranches.length - 1];
      const baseDirs: [number, number][] = [
        [-anchor.dz, anchor.dx],
        [anchor.dz, -anchor.dx],
        [anchor.dx, anchor.dz],
      ];
      const startX = anchor.x + anchor.dx * Math.max(1, anchor.length);
      const startZ = anchor.z + anchor.dz * Math.max(1, anchor.length);
      const pick = baseDirs.find(([dx, dz]) => inTunnelBounds(startX + dx * 4, startZ + dz * 4));
      if (!pick) return false;
      const [dx, dz] = pick;
      for (let i = 1; i <= 4; i++) {
        const cx = startX + dx * i;
        const cz = startZ + dz * i;
        if (inTunnelBounds(cx, cz)) queue.push({ x: cx, z: cz });
      }
      this.tunnelBranches.push({ x: startX, z: startZ, dx, dz, length: 4 });
    }

    if (queue.length === 0) return false;
    this.tunnelDigQueue = queue;
    const end = queue[queue.length - 1];
    this.tunnelLampSpot = { x: end.x, y: 1, z: end.z };
    return true;
  }

  private stepDigTunnel(me: PlayerState, dtSec: number): DemoFrameResult {
    if (this.phase === 'start') {
      if ((me.inventory.firefly_lamp ?? 0) < 1) {
        this.beginNextStory();
        return this.calmCam(0.28, 12.2, dtSec);
      }
      this.setIdea('tunnel');
      if (this.tunnelShaft) {
        this.startWalk(this.tunnelShaft.x + 0.5, this.tunnelShaft.surfaceY, this.tunnelShaft.z + 0.5);
        this.phase = 'descend_existing_shaft';
        this.phaseTime = 0;
        return this.calmCam(0.26, 11.4, dtSec);
      }
      const spot = this.findTunnelShaftSite(me.x, me.z);
      if (!spot) {
        this.beginNextStory();
        return this.calmCam(0.28, 12.2, dtSec);
      }
      this.tunnelShaft = { x: spot.x, z: spot.z, surfaceY: spot.y };
      const needClimb = Math.max(4, spot.y);
      const hasLadders = (me.inventory.ladder ?? 0) >= needClimb;
      const hasRopes = (me.inventory.rope ?? 0) >= needClimb;
      if (!hasLadders && !hasRopes) {
        const missing = Math.max(0, needClimb - (me.inventory.ladder ?? 0));
        this.tunnelNeedLadders = needClimb;
        this.tunnelWoodNeeded = Math.ceil(missing / 2) * 2;
        this.setIdea('wood');
        this.phase = (me.inventory.wood ?? 0) >= this.tunnelWoodNeeded ? 'craft_ladders' : 'gather_ladder_wood';
        this.phaseTime = 0;
        return this.calmCam(0.26, 11.6, dtSec);
      }
      this.startWalk(spot.x + 0.5, spot.y, spot.z + 0.5);
      this.phase = 'walk_to_shaft';
      this.phaseTime = 0;
      return this.calmCam(0.26, 11.6, dtSec);
    }

    if (this.phase === 'gather_ladder_wood') {
      if ((me.inventory.wood ?? 0) >= this.tunnelWoodNeeded) {
        this.phase = 'craft_ladders';
        this.phaseTime = 0;
        return this.calmCam(0.26, 11.2, dtSec);
      }
      if (this.pendingMined.length === 0) {
        const { widthX, widthZ } = this.getDims();
        const trunk = this.findNearestBlock(
          me.x,
          me.z,
          (b) => b === 'tree_trunk',
          Math.max(widthX, widthZ)
        );
        if (!trunk) {
          this.beginNextStory();
          return this.calmCam(0.28, 12.2, dtSec);
        }
        for (let dy = 0; dy < 6; dy++) {
          if (this.deps.getBlock(trunk.x, trunk.y + dy, trunk.z) === 'tree_trunk') {
            this.pendingMined.push({ x: trunk.x, y: trunk.y + dy, z: trunk.z });
          }
        }
        this.choppedSpots.push({ x: trunk.x, y: trunk.y, z: trunk.z });
        this.startWalk(trunk.x + 1.8, trunk.y, trunk.z + 0.5);
        this.phaseTime = 0;
      }
      const next = this.pendingMined[0];
      const d = Math.hypot(next.x + 0.5 - me.x, next.z + 0.5 - me.z);
      if (d <= MINE_RADIUS - 0.3 && this.subCooldown <= 0) {
        this.faceToward(me, next.x + 0.5, next.z + 0.5);
        this.deps.sendCommand({ type: 'mineBlock', x: next.x, y: next.y, z: next.z });
        this.pendingMined.shift();
        this.subCooldown = 1.4;
        if (this.pendingMined.length === 0 && (me.inventory.sapling ?? 0) >= 1 && this.choppedSpots.length > 0) {
          const sp = this.choppedSpots[this.choppedSpots.length - 1];
          this.deps.sendCommand({ type: 'placeBlock', x: sp.x, y: sp.y, z: sp.z, item: 'sapling' });
        }
      } else if (this.tickWalk(dtSec, 2.2) === 'stuck' || this.phaseTime > 20) {
        this.pendingMined = [];
      }
      return this.calmCam(0.28, 12.0, dtSec);
    }

    if (this.phase === 'craft_ladders') {
      if ((me.inventory.ladder ?? 0) >= this.tunnelNeedLadders) {
        this.setIdea('tunnel');
        if (this.tunnelShaft) {
          this.startWalk(
            this.tunnelShaft.x + 0.5,
            this.tunnelShaft.surfaceY,
            this.tunnelShaft.z + 0.5
          );
          this.phase = 'walk_to_shaft';
          this.phaseTime = 0;
        } else {
          this.beginNextStory();
        }
        return this.calmCam(0.26, 11.4, dtSec);
      }
      if ((me.inventory.wood ?? 0) < 2) {
        this.phase = 'gather_ladder_wood';
        this.phaseTime = 0;
        return this.calmCam(0.26, 11.4, dtSec);
      }
      if (this.subCooldown <= 0) {
        this.deps.sendCommand({ type: 'craft', recipeId: 'ladder' });
        this.subCooldown = 0.7;
      }
      return this.calmCam(0.26, 11.2, dtSec);
    }

    const shaft = this.tunnelShaft;
    if (!shaft) {
      this.beginNextStory();
      return this.calmCam(0.28, 12.2, dtSec);
    }

    if (this.phase === 'walk_to_shaft') {
      const st = this.tickWalk(dtSec, 0.75);
      if (st === 'arrived') {
        this.deps.sendCommand({ type: 'stopMove' });
        this.phase = 'dig_shaft';
        this.phaseTime = 0;
        this.subCooldown = 0.4;
      } else if (st === 'stuck' || this.phaseTime > 22) {
        this.tunnelShaft = null;
        this.beginNextStory();
      }
      return this.calmCam(0.32, 11.4, dtSec);
    }

    if (this.phase === 'dig_shaft') {
      if (this.subCooldown <= 0) {
        const feetY = Math.floor(me.y + 0.05);
        if (Math.hypot(me.x - (shaft.x + 0.5), me.z - (shaft.z + 0.5)) > 0.35) {
          this.deps.sendCommand({
            type: 'moveTo',
            x: shaft.x + 0.5,
            y: me.y,
            z: shaft.z + 0.5,
            speedScale: 0.7,
          });
          this.subCooldown = 0.4;
        } else if (feetY > 1 && isSolidBlock(this.deps.getBlock(shaft.x, feetY - 1, shaft.z))) {
          this.deps.sendCommand({ type: 'mineBlock', x: shaft.x, y: feetY - 1, z: shaft.z });
          this.subCooldown = 0.85;
        } else if (feetY <= 1 && isSolidBlock(this.deps.getBlock(shaft.x, 1, shaft.z))) {
          this.deps.sendCommand({ type: 'mineBlock', x: shaft.x, y: 1, z: shaft.z });
          this.subCooldown = 0.85;
        } else if (me.y <= 1.35) {
          this.phase = 'place_shaft_climb';
          this.phaseTime = 0;
          this.subCooldown = 0.4;
        }
      }
      if (this.phaseTime > 26) {
        this.phase = 'place_shaft_climb';
        this.phaseTime = 0;
      }
      return this.calmCam(0.45, 9.2, dtSec);
    }

    if (this.phase === 'place_shaft_climb') {
      const climbItem: ItemType | null =
        (me.inventory.ladder ?? 0) >= 1
          ? 'ladder'
          : (me.inventory.rope ?? 0) >= 1
          ? 'rope'
          : null;
      if (this.subCooldown <= 0 && climbItem) {
        const topY = Math.min(shaft.surfaceY - 1, Math.floor(me.y) + 3);
        let placedOne = false;
        for (let y = 1; y <= topY; y++) {
          const b = this.deps.getBlock(shaft.x, y, shaft.z);
          if (b === 'air') {
            this.deps.sendCommand({
              type: 'placeBlock',
              x: shaft.x,
              y,
              z: shaft.z,
              item: climbItem,
            });
            this.recordBuilt(shaft.x, y, shaft.z);
            this.subCooldown = 0.45;
            placedOne = true;
            break;
          }
        }
        if (!placedOne) {
          if (!this.planNextTunnelBranch()) {
            this.phase = 'return_to_shaft';
          } else {
            this.phase = 'dig_corridor';
          }
          this.phaseTime = 0;
        }
      } else if (!climbItem || this.phaseTime > 12) {
        if (!this.planNextTunnelBranch()) {
          this.phase = 'return_to_shaft';
        } else {
          this.phase = 'dig_corridor';
        }
        this.phaseTime = 0;
      }
      return this.calmCam(0.28, 8.8, dtSec);
    }

    if (this.phase === 'descend_existing_shaft') {
      const dTop = Math.hypot(me.x - (shaft.x + 0.5), me.z - (shaft.z + 0.5));
      if (me.y <= 1.45) {
        this.deps.sendCommand({ type: 'stopMove' });
        if (!this.planNextTunnelBranch()) {
          this.phase = 'return_to_shaft';
        } else {
          this.phase = 'dig_corridor';
        }
        this.phaseTime = 0;
        return this.calmCam(0.22, 8.6, dtSec);
      }
      if (dTop > 1.0 && !this.walkTarget) {
        this.startWalk(shaft.x + 0.5, shaft.surfaceY, shaft.z + 0.5);
      } else if (dTop <= 1.1 && this.subCooldown <= 0) {
        this.deps.sendCommand({
          type: 'moveTo',
          x: shaft.x + 0.5,
          y: 1,
          z: shaft.z + 0.5,
          speedScale: 0.75,
        });
        this.subCooldown = 1.2;
      } else if (this.walkTarget) {
        this.tickWalk(dtSec, 0.9);
      }
      if (this.phaseTime > 20) {
        this.phase = 'climb_to_surface';
        this.phaseTime = 0;
      }
      return this.calmCam(0.32, 9.8, dtSec);
    }

    if (this.phase === 'dig_corridor') {
      if (this.tunnelDigQueue.length === 0) {
        this.phase = 'place_lamp';
        this.phaseTime = 0;
        this.subCooldown = 0.4;
        this.setIdea('lamp');
        return this.calmCam(0.22, 8.2, dtSec);
      }
      const cell = this.tunnelDigQueue[0];
      const cx = cell.x + 0.5;
      const cz = cell.z + 0.5;
      const dist = Math.hypot(cx - me.x, cz - me.z);
      const bHead = this.deps.getBlock(cell.x, 2, cell.z);
      const bFeet = this.deps.getBlock(cell.x, 1, cell.z);
      const clear = !isSolidBlock(bHead) && !isSolidBlock(bFeet);

      if (clear) {
        this.deps.sendCommand({
          type: 'moveTo',
          x: cx,
          y: 1,
          z: cz,
          speedScale: 0.72,
        });
        this.tunnelDigQueue.shift();
        this.phaseTime = 0;
        return this.calmCam(0.18, 8.2, dtSec);
      }

      if (dist > MINE_RADIUS - 0.6) {
        if (!this.walkTarget) {
          this.deps.sendCommand({
            type: 'moveTo',
            x: cx,
            y: 1,
            z: cz,
            speedScale: 0.72,
          });
          this.walkTarget = { x: cx, y: 1, z: cz };
        }
        this.tickWalk(dtSec, MINE_RADIUS - 0.8);
      } else if (this.subCooldown <= 0) {
        this.faceToward(me, cx, cz);
        this.deps.sendCommand({ type: 'stopMove' });
        this.walkTarget = null;
        if (isSolidBlock(bHead)) {
          this.deps.sendCommand({ type: 'mineBlock', x: cell.x, y: 2, z: cell.z });
        } else if (isSolidBlock(bFeet)) {
          this.deps.sendCommand({ type: 'mineBlock', x: cell.x, y: 1, z: cell.z });
        }
        this.subCooldown = 0.75;
      }

      if (this.phaseTime > 12) {
        this.tunnelDigQueue.shift();
        this.phaseTime = 0;
      }
      return this.calmCam(0.18, 8.2, dtSec);
    }

    if (this.phase === 'place_lamp') {
      const spot = this.tunnelLampSpot;
      if (spot && (me.inventory.firefly_lamp ?? 0) >= 1) {
        const d = Math.hypot(spot.x + 0.5 - me.x, spot.z + 0.5 - me.z);
        if (d > PLACE_RADIUS - 0.4) {
          if (!this.walkTarget) {
            this.deps.sendCommand({
              type: 'moveTo',
              x: spot.x + 0.5,
              y: 1,
              z: spot.z + 0.5,
              speedScale: 0.68,
            });
            this.walkTarget = { x: spot.x + 0.5, y: 1, z: spot.z + 0.5 };
          }
          this.tickWalk(dtSec, PLACE_RADIUS - 0.6);
        } else if (this.subCooldown <= 0) {
          this.faceToward(me, spot.x + 0.5, spot.z + 0.5);
          this.deps.sendCommand({
            type: 'placeBlock',
            x: spot.x,
            y: 1,
            z: spot.z,
            item: 'firefly_lamp',
          });
          this.recordBuilt(spot.x, 1, spot.z);
          this.phase = 'admire_tunnel';
          this.phaseTime = 0;
          this.lockedGazeYaw = null;
          return this.calmCam(0.16, 8.4, dtSec);
        }
      } else {
        this.phase = 'return_to_shaft';
        this.phaseTime = 0;
      }
      if (this.phaseTime > 10) {
        this.phase = 'return_to_shaft';
        this.phaseTime = 0;
      }
      return this.calmCam(0.18, 8.2, dtSec);
    }

    if (this.phase === 'admire_tunnel') {
      if (this.tunnelLampSpot) {
        const yaw = this.faceToward(me, this.tunnelLampSpot.x + 0.5, this.tunnelLampSpot.z + 0.5);
        if (this.lockedGazeYaw === null) this.lockedGazeYaw = yaw;
      }
      if (this.phaseTime >= 5.5) {
        this.setIdea(null);
        this.lockedGazeYaw = null;
        this.phase = 'return_to_shaft';
        this.phaseTime = 0;
        this.walkTarget = null;
      }
      return this.gazeCamera(this.lockedGazeYaw ?? this.currentGazeYaw, 0.14, 8.2);
    }

    if (this.phase === 'return_to_shaft') {
      const dist = Math.hypot(shaft.x + 0.5 - me.x, shaft.z + 0.5 - me.z);
      if (dist <= 0.9) {
        this.deps.sendCommand({ type: 'stopMove' });
        this.walkTarget = null;
        this.phase = 'climb_to_surface';
        this.phaseTime = 0;
        this.subCooldown = 0.2;
        return this.calmCam(0.32, 9.2, dtSec);
      }
      if (!this.walkTarget) {
        this.deps.sendCommand({
          type: 'moveTo',
          x: shaft.x + 0.5,
          y: 1,
          z: shaft.z + 0.5,
          speedScale: 0.78,
        });
        this.walkTarget = { x: shaft.x + 0.5, y: 1, z: shaft.z + 0.5 };
      }
      this.tickWalk(dtSec, 0.85);
      if (this.phaseTime > 18) {
        this.phase = 'climb_to_surface';
        this.phaseTime = 0;
      }
      return this.calmCam(0.22, 8.6, dtSec);
    }

    if (this.phase === 'climb_to_surface') {
      if (me.y >= shaft.surfaceY - 0.25 && me.onGround && !me.onLadder) {
        this.beginNextStory();
        return this.calmCam(0.28, 12.0, dtSec);
      }
      const feetY = Math.floor(me.y + 0.05);
      const climbItem: ItemType | null =
        (me.inventory.ladder ?? 0) >= 1
          ? 'ladder'
          : (me.inventory.rope ?? 0) >= 1
          ? 'rope'
          : null;
      if (climbItem && this.subCooldown <= 0) {
        for (const ry of [feetY, feetY + 1]) {
          if (ry < shaft.surfaceY && this.deps.getBlock(shaft.x, ry, shaft.z) === 'air') {
            this.deps.sendCommand({
              type: 'placeBlock',
              x: shaft.x,
              y: ry,
              z: shaft.z,
              item: climbItem,
            });
            this.recordBuilt(shaft.x, ry, shaft.z);
            this.subCooldown = 0.45;
            return this.calmCam(0.32, 9.2, dtSec);
          }
        }
      }
      const hasClimbBlock =
        this.deps.getBlock(shaft.x, feetY, shaft.z) === 'ladder' ||
        this.deps.getBlock(shaft.x, feetY, shaft.z) === 'rope' ||
        this.deps.getBlock(shaft.x, Math.min(shaft.surfaceY - 1, feetY + 1), shaft.z) === 'ladder' ||
        this.deps.getBlock(shaft.x, Math.min(shaft.surfaceY - 1, feetY + 1), shaft.z) === 'rope';
      if (hasClimbBlock && this.subCooldown <= 0) {
        this.deps.sendCommand({
          type: 'moveTo',
          x: shaft.x + 0.5,
          y: shaft.surfaceY + 0.5,
          z: shaft.z + 0.5,
          speedScale: 0.9,
        });
        this.subCooldown = 1.0;
      } else if (!hasClimbBlock) {
        this.tryObstaclePillarUp(me);
      }
      if (this.phaseTime > 24) {
        this.beginNextStory();
      }
      return this.calmCam(0.32, 9.8, dtSec);
    }

    this.beginNextStory();
    return this.calmCam(0.28, 12.2, dtSec);
  }
}
