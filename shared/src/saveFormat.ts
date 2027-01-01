import {
  DEFAULT_WORLD_CONFIG,
  mergeWorldConfig,
  type WorldConfig,
} from './config/worldConfig';
import {
  BLOCK_PALETTE,
  CHUNK_SIZE,
  SAVE_FORMAT_ID,
  SAVE_VERSION,
  WORLD_CHUNKS_X,
  WORLD_CHUNKS_Z,
  WORLD_HEIGHT,
} from './constants';
import { decodeChunkRLE, encodeChunkRLE } from './rle';
import type {
  Balloon,
  BlockRotation,
  BlockType,
  ChunkData,
  GlowCocoonState,
  NightBalloonState,
  PersonalSpider,
  PlayerState,
  SerializedChunk,
  SpinnenlandSaveFile,
  WorldSpider,
} from './types';
import { chunkIndex } from './worldGen';

export interface SaveableWorldState {
  seed: number;
  worldChunksX?: number;
  worldChunksZ?: number;
  chunks: Map<string, ChunkData>;
  players: PlayerState[];
  personalSpiders: PersonalSpider[];
  worldSpiders: WorldSpider[];
  balloons: Balloon[];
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
}

export interface DeserializedWorldState {
  seed: number;
  chunkSize: number;
  worldChunksX: number;
  worldChunksZ: number;
  worldHeight: number;
  palette: BlockType[];
  chunks: Map<string, ChunkData>;
  players: PlayerState[];
  personalSpiders: PersonalSpider[];
  worldSpiders: WorldSpider[];
  balloons: Balloon[];
  waterLevels: Record<string, number>;
  fountainStrengths: Record<string, 1 | 2 | 3>;
  blockColors: Record<string, string>;
  blockRotations: Record<string, BlockRotation>;
  openDoors: string[];
  nightMode: boolean;
  dayTime: number;
  dayCount: number;
  nightBalloon: NightBalloonState | null;
  glowCocoon: GlowCocoonState | null;
  worldConfig: WorldConfig;
  worldRevision: number;
}

export function serializeChunks(chunks: Map<string, ChunkData>): SerializedChunk[] {
  const result: SerializedChunk[] = [];
  for (const chunk of chunks.values()) {
    result.push({
      cx: chunk.cx,
      cz: chunk.cz,
      rle: encodeChunkRLE(chunk.blocks),
    });
  }
  result.sort((a, b) => a.cz - b.cz || a.cx - b.cx);
  return result;
}

export function serializeSave(state: SaveableWorldState): SpinnenlandSaveFile {
  let maxCx = -1;
  let maxCz = -1;
  for (const ch of state.chunks.values()) {
    if (ch.cx > maxCx) maxCx = ch.cx;
    if (ch.cz > maxCz) maxCz = ch.cz;
  }
  const worldChunksX = state.worldChunksX ?? (maxCx >= 0 ? maxCx + 1 : WORLD_CHUNKS_X);
  const worldChunksZ = state.worldChunksZ ?? (maxCz >= 0 ? maxCz + 1 : WORLD_CHUNKS_Z);
  return {
    format: SAVE_FORMAT_ID,
    version: SAVE_VERSION,
    seed: state.seed,
    chunkSize: CHUNK_SIZE,
    worldChunksX,
    worldChunksZ,
    worldHeight: WORLD_HEIGHT,
    palette: [...BLOCK_PALETTE],
    chunks: serializeChunks(state.chunks),
    players: state.players.map((p) => ({
      ...p,
      look: { ...p.look },
      inventory: (() => {
        const inv = { ...p.inventory };
        if (inv.ladder && inv.ladder > 0) {
          inv.rope = (inv.rope ?? 0) + inv.ladder;
          delete inv.ladder;
        }
        return inv;
      })(),
      moveTarget: p.moveTarget ? { ...p.moveTarget } : null,
    })),
    personalSpiders: state.personalSpiders.map((s) => ({ ...s })),
    worldSpiders: state.worldSpiders.map((s) => ({ ...s })),
    balloons: state.balloons.map((b) => ({ ...b })),
    waterLevels: state.waterLevels ? { ...state.waterLevels } : undefined,
    fountainStrengths: state.fountainStrengths ? { ...state.fountainStrengths } : undefined,
    blockColors: state.blockColors ? { ...state.blockColors } : undefined,
    blockRotations: state.blockRotations ? { ...state.blockRotations } : undefined,
    openDoors: state.openDoors ? [...state.openDoors] : undefined,
    nightMode: state.nightMode,
    dayTime: state.dayTime,
    dayCount: state.dayCount,
    nightBalloon: state.nightBalloon ? { ...state.nightBalloon, spiderIds: [...state.nightBalloon.spiderIds] } : null,
    glowCocoon: state.glowCocoon ? { ...state.glowCocoon } : null,
    worldConfig: state.worldConfig ? { ...state.worldConfig } : undefined,
    worldRevision: state.worldRevision,
    savedAt: new Date().toISOString(),
  };
}

export function validateSaveFile(input: unknown): asserts input is SpinnenlandSaveFile {
  if (!input || typeof input !== 'object') {
    throw new Error('Save file must be a JSON object');
  }
  const obj = input as Record<string, unknown>;
  if (obj.format !== SAVE_FORMAT_ID) {
    throw new Error(`Invalid save format: expected "${SAVE_FORMAT_ID}"`);
  }
  if (obj.version !== SAVE_VERSION) {
    throw new Error(`Unsupported save version: ${String(obj.version)}`);
  }
  if (typeof obj.seed !== 'number' || !Number.isFinite(obj.seed)) {
    throw new Error('Save file missing valid numeric seed');
  }
  if (
    typeof obj.chunkSize !== 'number' ||
    obj.chunkSize <= 0 ||
    typeof obj.worldChunksX !== 'number' ||
    obj.worldChunksX <= 0 ||
    typeof obj.worldChunksZ !== 'number' ||
    obj.worldChunksZ <= 0 ||
    typeof obj.worldHeight !== 'number' ||
    obj.worldHeight <= 0
  ) {
    throw new Error('Save file has invalid world dimensions');
  }
  if (!Array.isArray(obj.palette) || obj.palette.length === 0) {
    throw new Error('Save file missing block palette');
  }
  if (!Array.isArray(obj.chunks) || obj.chunks.length === 0) {
    throw new Error('Save file missing chunks');
  }
  for (const key of ['players', 'personalSpiders', 'worldSpiders', 'balloons'] as const) {
    if (!Array.isArray(obj[key])) {
      throw new Error(`Save file missing array "${key}"`);
    }
  }
}

export function deserializeSave(input: string | unknown): DeserializedWorldState {
  const parsed: unknown = typeof input === 'string' ? JSON.parse(input) : input;
  validateSaveFile(parsed);

  const expectedVolume = parsed.chunkSize * parsed.worldHeight * parsed.chunkSize;
  const chunks = new Map<string, ChunkData>();
  const paletteMap = new Map<number, number>();
  for (let i = 0; i < parsed.palette.length; i++) {
    const rawBlock = parsed.palette[i] as string;
    // Legacy save migration: map removed rubber_tree -> wood and ladder -> rope
    const block = (
      rawBlock === 'rubber_tree' ? 'wood' : rawBlock === 'ladder' ? 'rope' : rawBlock
    ) as BlockType;
    const targetIdx = BLOCK_PALETTE.indexOf(block);
    paletteMap.set(i, targetIdx >= 0 ? targetIdx : 0);
  }

  for (const sc of parsed.chunks) {
    const rawBlocks = decodeChunkRLE(sc.rle, expectedVolume, parsed.palette.length);
    const mapped = new Uint8Array(expectedVolume);
    for (let i = 0; i < rawBlocks.length; i++) {
      mapped[i] = paletteMap.get(rawBlocks[i]) ?? 0;
    }
    chunks.set(chunkIndex(sc.cx, sc.cz), {
      cx: sc.cx,
      cz: sc.cz,
      blocks: mapped,
    });
  }

  return {
    seed: parsed.seed,
    chunkSize: parsed.chunkSize,
    worldChunksX: parsed.worldChunksX,
    worldChunksZ: parsed.worldChunksZ,
    worldHeight: parsed.worldHeight,
    palette: [...BLOCK_PALETTE],
    chunks,
    players: parsed.players.map((p) => ({
      ...p,
      look: {
        skinColor: '#ffdcb8',
        hatStyle: 'cap',
        faceStyle: 'smile',
        ...p.look,
      },
      inventory: (() => {
        const inv = { ...p.inventory };
        if (inv.ladder && inv.ladder > 0) {
          inv.rope = (inv.rope ?? 0) + inv.ladder;
          delete inv.ladder;
        }
        return inv;
      })(),
      moveTarget: p.moveTarget ? { ...p.moveTarget } : null,
      inWater: Boolean(p.inWater),
      submerged: Boolean(p.submerged),
      connected: false,
      frozen: true,
    })),
    personalSpiders: parsed.personalSpiders.map((s) => ({
      ...s,
      level: s.level ?? 0,
      xp: s.xp ?? 0,
      mode: (s.mode as string) === 'stay' ? 'stay' : 'follow',
    })),
    worldSpiders: parsed.worldSpiders.map((s) => ({ ...s })),
    balloons: parsed.balloons.map((b) => ({ ...b })),
    waterLevels: parsed.waterLevels ? { ...parsed.waterLevels } : {},
    fountainStrengths: parsed.fountainStrengths ? { ...parsed.fountainStrengths } : {},
    blockColors: parsed.blockColors ? { ...parsed.blockColors } : {},
    blockRotations: parsed.blockRotations ? { ...parsed.blockRotations } : {},
    openDoors: Array.isArray(parsed.openDoors) ? [...parsed.openDoors] : [],
    nightMode: Boolean(parsed.nightMode),
    dayTime: typeof parsed.dayTime === 'number' ? parsed.dayTime : 0.15,
    dayCount: typeof parsed.dayCount === 'number' ? parsed.dayCount : 1,
    nightBalloon: parsed.nightBalloon ?? null,
    glowCocoon: parsed.glowCocoon ?? null,
    worldConfig: mergeWorldConfig(DEFAULT_WORLD_CONFIG, parsed.worldConfig),
    worldRevision:
      typeof parsed.worldRevision === 'number' && Number.isFinite(parsed.worldRevision) && parsed.worldRevision >= 0
        ? Math.floor(parsed.worldRevision)
        : 0,
  };
}
