import type {
  BalloonKind,
  BlockType,
  FaceStyle,
  HatStyle,
  ItemType,
  PlayerLook,
  RecipeDefinition,
  RecipeId,
} from './types';

export const SAVE_FORMAT_ID = 'spinnenland-save' as const;
export const SAVE_VERSION = 1;

export const CHUNK_SIZE = 16;
export const WORLD_CHUNKS_X = 3;
export const WORLD_CHUNKS_Z = 3;
export const WORLD_WIDTH_X = CHUNK_SIZE * WORLD_CHUNKS_X; // 48
export const WORLD_WIDTH_Z = CHUNK_SIZE * WORLD_CHUNKS_Z; // 48
export const WORLD_HEIGHT = 24;
export const CHUNK_VOLUME = CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE;

export const PLAYER_HEIGHT = 1.2;
export const PLAYER_RADIUS = 0.32;
export const PLAYER_SPEED = 4.2;
export const PLAYER_TURN_SPEED = 2.2;
export const CLIMB_SPEED = 3.0;
export const WADE_SPEED = 3.2;
export const JUMP_VELOCITY = 7.4;
export const JUMP_HORIZONTAL_SPEED = 4.4;
export const GRAVITY = 18.0;

export const MAX_WATER_SOURCES = 8;
export const WATER_BUDGET_PER_SOURCE = 32;
export const MAX_WATER_LEVEL = 1;
export const WATER_TICK_INTERVAL = 3;

export const TICK_RATE_HZ = 15;
export const TICK_INTERVAL_MS = 1000 / TICK_RATE_HZ;

export const PLACE_RADIUS = 4.5;
export const MINE_RADIUS = 4.5;
export const INTERACT_RADIUS = 4.5;
export const SILK_PICKUP_RADIUS = 1.2;

export const HOLD_MINE_DURATION_MS = 450;
export const DOUBLE_CLICK_WINDOW_MS = 350;

export const MAX_PERSONAL_SPIDERS_PER_PLAYER = 1;
export const SPIDER_MAX_LEVEL = 3;
export const SPIDER_XP_PER_LEVEL = 2;
export const SPIDER_LEVEL_COLORS = ['#8e6cc8', '#26c6da', '#ffb300', '#ff6ec7'];
export const SILK_DROP_COOLDOWN_MS = 8000;
export const SILK_BALL_NEARBY_RADIUS = 6.0;
export const SILK_BALL_MAX_NEARBY = 5;
export const SILK_BALL_MAX_GLOBAL = 40;

export const BALLOON_SPECS: Record<
  BalloonKind,
  {
    lift: number;
    maxPayload: number;
    maxHeightOffset: number;
    ascentSpeed: number;
    descentSpeed: number;
    flightSpeed: number;
    color: string;
  }
> = {
  rubber: {
    lift: 1.0,
    maxPayload: 1,
    maxHeightOffset: 6,
    ascentSpeed: 1.6,
    descentSpeed: 1.5,
    flightSpeed: 3.2,
    color: '#ff6b6b',
  },
  silk: {
    lift: 1.8,
    maxPayload: 3,
    maxHeightOffset: 11,
    ascentSpeed: 2.3,
    descentSpeed: 1.7,
    flightSpeed: 4.6,
    color: '#9b8cff',
  },
};

export const FALLBACK_BLOCKED_THRESHOLD = 5;
export const FALLBACK_WINDOW_MS = 15000;
export const FALLBACK_INACTIVITY_MS = 20000;

export const AUTOSAVE_INTERVAL_MS = 15000;

export const BLOCK_PALETTE: BlockType[] = [
  'air',
  'grass',
  'dirt',
  'sand',
  'stone',
  'water',
  'rubber_tree',
  'wood',
  'ladder',
  'water_flow',
];

export const BLOCK_TO_ID: Record<BlockType, number> = {
  air: 0,
  grass: 1,
  dirt: 2,
  sand: 3,
  stone: 4,
  water: 5,
  rubber_tree: 6,
  wood: 7,
  ladder: 8,
  water_flow: 9,
};

export const PLACEABLE_BLOCK_ITEMS: ReadonlySet<ItemType> = new Set<ItemType>([
  'grass',
  'dirt',
  'sand',
  'stone',
  'water',
  'wood',
  'rubber_tree',
  'ladder',
]);

export const CRAFTING_RECIPES: Record<RecipeId, RecipeDefinition> = {
  ladder: {
    id: 'ladder',
    inputs: { wood: 2 },
    output: { item: 'ladder', count: 2 },
  },
  rubber_balloon: {
    id: 'rubber_balloon',
    inputs: { rubber: 2 },
    output: { item: 'rubber_balloon', count: 1 },
  },
  silk_balloon: {
    id: 'silk_balloon',
    inputs: { silk: 2 },
    output: { item: 'silk_balloon', count: 1 },
  },
};

export const RECIPE_ORDER: RecipeId[] = ['ladder', 'rubber_balloon', 'silk_balloon'];

export const HOTBAR_ITEMS: ItemType[] = [
  'grass',
  'dirt',
  'sand',
  'stone',
  'wood',
  'rubber_tree',
  'ladder',
  'water',
  'rubber',
  'silk',
  'rubber_balloon',
  'silk_balloon',
  'silk_fan',
];

export const PLAYER_PALETTE: PlayerLook[] = [
  { colorIndex: 0, bodyColor: '#ff7043', accentColor: '#ffe082', skinColor: '#ffdcb8', hatStyle: 'cap', faceStyle: 'smile' },
  { colorIndex: 1, bodyColor: '#29b6f6', accentColor: '#b3e5fc', skinColor: '#ffdcb8', hatStyle: 'beanie', faceStyle: 'smile' },
  { colorIndex: 2, bodyColor: '#66bb6a', accentColor: '#fff59d', skinColor: '#f1c27d', hatStyle: 'ears', faceStyle: 'blush' },
  { colorIndex: 3, bodyColor: '#ab47bc', accentColor: '#f8bbd0', skinColor: '#c68642', hatStyle: 'crown', faceStyle: 'star' },
  { colorIndex: 4, bodyColor: '#ffca28', accentColor: '#ff8a65', skinColor: '#8d5524', hatStyle: 'cap', faceStyle: 'glasses' },
  { colorIndex: 5, bodyColor: '#ec407a', accentColor: '#b2ebf2', skinColor: '#ffe5cc', hatStyle: 'ears', faceStyle: 'smile' },
];

export const BODY_COLORS: string[] = [
  '#ff7043',
  '#29b6f6',
  '#66bb6a',
  '#ab47bc',
  '#ffca28',
  '#ec407a',
  '#26a69a',
  '#5c6bc0',
];

export const ACCENT_COLORS: string[] = [
  '#ffe082',
  '#b3e5fc',
  '#fff59d',
  '#f8bbd0',
  '#ff8a65',
  '#b2ebf2',
  '#ffffff',
  '#6d4c41',
];

export const SKIN_TONES: string[] = [
  '#ffe5cc',
  '#ffdcb8',
  '#f1c27d',
  '#c68642',
  '#8d5524',
];

export const HAT_STYLES: HatStyle[] = ['cap', 'crown', 'beanie', 'ears', 'none'];
export const FACE_STYLES: FaceStyle[] = ['smile', 'glasses', 'blush', 'star'];

export const STARTER_INVENTORY: Partial<Record<ItemType, number>> = {
  grass: 6,
  dirt: 6,
  sand: 4,
  stone: 4,
  wood: 6,
  rubber: 4,
  silk: 2,
  ladder: 4,
  water: 3,
  rubber_balloon: 1,
};

export function isWaterBlock(block: BlockType): boolean {
  return block === 'water' || block === 'water_flow';
}

export function isSolidBlock(block: BlockType): boolean {
  return block !== 'air' && block !== 'water' && block !== 'water_flow' && block !== 'ladder';
}

export function isBlockReplaceable(block: BlockType, incoming: BlockType): boolean {
  if (block === 'air') return true;
  if (incoming === 'water' && block === 'water_flow') return true;
  if (incoming !== 'ladder' && incoming !== 'water' && incoming !== 'water_flow' && (block === 'water' || block === 'water_flow')) {
    return true;
  }
  return false;
}
