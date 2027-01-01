import type {
  BlockRotation,
  BlockType,
  ClientCommand,
  IntVec3,
  ItemType,
  PlacementCheckResult,
  PlayerState,
  WorldSnapshot,
} from '@shared/types';
import type { ClientConfig } from '../config/clientConfig';
import type { HouseBlueprint } from '../demoHouseCatalog';
import type { DemoIdeaKind } from '../thoughtBubbles';

export interface DemoControllerDeps {
  sendCommand(cmd: ClientCommand): void;
  getBlock(x: number, y: number, z: number): BlockType;
  getSnapshot(): WorldSnapshot | null;
  getPlayerId(): string;
  setPlayerIdea(playerId: string, idea: DemoIdeaKind | null): void;
  getSunDirection(): { x: number; y: number; z: number };
  getMoonDirection(): { x: number; y: number; z: number };
  getConfig?(): ClientConfig;
}

export interface DemoFrameResult {
  demoCameraActive: boolean;
  yawDelta?: number;
  targetYaw?: number;
  desiredPitch: number;
  desiredDist: number;
  focusPos?: { x: number; y: number; z: number };
}

export type DemoStoryId =
  | 'sky_interlude'
  | 'day_spider'
  | 'house'
  | 'fountain'
  | 'trampoline'
  | 'balloon_clouds'
  | 'vase_call'
  | 'night_sleep'
  | 'night_glow_spider'
  | 'night_stroll'
  | 'night_tunnel';

export interface HouseRecord {
  blueprint: HouseBlueprint;
  site: IntVec3;
  placedBlocks: { x: number; y: number; z: number; item: ItemType }[];
  bedSpot: IntVec3 | null;
  interiorSpot: IntVec3;
}

export interface TunnelBranch {
  cells: { x: number; z: number }[];
  lampSpot: IntVec3 | null;
}

export interface FountainRecord {
  center: IntVec3;
  dugBlocks: IntVec3[];
}

export interface DemoWorldMemory {
  currentHouse: HouseRecord | null;
  currentFountain: FountainRecord | null;
  houseCatalogIdx: number;
  cloudSculptureIdx: number;
  tunnelShaft: { x: number; z: number; surfaceY: number } | null;
  tunnelBranches: TunnelBranch[];
  tunnelPerimeterRingDone: boolean;
  seenSunsetTag: string | null;
  seenSunriseTag: string | null;
  seenDanceBalloonId: string | null;
  nightDecisionDay: number;
  nightOptionCursor: number;
  dayActivityCursor: number;
  lastDaySpiderDay: number;
  lastFlowerPickDay: number;
}

export function createInitialMemory(): DemoWorldMemory {
  return {
    currentHouse: null,
    currentFountain: null,
    houseCatalogIdx: 0,
    cloudSculptureIdx: 0,
    tunnelShaft: null,
    tunnelBranches: [],
    tunnelPerimeterRingDone: false,
    seenSunsetTag: null,
    seenSunriseTag: null,
    seenDanceBalloonId: null,
    nightDecisionDay: -1,
    nightOptionCursor: 0,
    dayActivityCursor: 0,
    lastDaySpiderDay: -1,
    lastFlowerPickDay: -1,
  };
}

export interface DemoStory {
  readonly id: DemoStoryId;
  readonly idea: DemoIdeaKind;
  /** True while actively interacting with or waiting on a spider (prevents resuming after celestial interrupts). */
  isSpiderInvolved(): boolean;
  /** False while underground so sky interrupts never yank the player's view into rock. */
  allowsSkyInterrupt(me: PlayerState): boolean;
  /** Called once when a parked story resumes after a sky interlude. */
  onResume?(ctx: DemoContextLike): void;
  /** Step this story forward. Return 'done' when finished. */
  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done';
}

export interface DemoContextLike {
  readonly deps: DemoControllerDeps;
  readonly memory: DemoWorldMemory;
  setIdea(idea: DemoIdeaKind | null): void;
  resetIdeaHistory(): void;
  isSightlineBlocked(
    me: PlayerState,
    dirX: number,
    dirY: number,
    dirZ: number,
    maxDist?: number
  ): boolean;
  calmCam(yawDelta?: number, desiredPitch?: number, desiredDist?: number): DemoFrameResult;
  gazeCamera(me: PlayerState, targetYaw: number, desiredPitch: number, desiredDist: number, dtSec: number): DemoFrameResult;
  lockGaze(yaw: number): void;
  clearGaze(): void;
  faceToward(me: PlayerState, tx: number, tz: number, dtSec: number): void;
  sendStop(me: PlayerState): void;
  startWalk(target: { x: number; y: number; z: number }): void;
  clearWalk(): void;
  tickWalk(
    snap: WorldSnapshot,
    me: PlayerState,
    dtSec: number,
    arriveRadius?: number,
    opts?: { allowTerrainSkills?: boolean; speedScale?: number }
  ): 'walking' | 'arrived' | 'stuck';
  canPlaceAt(
    snap: WorldSnapshot,
    me: PlayerState,
    x: number,
    y: number,
    z: number,
    item: ItemType
  ): PlacementCheckResult;
  tryPlaceBlock(
    snap: WorldSnapshot,
    me: PlayerState,
    x: number,
    y: number,
    z: number,
    item: ItemType,
    opts?: { rotation?: BlockRotation; clearSoft?: boolean; maxAttempts?: number }
  ): 'placed' | 'sent' | 'cleared' | 'out_of_range' | 'failed';
  flushObstacleRestores(me: PlayerState): boolean;
  getPendingRestoreCount(): number;
  findSurfaceY(ix: number, iz: number): number;
  isWalkable(ix: number, iz: number, refY: number): boolean;
  worldBounds(snap: WorldSnapshot): { w: number; d: number };
  findNearestBlock(
    me: PlayerState,
    pred: (b: BlockType, x: number, y: number, z: number) => boolean,
    maxR: number,
    minDist?: number
  ): IntVec3 | null;
  findFlatMeadow(
    snap: WorldSnapshot,
    me: PlayerState,
    radius: number,
    excludePos?: { x: number; z: number; dist: number } | null
  ): IntVec3 | null;
  findScenicWaypoint(snap: WorldSnapshot, me: PlayerState, minDist: number, maxDist: number): { x: number; y: number; z: number };
  findTreeTrunk(me: PlayerState, maxR: number): IntVec3 | null;
  isIndoorCeiling(me: PlayerState): boolean;
  isEnclosedWithoutDoor(me: PlayerState): boolean;
  isTrappedUnderground(me: PlayerState): boolean;
  findNearestDryLand(me: PlayerState, maxR?: number): { x: number; y: number; z: number } | null;
  findElevatedVantage(
    snap: WorldSnapshot,
    nearX: number,
    nearZ: number,
    maxR?: number
  ): { x: number; y: number; z: number; elevationGain: number } | null;
  stepBuildPerch(
    me: PlayerState,
    targetBlocks?: number,
    sightDir?: { x: number; y: number; z: number }
  ): boolean;
  stepDismantlePerch(snap: WorldSnapshot, me: PlayerState, dtSec: number): boolean;
  hasPerch(): boolean;
  ensureDryLand(snap: WorldSnapshot, me: PlayerState, dtSec: number): boolean;
  triggerTrappedEscape(me: PlayerState): void;
  stepTrappedEscape(snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | null;
  tickCooldown(dtSec: number): void;
  readonly cooldown: number;
  setCooldown(sec: number): void;
  resetNavigation(): void;
  pickTempBuildItem(me: PlayerState): ItemType | null;
}
