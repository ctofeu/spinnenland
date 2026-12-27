import type {
  BalloonKind,
  BlockType,
  DaySpiderColor,
  FaceStyle,
  HatStyle,
  ItemType,
  PlayerLook,
  RecipeDefinition,
  RecipeId,
  SpiderColor,
  SpiderHat,
  SpiderRole,
} from './types';

export const SAVE_FORMAT_ID = 'spinnenland-save' as const;
export const SAVE_VERSION = 1;

export const CHUNK_SIZE = 16;
export const WORLD_CHUNKS_X = 7;
export const WORLD_CHUNKS_Z = 7;
export const WORLD_WIDTH_X = CHUNK_SIZE * WORLD_CHUNKS_X; // 112
export const WORLD_WIDTH_Z = CHUNK_SIZE * WORLD_CHUNKS_Z; // 112
export const WORLD_HEIGHT = 24;
export const CHUNK_VOLUME = CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE;

export const ALLOWED_WORLD_SIZES = [3, 5, 7, 9] as const;

export function clampWorldChunks(n: number): number {
  if (!Number.isFinite(n)) return WORLD_CHUNKS_X;
  const r = Math.round(n);
  if (r < 3) return 3;
  if (r > 9) return 9;
  return r;
}

export function randomWorldSeed(): number {
  return 100000 + Math.floor(Math.random() * 900000);
}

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
export const WATER_TICK_INTERVAL = 3;
export const GRASS_GROW_DELAY_MS = 8000;
export const SAPLING_GROW_DELAY_MS = 45000;
export const CLOUD_DRIFT_INTERVAL_MS = 2200;

export const DAY_NIGHT_CYCLE_MS = 480000; // 8 min total: 5:00 day, 0:30 dusk, 2:00 night, 0:30 dawn
export const DAY_PHASE_DUSK_START = 0.625;
export const DAY_PHASE_NIGHT_START = 0.6875;
export const DAY_PHASE_DAWN_START = 0.9375;
export const GLOW_MUSHROOM_DURATION_MS = 25000;
export const MAX_WILD_GLOW_MUSHROOMS = 8;

export type FountainStrength = 1 | 2 | 3;
export const FOUNTAIN_STRENGTH_BUDGETS: Record<FountainStrength, number> = {
  1: 8,
  2: 20,
  3: 36,
};
export const DEFAULT_FOUNTAIN_STRENGTH: FountainStrength = 2;

export const TICK_RATE_HZ = 15;
export const TICK_INTERVAL_MS = 1000 / TICK_RATE_HZ;

export const PLACE_RADIUS = 4.5;
export const MINE_RADIUS = 4.5;
export const INTERACT_RADIUS = 4.5;

export const HOLD_MINE_DURATION_MS = 450;
export const DOUBLE_CLICK_WINDOW_MS = 350;

export const MAX_PERSONAL_SPIDERS_PER_PLAYER = 1;
export const SPIDER_WALK_SPEED = 2.0;
export const SPIDER_CLIMB_SPEED = 2.6;
export const SPIDER_RAPPEL_SPEED = 2.2;
export const SPIDER_BRIEF_DURATION_MS = 850;
export const SPIDER_LURE_DURATION_MS = 2200;
export const SPIDER_LOOP_COOLDOWN_MS = 1800;
export const BOUQUET_IDLE_DELAY_MS = 45000;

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
  silk: {
    lift: 1.8,
    maxPayload: 3,
    maxHeightOffset: 15,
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

export const SPIDER_COLORS: DaySpiderColor[] = ['red', 'yellow', 'blue', 'purple'];
export const SPIDER_COLOR_HEX: Record<SpiderColor, string> = {
  red: '#ef5350',
  yellow: '#ffca28',
  blue: '#42a5f5',
  purple: '#ab47bc',
  glow: '#a7ffeb',
};
export const SPIDER_COLOR_FLOWER: Record<SpiderColor, ItemType> = {
  red: 'flower_red',
  yellow: 'flower_yellow',
  blue: 'flower_blue',
  purple: 'flower_purple',
  glow: 'glow_mushroom',
};
export const SPIDER_ROLE_ORDER: SpiderRole[] = [
  'trampoline',
  'paint_base',
  'rope',
  'fan',
  'sleeping_bag',
  'balloon',
  'fountain',
  'woodcutter',
];
export const SPIDER_ROLE_HATS: Record<SpiderRole, SpiderHat> = {
  trampoline: 'none',
  paint_base: 'beret',
  rope: 'cap',
  fan: 'bow',
  sleeping_bag: 'nightcap',
  balloon: 'goggles',
  fountain: 'droplet',
  woodcutter: 'hardhat',
  firefly_lamp: 'glow_halo',
};

export const SPIDER_WORK_SPECS: Record<
  SpiderRole,
  {
    durationMs: number;
    outputItem: ItemType;
    outputCount: number;
    preferredBlocks: BlockType[];
    label: string;
  }
> = {
  trampoline: {
    durationMs: 3500,
    outputItem: 'web_trampoline',
    outputCount: 1,
    preferredBlocks: ['tree_trunk', 'wood', 'grass'],
    label: 'Hüpf-Netz weben',
  },
  paint_base: {
    durationMs: 4500,
    outputItem: 'paint_base',
    outputCount: 2,
    preferredBlocks: ['flower_red', 'flower_yellow', 'flower_blue', 'flower_purple', 'water'],
    label: 'Farbbasis anrühren',
  },
  rope: {
    durationMs: 5000,
    outputItem: 'rope',
    outputCount: 3,
    preferredBlocks: ['tree_trunk', 'wood'],
    label: 'Seile weben',
  },
  fan: {
    durationMs: 6500,
    outputItem: 'silk_fan',
    outputCount: 1,
    preferredBlocks: ['tree_trunk', 'wood', 'grass'],
    label: 'Seiden-Fächer weben',
  },
  sleeping_bag: {
    durationMs: 8000,
    outputItem: 'sleeping_bag',
    outputCount: 1,
    preferredBlocks: ['flower_red', 'flower_yellow', 'flower_blue', 'flower_purple', 'grass'],
    label: 'Schlafsack weben',
  },
  balloon: {
    durationMs: 9500,
    outputItem: 'silk_balloon',
    outputCount: 1,
    preferredBlocks: ['tree_trunk', 'wood', 'grass'],
    label: 'Ballon bauen',
  },
  fountain: {
    durationMs: 11000,
    outputItem: 'water',
    outputCount: 1,
    preferredBlocks: ['stone', 'sand'],
    label: 'Sprudelquelle formen',
  },
  woodcutter: {
    durationMs: 7000,
    outputItem: 'wood',
    outputCount: 3,
    preferredBlocks: ['tree_trunk'],
    label: 'Holz sammeln',
  },
  firefly_lamp: {
    durationMs: 6500,
    outputItem: 'firefly_lamp',
    outputCount: 1,
    preferredBlocks: ['grass', 'leaves'],
    label: 'Glühwürmchenlampe bauen',
  },
};

export const BLOCK_PALETTE: BlockType[] = [
  'air',
  'grass',
  'dirt',
  'sand',
  'stone',
  'water',
  'wood',
  'ladder',
  'water_flow',
  'flower_red',
  'flower_yellow',
  'flower_blue',
  'flower_purple',
  'rope',
  'web_trampoline',
  'sleeping_bag',
  'leaves',
  'wood_wall',
  'wood_window',
  'wood_door',
  'wood_stairs',
  'sapling',
  'cloud',
  'flower_vase',
  'glow_mushroom',
  'firefly_lamp',
  'tree_trunk',
];

export const BLOCK_TO_ID: Record<BlockType, number> = {
  air: 0,
  grass: 1,
  dirt: 2,
  sand: 3,
  stone: 4,
  water: 5,
  wood: 6,
  ladder: 7,
  water_flow: 8,
  flower_red: 9,
  flower_yellow: 10,
  flower_blue: 11,
  flower_purple: 12,
  rope: 13,
  web_trampoline: 14,
  sleeping_bag: 15,
  leaves: 16,
  wood_wall: 17,
  wood_window: 18,
  wood_door: 19,
  wood_stairs: 20,
  sapling: 21,
  cloud: 22,
  flower_vase: 23,
  glow_mushroom: 24,
  firefly_lamp: 25,
  tree_trunk: 26,
};

export const PLACEABLE_BLOCK_ITEMS: ReadonlySet<ItemType> = new Set<ItemType>([
  'dirt',
  'sand',
  'stone',
  'water',
  'wood',
  'ladder',
  'flower_red',
  'flower_yellow',
  'flower_blue',
  'flower_purple',
  'rope',
  'web_trampoline',
  'sleeping_bag',
  'wood_wall',
  'wood_window',
  'wood_door',
  'wood_stairs',
  'sapling',
  'cloud',
  'flower_vase',
  'glow_mushroom',
  'firefly_lamp',
]);

export const CRAFTING_RECIPES: Record<RecipeId, RecipeDefinition> = {
  ladder: {
    id: 'ladder',
    inputs: { wood: 2 },
    output: { item: 'ladder', count: 2 },
  },
  wood_wall: {
    id: 'wood_wall',
    inputs: { wood: 1 },
    output: { item: 'wood_wall', count: 2 },
  },
  wood_window: {
    id: 'wood_window',
    inputs: { wood: 1 },
    output: { item: 'wood_window', count: 2 },
  },
  wood_door: {
    id: 'wood_door',
    inputs: { wood: 2 },
    output: { item: 'wood_door', count: 1 },
  },
  wood_stairs: {
    id: 'wood_stairs',
    inputs: { wood: 2 },
    output: { item: 'wood_stairs', count: 2 },
  },
  boomerang: {
    id: 'boomerang',
    inputs: { wood: 2 },
    output: { item: 'boomerang', count: 1 },
  },
  paint_red: {
    id: 'paint_red',
    inputs: { paint_base: 1, flower_red: 1 },
    output: { item: 'paint_red', count: 3 },
  },
  paint_yellow: {
    id: 'paint_yellow',
    inputs: { paint_base: 1, flower_yellow: 1 },
    output: { item: 'paint_yellow', count: 3 },
  },
  paint_blue: {
    id: 'paint_blue',
    inputs: { paint_base: 1, flower_blue: 1 },
    output: { item: 'paint_blue', count: 3 },
  },
  paint_purple: {
    id: 'paint_purple',
    inputs: { paint_base: 1, flower_purple: 1 },
    output: { item: 'paint_purple', count: 3 },
  },
};

export const RECIPE_ORDER: RecipeId[] = [
  'ladder',
  'wood_wall',
  'wood_window',
  'wood_door',
  'wood_stairs',
  'boomerang',
  'paint_red',
  'paint_yellow',
  'paint_blue',
  'paint_purple',
];

export const HOTBAR_SLOT_COUNT = 8;

export const DEFAULT_HOTBAR_SLOTS: ItemType[] = [
  'dirt',
  'stone',
  'wood',
  'wood_wall',
  'wood_stairs',
  'ladder',
  'water',
  'silk_balloon',
];

export const PASSIVE_INVENTORY_ITEMS: ReadonlySet<ItemType> = new Set<ItemType>([
  'flower_red',
  'flower_yellow',
  'flower_blue',
  'flower_purple',
  'paint_base',
  'silk_fan',
]);

export const INVENTORY_CATEGORIES: {
  id: 'blocks' | 'woodwork' | 'toys' | 'nature';
  items: ItemType[];
}[] = [
  { id: 'blocks', items: ['dirt', 'sand', 'stone', 'wood', 'water', 'cloud'] },
  { id: 'woodwork', items: ['wood_wall', 'wood_window', 'wood_door', 'wood_stairs', 'ladder'] },
  { id: 'toys', items: ['rope', 'web_trampoline', 'sleeping_bag', 'silk_balloon', 'firefly_lamp', 'boomerang', 'silk_fan'] },
  {
    id: 'nature',
    items: [
      'sapling',
      'flower_red',
      'flower_yellow',
      'flower_blue',
      'flower_purple',
      'flower_vase',
      'glow_mushroom',
      'paint_base',
      'paint_red',
      'paint_yellow',
      'paint_blue',
      'paint_purple',
    ],
  },
];

export const HOTBAR_BUILD_ITEMS: ItemType[] = [
  'dirt',
  'sand',
  'stone',
  'cloud',
  'wood',
  'sapling',
  'wood_wall',
  'wood_window',
  'wood_door',
  'wood_stairs',
  'ladder',
  'rope',
  'water',
  'web_trampoline',
  'sleeping_bag',
  'silk_balloon',
];

export const HOTBAR_EXTRA_ITEMS: ItemType[] = [
  'flower_red',
  'flower_yellow',
  'flower_blue',
  'flower_purple',
  'paint_base',
  'silk_fan',
  'boomerang',
];

export const HOTBAR_ITEMS: ItemType[] = [...HOTBAR_BUILD_ITEMS, ...HOTBAR_EXTRA_ITEMS];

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

export const STARTER_INVENTORY: Partial<Record<ItemType, number>> = {};

export function isWaterBlock(block: BlockType): boolean {
  return block === 'water' || block === 'water_flow';
}

export function isFlowerBlock(block: BlockType): boolean {
  return (
    block === 'flower_red' ||
    block === 'flower_yellow' ||
    block === 'flower_blue' ||
    block === 'flower_purple'
  );
}

export function isSolidBlock(block: BlockType): boolean {
  return (
    block !== 'air' &&
    block !== 'water' &&
    block !== 'water_flow' &&
    block !== 'ladder' &&
    block !== 'rope' &&
    block !== 'web_trampoline' &&
    block !== 'sleeping_bag' &&
    block !== 'leaves' &&
    block !== 'sapling' &&
    block !== 'glow_mushroom' &&
    block !== 'firefly_lamp' &&
    block !== 'flower_vase' &&
    !isFlowerBlock(block)
  );
}

/** Structural and decorative blocks that allow grass underneath to stay green (and regrow from dirt). */
export function preservesGrassBelow(block: BlockType): boolean {
  return (
    block === 'wood_wall' ||
    block === 'wood_window' ||
    block === 'wood_door' ||
    block === 'wood_stairs' ||
    block === 'web_trampoline' ||
    block === 'sleeping_bag' ||
    block === 'ladder' ||
    block === 'rope' ||
    block === 'sapling' ||
    block === 'flower_vase' ||
    block === 'glow_mushroom' ||
    block === 'firefly_lamp' ||
    isFlowerBlock(block)
  );
}

export function isBlockReplaceable(block: BlockType, incoming: BlockType): boolean {
  if (block === 'air') return true;
  if (incoming === 'water' && block === 'water_flow') return true;
  if (incoming !== 'ladder' && incoming !== 'water' && incoming !== 'water_flow' && (block === 'water' || block === 'water_flow')) {
    return true;
  }
  return false;
}
