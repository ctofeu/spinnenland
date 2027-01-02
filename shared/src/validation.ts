import { sanitizeWorldConfigPatch } from './config/worldConfig';
import type { ClientCommand } from './types';

const MAX_ID_LEN = 96;

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isOptFiniteNum(v: unknown): boolean {
  return v === undefined || isFiniteNum(v);
}

function isNonEmptyStr(v: unknown, maxLen = MAX_ID_LEN): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= maxLen;
}

function isOptBool(v: unknown): boolean {
  return v === undefined || typeof v === 'boolean';
}

const VALID_COLORS = new Set(['red', 'yellow', 'blue', 'purple', 'glow']);
const VALID_SPIDER_MODES = new Set(['follow', 'stay']);
const VALID_SPIDER_TASKS = new Set([
  'wood',
  'sleeping_bag',
  'rope',
  'silk_balloon',
  'silk_fan',
  'web_trampoline',
  'water',
  'paint_red',
  'paint_yellow',
  'paint_blue',
  'paint_purple',
  'paint_random',
  'firefly_lamp',
]);
const VALID_TRICKS = new Set(['frontflip', 'spin', 'star', 'exit']);
const VALID_HATS = new Set(['cap', 'crown', 'beanie', 'ears', 'none']);
const VALID_FACES = new Set(['smile', 'glasses', 'blush', 'star']);
const VALID_TARGET_TYPES = new Set([
  'block',
  'world_spider',
  'personal_spider',
  'balloon',
]);

/**
 * Runtime type-guard validating incoming client commands over WebSocket or WebRTC P2P.
 * Rejects malformed payloads safely without throwing.
 */
export function isValidClientCommand(input: unknown): input is ClientCommand {
  if (!input || typeof input !== 'object') return false;
  const o = input as Record<string, unknown>;
  if (typeof o.type !== 'string') return false;

  switch (o.type) {
    case 'moveTo':
      return (
        isFiniteNum(o.x) &&
        isFiniteNum(o.y) &&
        isFiniteNum(o.z) &&
        isOptFiniteNum(o.speedScale) &&
        isOptBool(o.avoidChasms)
      );
    case 'stopMove':
    case 'dismountBalloon':
    case 'deployBalloon':
    case 'callSpider':
    case 'petSpider':
    case 'releaseSpider':
      return true;
    case 'moveDir':
      return (
        isFiniteNum(o.dx) &&
        isFiniteNum(o.dz) &&
        isOptBool(o.preserveYaw) &&
        isOptFiniteNum(o.forward) &&
        isOptFiniteNum(o.turn) &&
        isOptFiniteNum(o.facingYaw)
      );
    case 'move3d':
      return (
        isFiniteNum(o.dx) &&
        isFiniteNum(o.dy) &&
        isFiniteNum(o.dz) &&
        isOptBool(o.step) &&
        isOptFiniteNum(o.facingYaw)
      );
    case 'doubleClickJump':
      return isOptFiniteNum(o.dirX) && isOptFiniteNum(o.dirZ);
    case 'performAirTrick':
      return (
        typeof o.trick === 'string' &&
        VALID_TRICKS.has(o.trick) &&
        isOptFiniteNum(o.dirX) &&
        isOptFiniteNum(o.dirZ)
      );
    case 'placeBlock':
      return (
        isFiniteNum(o.x) &&
        isFiniteNum(o.y) &&
        isFiniteNum(o.z) &&
        isNonEmptyStr(o.item, 40) &&
        (o.rotation === undefined ||
          o.rotation === 0 ||
          o.rotation === 1 ||
          o.rotation === 2 ||
          o.rotation === 3) &&
        isOptBool(o.buildDown)
      );
    case 'placeBalloon':
      return (
        isFiniteNum(o.x) &&
        isFiniteNum(o.y) &&
        isFiniteNum(o.z) &&
        o.kind === 'silk'
      );
    case 'mineBlock':
      return isFiniteNum(o.x) && isFiniteNum(o.y) && isFiniteNum(o.z);
    case 'interact':
      return (
        isFiniteNum(o.x) &&
        isFiniteNum(o.y) &&
        isFiniteNum(o.z) &&
        (o.targetType === undefined ||
          (typeof o.targetType === 'string' && VALID_TARGET_TYPES.has(o.targetType))) &&
        (o.targetId === undefined || isNonEmptyStr(o.targetId))
      );
    case 'craft':
      return isNonEmptyStr(o.recipeId, 40);
    case 'setLook':
      return (
        isOptFiniteNum(o.colorIndex) &&
        (o.bodyColor === undefined || isNonEmptyStr(o.bodyColor, 16)) &&
        (o.accentColor === undefined || isNonEmptyStr(o.accentColor, 16)) &&
        (o.skinColor === undefined || isNonEmptyStr(o.skinColor, 16)) &&
        (o.hatStyle === undefined || (typeof o.hatStyle === 'string' && VALID_HATS.has(o.hatStyle))) &&
        (o.faceStyle === undefined || (typeof o.faceStyle === 'string' && VALID_FACES.has(o.faceStyle)))
      );
    case 'setSpiderMode':
      return typeof o.mode === 'string' && VALID_SPIDER_MODES.has(o.mode);
    case 'commandSpiderWork':
      return (
        isOptBool(o.loop) &&
        (o.task === undefined || (typeof o.task === 'string' && VALID_SPIDER_TASKS.has(o.task)))
      );
    case 'setSpiderLoop':
      return typeof o.loop === 'boolean';
    case 'feedSpider':
      return isNonEmptyStr(o.spiderId) && isNonEmptyStr(o.flower, 40);
    case 'smellFlower':
      return isNonEmptyStr(o.flower, 40);
    case 'paint':
      return (
        (o.targetType === 'block' || o.targetType === 'balloon') &&
        isFiniteNum(o.x) &&
        isFiniteNum(o.y) &&
        isFiniteNum(o.z) &&
        (o.targetId === undefined || isNonEmptyStr(o.targetId)) &&
        typeof o.color === 'string' &&
        VALID_COLORS.has(o.color)
      );
    case 'throwBoomerang':
      return isFiniteNum(o.dirX) && isFiniteNum(o.dirY) && isFiniteNum(o.dirZ);
    case 'collectBalloon':
      return isNonEmptyStr(o.balloonId);
    case 'setBedtimeMode':
      return o.dusks === 0 || o.dusks === 1 || o.dusks === 2;
    case 'updateWorldConfig':
      return Boolean(
        o.patch &&
          typeof o.patch === 'object' &&
          !Array.isArray(o.patch) &&
          Object.keys(sanitizeWorldConfigPatch(o.patch)).length > 0
      );
    case 'spiderCleanup':
      return (
        Array.isArray(o.targets) &&
        o.targets.length <= 200 &&
        o.targets.every(
          (t) =>
            t &&
            typeof t === 'object' &&
            isFiniteNum((t as Record<string, unknown>).x) &&
            isFiniteNum((t as Record<string, unknown>).y) &&
            isFiniteNum((t as Record<string, unknown>).z)
        )
      );
    default:
      return false;
  }
}
