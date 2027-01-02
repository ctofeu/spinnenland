export type BlockType =
  | 'air'
  | 'grass'
  | 'dirt'
  | 'sand'
  | 'stone'
  | 'water'
  | 'wood'
  | 'ladder'
  | 'water_flow'
  | 'flower_red'
  | 'flower_yellow'
  | 'flower_blue'
  | 'flower_purple'
  | 'rope'
  | 'web_trampoline'
  | 'sleeping_bag'
  | 'leaves'
  | 'wood_wall'
  | 'wood_window'
  | 'wood_door'
  | 'wood_stairs'
  | 'sapling'
  | 'cloud'
  | 'flower_vase'
  | 'glow_mushroom'
  | 'firefly_lamp'
  | 'tree_trunk';

export type ItemType =
  | 'dirt'
  | 'sand'
  | 'stone'
  | 'water'
  | 'wood'
  | 'ladder'
  | 'silk_balloon'
  | 'silk_fan'
  | 'flower_red'
  | 'flower_yellow'
  | 'flower_blue'
  | 'flower_purple'
  | 'rope'
  | 'web_trampoline'
  | 'sleeping_bag'
  | 'paint_red'
  | 'paint_yellow'
  | 'paint_blue'
  | 'paint_purple'
  | 'wood_wall'
  | 'wood_window'
  | 'wood_door'
  | 'wood_stairs'
  | 'boomerang'
  | 'sapling'
  | 'cloud'
  | 'flower_vase'
  | 'glow_mushroom'
  | 'firefly_lamp';

export interface WorldGenOptions {
  sizeChunks?: number;
  walkableClouds?: boolean;
  nightMode?: boolean;
}

export type BlockRotation = 0 | 1 | 2 | 3;

export type SpiderColor = 'red' | 'yellow' | 'blue' | 'purple' | 'glow';
export type DaySpiderColor = 'red' | 'yellow' | 'blue' | 'purple';
export type SpiderLocomotion = 'walk' | 'climb_up' | 'rappel_down' | 'tethered';
export type SpiderWorkState =
  | 'idle'
  | 'briefing'
  | 'going_to_work'
  | 'working'
  | 'delivering'
  | 'bouquet_gathering';
export type SpiderRole =
  | 'woodcutter'
  | 'flier'
  | 'play'
  | 'artist'
  | 'firefly_lamp';
export type SpiderTaskId =
  | 'wood'
  | 'sleeping_bag'
  | 'rope'
  | 'silk_balloon'
  | 'silk_fan'
  | 'web_trampoline'
  | 'water'
  | 'paint_red'
  | 'paint_yellow'
  | 'paint_blue'
  | 'paint_purple'
  | 'paint_random'
  | 'firefly_lamp';
export type SpiderHat = 'none' | 'lumberjack' | 'goggles' | 'pointed' | 'beret' | 'glow_halo';
export type DayInsectType = 'ladybug' | 'butterfly' | 'dragonfly' | 'bumblebee';

export interface DayInsect {
  id: string;
  kind: DayInsectType;
  x: number;
  y: number;
  z: number;
  yaw: number;
  homeX: number;
  homeY: number;
  homeZ: number;
  holderKind: 'wild' | 'spider' | 'player';
  holderId?: string | null;
  releaseAtMs?: number;
  phase?: number;
}

export interface NightBalloonState {
  id: string;
  x: number;
  y: number;
  z: number;
  anchorY?: number;
  phase: 'knitting' | 'serenade' | 'floating' | 'departing' | 'popped';
  progress: number;
  spiderIds: string[];
  color: string;
}

export interface GlowCocoonState {
  spiderId: string;
  x: number;
  y: number;
  z: number;
  onGround: boolean;
  falling?: boolean;
  vy?: number;
  active: boolean;
}

export interface Firefly {
  id: string;
  x: number;
  y: number;
  z: number;
  homeX: number;
  homeY: number;
  homeZ: number;
  caughtBySpiderId?: string | null;
}

export interface PlayerLureState {
  spiderId: string;
  flower: ItemType;
  flowerColor: SpiderColor;
  stage: 'approach' | 'sniff' | 'eat' | 'joy';
  stageMs: number;
  totalMs: number;
}

export interface PlayerFlowerEmote {
  flower: ItemType;
  flowerColor: SpiderColor;
  elapsedMs: number;
}

export type ControlMode = 'one-button' | 'multi-button';
export type CameraMode = 'smart' | 'relative' | 'first_person' | 'follow' | 'free';
export type BalloonKind = 'silk';
export type RecipeId =
  | 'wood_wall'
  | 'wood_window'
  | 'wood_door'
  | 'wood_stairs'
  | 'boomerang';
export type HatStyle = 'cap' | 'crown' | 'beanie' | 'ears' | 'none';
export type FaceStyle = 'smile' | 'glasses' | 'blush' | 'star';
export type SpiderMode = 'follow' | 'stay';
export type AirTrick = 'frontflip' | 'spin' | 'star';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface IntVec3 {
  x: number;
  y: number;
  z: number;
}

export interface PlayerLook {
  colorIndex: number;
  bodyColor: string;
  accentColor: string;
  skinColor?: string;
  hatStyle?: HatStyle;
  faceStyle?: FaceStyle;
}

export interface PlayerState {
  id: string;
  x: number;
  y: number;
  z: number;
  vy: number;
  yaw: number;
  onGround: boolean;
  onLadder: boolean;
  inWater: boolean;
  submerged: boolean;
  diving?: boolean;
  gliding?: boolean;
  atChasmEdge: boolean;
  sleeping?: boolean;
  onTrampolineJump?: boolean;
  airTrick?: AirTrick | null;
  airTrick2?: AirTrick | null;
  pendingAirTrick?: AirTrick | null;
  pendingAirTrick2?: AirTrick | null;
  airTrickSeq?: number;
  lure?: PlayerLureState | null;
  flowerEmote?: PlayerFlowerEmote | null;
  glowMushroomExpiresAt?: number[];
  hasGlowLight?: boolean;
  connected: boolean;
  frozen: boolean;
  look: PlayerLook;
  inventory: Partial<Record<ItemType, number>>;
  moveTarget: Vec3 | null;
  ridingBalloonId: string | null;
  moving: boolean;
  lastActionTick: number;
  personalSpiderId: string | null;
}

export interface SpiderBase {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw?: number;
  color?: string;
  spiderColor?: SpiderColor;
  role?: SpiderRole;
  hat?: SpiderHat;
  insectType?: DayInsectType;
  locomotion?: SpiderLocomotion;
  rappelAnchor?: { x: number; y: number; z: number } | null;
  climbTargetY?: number;
  climbTargetXZ?: { x: number; z: number } | null;
}

export interface PersonalSpider extends SpiderBase {
  ownerId: string;
  yaw: number;
  color: string;
  happyTimerMs: number;
  level?: number;
  xp?: number;
  mode?: SpiderMode;
  tethered?: boolean;
  workState?: SpiderWorkState;
  workTarget?: { x: number; y: number; z: number } | null;
  workProgress?: number;
  briefTimerMs?: number;
  carryingItem?: ItemType | null;
  activeTask?: SpiderTaskId | null;
  lastOrderedTask?: SpiderTaskId | null;
  resolvedOutputItem?: ItemType | null;
  loopWork?: boolean;
  loopCooldownMs?: number;
  petCount?: number;
  idleSinceMs?: number;
  bouquetStage?: 'flower_red' | 'flower_yellow' | 'flower_blue' | 'flower_purple' | 'vase' | 'deliver' | null;
  chopBase?: { x: number; y: number; z: number; remaining: number; initialCount?: number; planted?: boolean } | null;
  plantingPhase?: 'pause' | 'plant' | null;
  targetFireflyId?: string | null;
  catchThreadTarget?: { x: number; y: number; z: number } | null;
}

export interface WorldSpider extends SpiderBase {
  homeX: number;
  homeY: number;
  homeZ: number;
  wanderTarget?: { x: number; z: number } | null;
  wanderPauseMs?: number;
  grumpyUntilDay?: number;
  nocturnal?: boolean;
  cleanupQueue?: IntVec3[];
  cleanupOwnerId?: string | null;
  cleanupWorkMs?: number;
  trappedMs?: number;
  escapeSwirlMs?: number;
}

export interface BoomerangProjectile {
  id: string;
  ownerId: string;
  x: number;
  y: number;
  z: number;
  startX: number;
  startY: number;
  startZ: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  progress: number;
  spin: number;
}

export interface Balloon {
  id: string;
  kind: BalloonKind;
  x: number;
  y: number;
  z: number;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  color: string;
  accentColor?: string;
  riderId: string | null;
  active: boolean;
}

export interface RecipeDefinition {
  id: RecipeId;
  inputs: Partial<Record<ItemType, number>>;
  output: {
    item: ItemType;
    count: number;
  };
}

export interface ChunkData {
  cx: number;
  cz: number;
  blocks: Uint8Array;
}

export interface SerializedChunk {
  cx: number;
  cz: number;
  rle: [number, number][];
}

import type { WorldConfig } from './config/worldConfig';

export interface SpinnenlandSaveFile {
  format: 'spinnenland-save';
  version: number;
  seed: number;
  chunkSize: number;
  worldChunksX: number;
  worldChunksZ: number;
  worldHeight: number;
  palette: BlockType[];
  chunks: SerializedChunk[];
  players: PlayerState[];
  personalSpiders: PersonalSpider[];
  worldSpiders: WorldSpider[];
  balloons: Balloon[];
  boomerangs?: BoomerangProjectile[];
  waterLevels?: Record<string, number>;
  fountainStrengths?: Record<string, 1 | 2 | 3>;
  blockColors?: Record<string, string>;
  blockRotations?: Record<string, BlockRotation>;
  openDoors?: string[];
  nightMode?: boolean;
  dayTime?: number;
  dayCount?: number;
  nightBalloon?: NightBalloonState | null;
  glowCocoon?: GlowCocoonState | null;
  worldConfig?: Partial<WorldConfig>;
  worldRevision?: number;
  savedAt: string;
}

export type PlacementRejectionReason =
  | 'out_of_bounds'
  | 'out_of_range'
  | 'occupied'
  | 'no_item'
  | 'pillar_blocked'
  | 'water_source_limit'
  | 'invalid_item'
  | 'player_frozen'
  | 'player_missing';

export interface PlacementCheckResult {
  ok: boolean;
  reason?: PlacementRejectionReason;
  pillarLift?: boolean;
}

export type ClientCommand =
  | { type: 'moveTo'; x: number; y: number; z: number; speedScale?: number; avoidChasms?: boolean }
  | { type: 'stopMove' }
  | { type: 'moveDir'; dx: number; dz: number; preserveYaw?: boolean; forward?: number; turn?: number; facingYaw?: number }
  | { type: 'move3d'; dx: number; dy: number; dz: number; step?: boolean; facingYaw?: number }
  | { type: 'dismountBalloon' }
  | { type: 'doubleClickJump'; dirX?: number; dirZ?: number }
  | { type: 'performAirTrick'; trick: AirTrick | 'exit'; dirX?: number; dirZ?: number }
  | {
      type: 'placeBlock';
      x: number;
      y: number;
      z: number;
      item: ItemType;
      rotation?: BlockRotation;
      buildDown?: boolean;
    }
  | { type: 'placeBalloon'; x: number; y: number; z: number; kind: BalloonKind }
  | { type: 'deployBalloon' }
  | { type: 'mineBlock'; x: number; y: number; z: number }
  | {
      type: 'interact';
      x: number;
      y: number;
      z: number;
      targetType?: 'block' | 'world_spider' | 'personal_spider' | 'balloon';
      targetId?: string;
    }
  | { type: 'craft'; recipeId: RecipeId }
  | {
      type: 'setLook';
      colorIndex?: number;
      bodyColor?: string;
      accentColor?: string;
      skinColor?: string;
      hatStyle?: HatStyle;
      faceStyle?: FaceStyle;
    }
  | { type: 'callSpider' }
  | { type: 'petSpider' }
  | { type: 'setSpiderMode'; mode: SpiderMode }
  | { type: 'commandSpiderWork'; task?: SpiderTaskId; loop?: boolean }
  | { type: 'setSpiderLoop'; loop: boolean }
  | { type: 'feedSpider'; spiderId: string; flower: ItemType }
  | { type: 'smellFlower'; flower: ItemType }
  | { type: 'releaseSpider' }
  | { type: 'paint'; targetType: 'block' | 'balloon'; x: number; y: number; z: number; targetId?: string; color: SpiderColor }
  | { type: 'throwBoomerang'; dirX: number; dirY: number; dirZ: number }
  | { type: 'collectBalloon'; balloonId: string }
  | { type: 'setBedtimeMode'; dusks: 0 | 1 | 2 }
  | { type: 'updateWorldConfig'; patch: Partial<WorldConfig> }
  | { type: 'spiderCleanup'; targets: IntVec3[] };

export type SimEvent =
  | { type: 'placed'; playerId: string; x: number; y: number; z: number; block: BlockType; pillarLift: boolean }
  | { type: 'mined'; playerId: string; x: number; y: number; z: number; block: BlockType; dropped?: ItemType }
  | { type: 'rejected'; playerId: string; action: string; reason: string; x?: number; y?: number; z?: number }
  | { type: 'jumped'; playerId: string }
  | { type: 'bounced'; playerId: string }
  | { type: 'trickPerformed'; playerId: string; trick: AirTrick }
  | { type: 'chasmStop'; playerId: string }
  | { type: 'crafted'; playerId: string; recipeId: RecipeId; item: ItemType; count: number }
  | { type: 'spiderAdopted'; playerId: string; spiderId: string; flowerColor?: SpiderColor }
  | { type: 'spiderPetted'; playerId: string; spiderId: string }
  | { type: 'spiderReleased'; playerId: string; spiderId: string }
  | { type: 'spiderWantedFlower'; playerId: string; spiderId: string; color: SpiderColor }
  | { type: 'spiderGrumpy'; playerId: string; spiderId: string }
  | { type: 'spiderOrdered'; playerId: string; spiderId: string; item: ItemType }
  | { type: 'spiderWorkDone'; playerId: string; spiderId: string; item: ItemType; count: number }
  | { type: 'fountainToggled'; playerId: string; x: number; y: number; z: number; strength: 1 | 2 | 3 }
  | { type: 'doorToggled'; playerId: string; x: number; y: number; z: number; open: boolean }
  | { type: 'painted'; playerId: string; color: SpiderColor }
  | { type: 'balloonPlaced'; playerId: string; balloonId: string; kind: BalloonKind }
  | { type: 'balloonCollected'; playerId: string; kind: BalloonKind }
  | { type: 'balloonToggled'; playerId: string; balloonId: string; riding: boolean }
  | { type: 'boomerangThrown'; playerId: string }
  | { type: 'balloonPopped'; playerId: string; balloonId: string; x: number; y: number; z: number; color: string }
  | { type: 'saplingDropped'; playerId: string; x: number; y: number; z: number }
  | { type: 'spiderPlantedSapling'; spiderId: string; x: number; y: number; z: number }
  | { type: 'playerFrozen'; playerId: string }
  | { type: 'playerReconnected'; playerId: string }
  | { type: 'bedtimeReached' };

export interface WorldSnapshot {
  tick: number;
  seed: number;
  chunkSize: number;
  worldChunksX: number;
  worldChunksZ: number;
  worldHeight: number;
  palette: BlockType[];
  chunks?: SerializedChunk[];
  players: PlayerState[];
  personalSpiders: PersonalSpider[];
  worldSpiders: WorldSpider[];
  balloons: Balloon[];
  boomerangs?: BoomerangProjectile[];
  waterLevels?: Record<string, number>;
  fountainStrengths?: Record<string, 1 | 2 | 3>;
  blockColors?: Record<string, string>;
  blockRotations?: Record<string, BlockRotation>;
  openDoors?: string[];
  nightMode?: boolean;
  dayTime?: number;
  dayCount?: number;
  nightBalloon?: NightBalloonState | null;
  glowCocoon?: GlowCocoonState | null;
  fireflies?: Firefly[];
  dayInsects?: DayInsect[];
  bedtime?: { dusksRemaining: number; triggered: boolean } | null;
  worldConfig?: WorldConfig;
  worldRevision?: number;
  events: SimEvent[];
}

export type ServerMessage =
  | { type: 'welcome'; playerId: string; roomCode: string; snapshot: WorldSnapshot }
  | { type: 'snapshot'; snapshot: WorldSnapshot }
  | { type: 'chunkUpdates'; updates: { x: number; y: number; z: number; block: BlockType }[] }
  | { type: 'error'; message: string };
