import {
  ACCENT_COLORS,
  ALLOWED_WORLD_SIZES,
  BODY_COLORS,
  CRAFTING_RECIPES,
  DEFAULT_HOTBAR_SLOTS,
  FACE_STYLES,
  HAT_STYLES,
  INVENTORY_CATEGORIES,
  PASSIVE_INVENTORY_ITEMS,
  PLAYER_PALETTE,
  RECIPE_ORDER,
  SKIN_TONES,
  SPIDER_COLORS,
  SPIDER_COLOR_HEX,
  SPIDER_WORK_SPECS,
  randomWorldSeed,
} from '@shared/constants';

const ITEM_LABELS: Record<ItemType, string> = {
  dirt: 'Erde (bewächst sich von selbst mit Gras)',
  sand: 'Sand',
  stone: 'Stein',
  water: 'Sprudelquelle (Klick = Stärke 1–3)',
  wood: 'Holz',
  ladder: 'Leiter',
  silk_balloon: 'Ballon',
  silk_fan: 'Seiden-Fächer (für Flug in der Luft)',
  flower_red: 'Rote Blume (für rote Spinne)',
  flower_yellow: 'Gelbe Blume (für gelbe Spinne)',
  flower_blue: 'Blaue Blume (für blaue Spinne)',
  flower_purple: 'Lila Blume (für lila Spinne)',
  rope: 'Kletter-Seil',
  web_trampoline: 'Hüpf-Netz (Trampolin)',
  sleeping_bag: 'Schlafsack',
  paint_base: 'Farbbasis (für Farben mischen)',
  paint_red: 'Rote Farbe',
  paint_yellow: 'Gelbe Farbe',
  paint_blue: 'Blaue Farbe',
  paint_purple: 'Lila Farbe',
  wood_wall: 'Holz-Wand',
  wood_window: 'Holz-Fenster',
  wood_door: 'Holz-Tür (Klick = Auf/Zu)',
  wood_stairs: 'Holz-Treppe',
  boomerang: 'Boomerang (werfen — lässt Ballons zerplatzen!)',
  sapling: 'Baum-Setzling (auf Gras/Erde pflanzen — wächst zum Baum!)',
  cloud: 'Wolke (begehbar — flieg mit dem Ballon hinauf!)',
};

const TOOL_LABELS: Record<ToolType, string> = {
  hand: 'Hand (Interagieren)',
  pickaxe: 'Spitzhacke (Stein)',
  shovel: 'Schaufel (Erde/Gras/Sand)',
  axe: 'Axt (Holz)',
};

function recipeTooltip(recipeId: RecipeId, ready: boolean): string {
  const def = CRAFTING_RECIPES[recipeId];
  const needs = Object.entries(def.inputs)
    .map(([k, n]) => `${n}× ${ITEM_LABELS[k as ItemType]}`)
    .join(' + ');
  const out = `${def.output.count > 1 ? `${def.output.count}× ` : ''}${ITEM_LABELS[def.output.item]}`;
  return ready ? `Basteln: ${out} (${needs})` : `Braucht ${needs} → ${out}`;
}
import type {
  CameraMode,
  ControlMode,
  FaceStyle,
  HatStyle,
  ItemType,
  PlayerLook,
  RecipeId,
  SpiderColor,
  SpiderMode,
  SpiderRole,
  SpiderWorkState,
  ToolType,
} from '@shared/types';

function renderMiniAvatarSvg(look: PlayerLook): string {
  const skin = look.skinColor ?? '#ffdcb8';
  const hat = look.hatStyle ?? 'cap';
  const face = look.faceStyle ?? 'smile';
  let hatSvg = '';
  if (hat === 'cap') {
    hatSvg = `<rect x="7" y="4" width="18" height="5" rx="2" fill="${look.accentColor}"/><rect x="10" y="7" width="15" height="2.5" rx="1" fill="${look.accentColor}"/>`;
  } else if (hat === 'crown') {
    hatSvg = `<path d="M8 9V4l4 3 4-4 4 4 4-3v5z" fill="#ffd54f" stroke="#d99a00" stroke-width="0.8"/>`;
  } else if (hat === 'beanie') {
    hatSvg = `<rect x="7" y="4" width="18" height="6" rx="4" fill="${look.accentColor}"/><circle cx="16" cy="3.2" r="2.2" fill="${look.bodyColor}"/>`;
  } else if (hat === 'ears') {
    hatSvg = `<rect x="8" y="6" width="16" height="3.5" rx="1.5" fill="${look.accentColor}"/><rect x="8.5" y="1.5" width="4" height="6" rx="2" fill="${look.accentColor}"/><rect x="19.5" y="1.5" width="4" height="6" rx="2" fill="${look.accentColor}"/>`;
  }
  let faceSvg = `<circle cx="13" cy="13" r="1.3" fill="#2a2018"/><circle cx="19" cy="13" r="1.3" fill="#2a2018"/><path d="M13.5 16q2.5 2 5 0" stroke="#2a2018" stroke-width="1.3" fill="none" stroke-linecap="round"/>`;
  if (face === 'glasses') {
    faceSvg = `<rect x="10.5" y="11" width="5" height="4" rx="1" fill="none" stroke="#37474f" stroke-width="1.4"/><rect x="16.5" y="11" width="5" height="4" rx="1" fill="none" stroke="#37474f" stroke-width="1.4"/><line x1="15.5" y1="13" x2="16.5" y2="13" stroke="#37474f" stroke-width="1.4"/><path d="M13.5 16.5q2.5 1.8 5 0" stroke="#2a2018" stroke-width="1.2" fill="none" stroke-linecap="round"/>`;
  } else if (face === 'blush') {
    faceSvg += `<circle cx="10.8" cy="15.2" r="1.5" fill="#ff8a80" opacity="0.8"/><circle cx="21.2" cy="15.2" r="1.5" fill="#ff8a80" opacity="0.8"/>`;
  } else if (face === 'star') {
    faceSvg += `<circle cx="21.3" cy="15.2" r="1.6" fill="#ffca28"/>`;
  }
  return `<svg viewBox="0 0 32 32"><rect x="10" y="25" width="5" height="6" rx="1.5" fill="${look.accentColor}"/><rect x="17" y="25" width="5" height="6" rx="1.5" fill="${look.accentColor}"/><rect x="6" y="19" width="20" height="8" rx="3" fill="${look.bodyColor}"/><rect x="9" y="8" width="14" height="12" rx="3" fill="${skin}"/>${hatSvg}${faceSvg}</svg>`;
}

const HAT_LABELS: Record<HatStyle, string> = {
  cap: 'Hut: Schirmkappe',
  crown: 'Hut: Krone',
  beanie: 'Hut: Bommelmütze',
  ears: 'Hut: Öhrchen',
  none: 'Kein Hut',
};

const FACE_LABELS: Record<FaceStyle, string> = {
  smile: 'Gesicht: Lächeln',
  glasses: 'Gesicht: Brille',
  blush: 'Gesicht: Rote Bäckchen',
  star: 'Gesicht: Stern',
};

function hatIconSvg(hat: HatStyle): string {
  switch (hat) {
    case 'cap':
      return `<svg viewBox="0 0 32 32"><path d="M6 18a10 10 0 0 1 20 0v2H6z" fill="#ff7043"/><rect x="14" y="18" width="14" height="4" rx="2" fill="#e64a19"/></svg>`;
    case 'crown':
      return `<svg viewBox="0 0 32 32"><path d="M5 23V11l6 5 5-8 5 8 6-5v12z" fill="#ffd54f" stroke="#d99a00" stroke-width="1.5"/></svg>`;
    case 'beanie':
      return `<svg viewBox="0 0 32 32"><circle cx="16" cy="8" r="4" fill="#ff7043"/><path d="M6 21a10 10 0 0 1 20 0z" fill="#29b6f6"/><rect x="5" y="19" width="22" height="5" rx="2.5" fill="#0288d1"/></svg>`;
    case 'ears':
      return `<svg viewBox="0 0 32 32"><rect x="7" y="6" width="6" height="14" rx="3" fill="#ec407a"/><rect x="19" y="6" width="6" height="14" rx="3" fill="#ec407a"/><rect x="5" y="18" width="22" height="6" rx="3" fill="#f48fb1"/></svg>`;
    case 'none':
      return `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="10" fill="none" stroke="#9e9e9e" stroke-width="2.5"/><path d="M9 23L23 9" stroke="#9e9e9e" stroke-width="2.5" stroke-linecap="round"/></svg>`;
  }
}

function faceIconSvg(face: FaceStyle): string {
  switch (face) {
    case 'smile':
      return `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="11" fill="#ffdcb8"/><circle cx="12" cy="14" r="1.8" fill="#2a2018"/><circle cx="20" cy="14" r="1.8" fill="#2a2018"/><path d="M11.5 19q4.5 4 9 0" stroke="#2a2018" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;
    case 'glasses':
      return `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="11" fill="#ffdcb8"/><rect x="8" y="11" width="7" height="6" rx="1.5" fill="none" stroke="#37474f" stroke-width="2"/><rect x="17" y="11" width="7" height="6" rx="1.5" fill="none" stroke="#37474f" stroke-width="2"/><line x1="15" y1="14" x2="17" y2="14" stroke="#37474f" stroke-width="2"/></svg>`;
    case 'blush':
      return `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="11" fill="#ffdcb8"/><circle cx="12" cy="14" r="1.8" fill="#2a2018"/><circle cx="20" cy="14" r="1.8" fill="#2a2018"/><circle cx="10" cy="18" r="2.6" fill="#ff8a80" opacity="0.8"/><circle cx="22" cy="18" r="2.6" fill="#ff8a80" opacity="0.8"/></svg>`;
    case 'star':
      return `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="11" fill="#ffdcb8"/><circle cx="12" cy="14" r="1.8" fill="#2a2018"/><circle cx="20" cy="14" r="1.8" fill="#2a2018"/><path d="M21 17l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.2-2.4 1.2.5-2.6-1.9-1.8 2.6-.4z" fill="#ffb300"/></svg>`;
  }
}

function itemSvg(item: ItemType): string {
  switch (item) {
    case 'dirt':
      return `<svg viewBox="0 0 32 32"><rect x="4" y="6" width="24" height="22" rx="4" fill="#9c6b43"/><circle cx="11" cy="14" r="2" fill="#7c512d"/><circle cx="21" cy="20" r="2.2" fill="#7c512d"/></svg>`;
    case 'sand':
      return `<svg viewBox="0 0 32 32"><rect x="4" y="6" width="24" height="22" rx="4" fill="#efd28d"/><circle cx="12" cy="15" r="1.8" fill="#cfa959"/><circle cx="20" cy="21" r="1.8" fill="#cfa959"/></svg>`;
    case 'stone':
      return `<svg viewBox="0 0 32 32"><rect x="4" y="6" width="24" height="22" rx="4" fill="#8d969c"/><rect x="8" y="10" width="8" height="6" rx="1" fill="#aab3b9"/><rect x="16" y="18" width="8" height="6" rx="1" fill="#6e777d"/></svg>`;
    case 'water':
      return `<svg viewBox="0 0 32 32"><rect x="6" y="19" width="20" height="9" rx="3" fill="#78909c"/><rect x="8" y="21" width="16" height="4" rx="1.5" fill="#29b6f6"/><path d="M16 21V9" stroke="#4fc3f7" stroke-width="3.2" stroke-linecap="round"/><path d="M16 10q-5-5-9 4" stroke="#80deea" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M16 10q5-5 9 4" stroke="#80deea" stroke-width="2.4" fill="none" stroke-linecap="round"/><circle cx="16" cy="7" r="2.2" fill="#e0f7fa"/></svg>`;
    case 'wood':
      return `<svg viewBox="0 0 32 32"><rect x="9" y="13" width="14" height="15" rx="2" fill="#9e6b3f"/><circle cx="16" cy="11" r="8" fill="#59a63d"/></svg>`;
    case 'ladder':
      return `<svg viewBox="0 0 32 32"><path d="M10 4v24M22 4v24M10 9h12M10 16h12M10 23h12" stroke="#b97a45" stroke-width="3.4" stroke-linecap="round"/></svg>`;
    case 'silk_balloon':
      return `<svg viewBox="0 0 32 32"><ellipse cx="16" cy="12" rx="9" ry="10" fill="#9b8cff"/><circle cx="13" cy="9" r="2.2" fill="#e1bee7"/><path d="M16 22v6" stroke="#666" stroke-width="2"/><path d="M14 22h4l-2 2.5z" fill="#7e57c2"/></svg>`;
    case 'silk_fan':
      return `<svg viewBox="0 0 32 32"><path d="M16 23L4 12a16 16 0 0 1 24 0z" fill="#f3e5f5" stroke="#7e57c2" stroke-width="2" stroke-linejoin="round"/><path d="M16 23L10 9.5M16 23V8M16 23L22 9.5" stroke="#b39ddb" stroke-width="1.6" stroke-linecap="round"/><rect x="14.6" y="22" width="2.8" height="7" rx="1.4" fill="#8d6e63"/></svg>`;
    case 'flower_red':
      return `<svg viewBox="0 0 32 32"><path d="M16 15v14M16 23l-5-3M16 21l5-3" stroke="#43a047" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="10" r="7" fill="#ef5350"/><circle cx="16" cy="10" r="3" fill="#ffeb3b"/></svg>`;
    case 'flower_yellow':
      return `<svg viewBox="0 0 32 32"><path d="M16 15v14M16 23l-5-3M16 21l5-3" stroke="#43a047" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="10" r="7" fill="#ffca28"/><circle cx="16" cy="10" r="3" fill="#ff8f00"/></svg>`;
    case 'flower_blue':
      return `<svg viewBox="0 0 32 32"><path d="M16 15v14M16 23l-5-3M16 21l5-3" stroke="#43a047" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="10" r="7" fill="#42a5f5"/><circle cx="16" cy="10" r="3" fill="#e1f5fe"/></svg>`;
    case 'flower_purple':
      return `<svg viewBox="0 0 32 32"><path d="M16 15v14M16 23l-5-3M16 21l5-3" stroke="#43a047" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="10" r="7" fill="#ab47bc"/><circle cx="16" cy="10" r="3" fill="#ffe082"/></svg>`;
    case 'rope':
      return `<svg viewBox="0 0 32 32"><path d="M16 4v24" stroke="#c89d54" stroke-width="5" stroke-linecap="round"/><path d="M13 8l6 4M13 14l6 4M13 20l6 4" stroke="#8d6e3f" stroke-width="2" stroke-linecap="round"/></svg>`;
    case 'web_trampoline':
      return `<svg viewBox="0 0 32 32"><ellipse cx="16" cy="17" rx="12" ry="7" fill="rgba(255,255,255,0.85)" stroke="#7e57c2" stroke-width="2.2"/><path d="M16 10v14M4 17h24M8 12l16 10M24 12L8 22" stroke="#b39ddb" stroke-width="1.5"/></svg>`;
    case 'sleeping_bag':
      return `<svg viewBox="0 0 32 32"><rect x="4" y="11" width="24" height="14" rx="5" fill="#5c6bc0"/><rect x="6" y="13" width="7" height="10" rx="2.5" fill="#fff9c4"/><path d="M13 13h11v10H13z" fill="#7986cb" opacity="0.7"/></svg>`;
    case 'paint_base':
      return `<svg viewBox="0 0 32 32"><rect x="7" y="12" width="18" height="15" rx="3" fill="#eceff1" stroke="#607d8b" stroke-width="2"/><path d="M7 13h18v4c-3 2-5-2-9 0s-6 2-9 0z" fill="#ffffff"/><path d="M10 10h12" stroke="#607d8b" stroke-width="2.5" stroke-linecap="round"/></svg>`;
    case 'paint_red':
      return `<svg viewBox="0 0 32 32"><rect x="7" y="12" width="18" height="15" rx="3" fill="#ef5350" stroke="#b71c1c" stroke-width="2"/><path d="M7 13h18v4c-3 2-5-2-9 0s-6 2-9 0z" fill="#ffcdd2"/><path d="M10 10h12" stroke="#b71c1c" stroke-width="2.5" stroke-linecap="round"/></svg>`;
    case 'paint_yellow':
      return `<svg viewBox="0 0 32 32"><rect x="7" y="12" width="18" height="15" rx="3" fill="#ffca28" stroke="#f57f17" stroke-width="2"/><path d="M7 13h18v4c-3 2-5-2-9 0s-6 2-9 0z" fill="#fff9c4"/><path d="M10 10h12" stroke="#f57f17" stroke-width="2.5" stroke-linecap="round"/></svg>`;
    case 'paint_blue':
      return `<svg viewBox="0 0 32 32"><rect x="7" y="12" width="18" height="15" rx="3" fill="#42a5f5" stroke="#0d47a1" stroke-width="2"/><path d="M7 13h18v4c-3 2-5-2-9 0s-6 2-9 0z" fill="#bbdefb"/><path d="M10 10h12" stroke="#0d47a1" stroke-width="2.5" stroke-linecap="round"/></svg>`;
    case 'paint_purple':
      return `<svg viewBox="0 0 32 32"><rect x="7" y="12" width="18" height="15" rx="3" fill="#ab47bc" stroke="#4a148c" stroke-width="2"/><path d="M7 13h18v4c-3 2-5-2-9 0s-6 2-9 0z" fill="#e1bee7"/><path d="M10 10h12" stroke="#4a148c" stroke-width="2.5" stroke-linecap="round"/></svg>`;
    case 'wood_wall':
      return `<svg viewBox="0 0 32 32"><rect x="5" y="5" width="22" height="22" rx="3" fill="#c4925c" stroke="#7c512d" stroke-width="2"/><path d="M5 12h22M5 19h22" stroke="#7c512d" stroke-width="2"/></svg>`;
    case 'wood_window':
      return `<svg viewBox="0 0 32 32"><rect x="5" y="5" width="22" height="22" rx="3" fill="#b3e5fc" stroke="#8d5b32" stroke-width="3.2"/><path d="M16 5v22M5 16h22" stroke="#8d5b32" stroke-width="2.6"/></svg>`;
    case 'wood_door':
      return `<svg viewBox="0 0 32 32"><rect x="8" y="4" width="16" height="24" rx="2" fill="#9c6639" stroke="#6f4522" stroke-width="2"/><rect x="11" y="7" width="10" height="7" fill="none" stroke="#6f4522" stroke-width="1.6"/><circle cx="20" cy="17" r="1.8" fill="#ffd54f"/></svg>`;
    case 'wood_stairs':
      return `<svg viewBox="0 0 32 32"><path d="M4 27V18h10v-9h14v18z" fill="#ba8550" stroke="#7c512d" stroke-width="2" stroke-linejoin="round"/></svg>`;
    case 'boomerang':
      return `<svg viewBox="0 0 32 32"><path d="M7 22q2-14 18-16l1 5q-11 2-13 12z" fill="#c68e53" stroke="#7c512d" stroke-width="1.8" stroke-linejoin="round"/><path d="M22 6.4l3-.4 1 5-3 .5z" fill="#ff7043"/><path d="M7 22l6 1-.5 2.4-6-1z" fill="#ff7043"/></svg>`;
    case 'sapling':
      return `<svg viewBox="0 0 32 32"><rect x="14" y="16" width="4" height="12" rx="1" fill="#8d5b32"/><path d="M16 18q-9-2-9-9 7-1 9 5 2-6 9-5 0 7-9 9z" fill="#66bb6a" stroke="#2e7d32" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
    case 'cloud':
      return `<svg viewBox="0 0 32 32"><path d="M8 23h16a5 5 0 0 0 .5-10A7 7 0 0 0 11 11a5.5 5.5 0 0 0-3 12z" fill="#ffffff" stroke="#90caf9" stroke-width="2" stroke-linejoin="round"/></svg>`;
  }
}

function toolSvg(tool: ToolType): string {
  switch (tool) {
    case 'pickaxe':
      return `<svg viewBox="0 0 32 32"><path d="M8 24L21 11" stroke="#8d6e63" stroke-width="3.5" stroke-linecap="round"/><path d="M12 7c5-2 10 0 13 5l-4 2c-2-3-5-4-9-3z" fill="#607d8b"/></svg>`;
    case 'shovel':
      return `<svg viewBox="0 0 32 32"><path d="M9 23L20 12" stroke="#8d6e63" stroke-width="3.5" stroke-linecap="round"/><path d="M19 7l6 6-4 5-6-6z" fill="#78909c"/></svg>`;
    case 'axe':
      return `<svg viewBox="0 0 32 32"><path d="M9 25L21 9" stroke="#8d6e63" stroke-width="3.5" stroke-linecap="round"/><path d="M15 7l8 4-3 7-6-4z" fill="#78909c"/></svg>`;
    default:
      return `<svg viewBox="0 0 32 32"><circle cx="16" cy="17" r="7" fill="#ffcc80"/><path d="M11 13V8M15 11V6M19 11V7M22 14v-4" stroke="#ffcc80" stroke-width="3" stroke-linecap="round"/></svg>`;
  }
}

const ICONS = {
  oneBtn: `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="10" fill="none" stroke="currentColor" stroke-width="2.5"/><circle cx="16" cy="16" r="4.5" fill="currentColor"/></svg>`,
  multiBtn: `<svg viewBox="0 0 32 32"><rect x="4" y="4" width="10" height="10" rx="3" fill="currentColor"/><rect x="18" y="4" width="10" height="10" rx="3" fill="currentColor"/><rect x="4" y="18" width="10" height="10" rx="3" fill="currentColor"/><rect x="18" y="18" width="10" height="10" rx="3" fill="currentColor"/></svg>`,
  camFollow: `<svg viewBox="0 0 32 32"><rect x="4" y="9" width="18" height="14" rx="4" fill="currentColor"/><path d="M22 13l6-3v12l-6-3z" fill="currentColor"/></svg>`,
  camFree: `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="9" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M16 3v5M16 24v5M3 16h5M24 16h5" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>`,
  camReset: `<svg viewBox="0 0 32 32"><path d="M24 14A8.5 8.5 0 1 0 22 22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M24 8v6h-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  spider: `<svg viewBox="0 0 32 32"><circle cx="16" cy="17" r="6" fill="#5d4a66"/><circle cx="13.5" cy="15.5" r="1.5" fill="#fff"/><circle cx="18.5" cy="15.5" r="1.5" fill="#fff"/><path d="M10 15L4 11M10 18L4 19M10 21L5 25M22 15l6-4M22 18l6 1M22 21l5 4" stroke="#3b2f42" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  soundOn: `<svg viewBox="0 0 32 32"><path d="M6 12h6l7-5v18l-7-5H6z" fill="currentColor"/><path d="M23 11q4 5 0 10" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>`,
  soundOff: `<svg viewBox="0 0 32 32"><path d="M6 12h6l7-5v18l-7-5H6z" fill="currentColor"/><path d="M22 12l6 8M28 12l-6 8" stroke="#e53935" stroke-width="2.8" stroke-linecap="round"/></svg>`,
  save: `<svg viewBox="0 0 32 32"><path d="M7 5h14l5 5v17H7z" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/><rect x="11" y="17" width="10" height="8" fill="currentColor"/><rect x="11" y="7" width="8" height="5" fill="currentColor"/></svg>`,
  load: `<svg viewBox="0 0 32 32"><path d="M4 10h9l3 3h12v13H4z" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/><path d="M16 21v-7M12 17l4-4 4 4" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  qr: `<svg viewBox="0 0 32 32"><rect x="4" y="4" width="10" height="10" rx="1" fill="none" stroke="currentColor" stroke-width="2.5"/><rect x="18" y="4" width="10" height="10" rx="1" fill="none" stroke="currentColor" stroke-width="2.5"/><rect x="4" y="18" width="10" height="10" rx="1" fill="none" stroke="currentColor" stroke-width="2.5"/><rect x="19" y="19" width="4" height="4" fill="currentColor"/><rect x="24" y="24" width="4" height="4" fill="currentColor"/></svg>`,
  cleanup: `<svg viewBox="0 0 32 32"><path d="M12 6h8M6 10h20M9 10l2 16h10l2-16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  close: `<svg viewBox="0 0 32 32"><path d="M8 8l16 16M24 8L8 24" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/></svg>`,
  interact: `<svg viewBox="0 0 32 32"><circle cx="16" cy="17" r="7" fill="currentColor"/><path d="M11 13V8M15 11V6M19 11V7M22 14v-4" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`,
  mine: `<svg viewBox="0 0 32 32"><path d="M7 25L21 11" stroke="#8d6e63" stroke-width="3.5" stroke-linecap="round"/><path d="M11 7c6-2 11 0 14 6l-4 2c-2-3-5-4-10-3z" fill="currentColor"/></svg>`,
  jump: `<svg viewBox="0 0 32 32"><path d="M16 25V9M8 16l8-8 8 8" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  buildDown: `<svg viewBox="0 0 32 32"><path d="M7 7l17 17M24 12v12H12" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  arrowUp: `<svg viewBox="0 0 32 32"><path d="M16 24V8M9 15l7-7 7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  arrowDown: `<svg viewBox="0 0 32 32"><path d="M16 8v16M9 17l7 7 7-7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  arrowLeft: `<svg viewBox="0 0 32 32"><path d="M24 16H8M15 9l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  arrowRight: `<svg viewBox="0 0 32 32"><path d="M8 16h16M17 9l7 7-7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  noSelect: `<svg viewBox="0 0 32 32"><path d="M9 6l14 10-6 1 3 8-3 1-3-8-5 4z" fill="currentColor"/></svg>`,
  info: `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="11" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="16" cy="11" r="1.8" fill="currentColor"/><path d="M16 15.5v7" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/></svg>`,
};

export interface HudCallbacks {
  onSelectItem(item: ItemType | null): void;
  onSelectBrush(color: SpiderColor | null): void;
  onToggleControlMode(): void;
  onToggleBuildDown(): void;
  onToggleCameraMode(): void;
  onResetCamera(): void;
  onSetLook(patch: Partial<PlayerLook>): void;
  onCallSpider(): void;
  onPetSpider(): void;
  onSetSpiderMode(mode: SpiderMode): void;
  onCommandSpiderWork(): void;
  onReleaseSpider(): void;
  onToggleMute(): void;
  onCraft(recipeId: RecipeId): void;
  onExportSave(): void;
  onImportSave(file: File): void;
  onOpenQr(): void;
  onCleanupDisconnected(): void;
  onNewWorld(opts: { seed: number; sizeChunks: number; walkableClouds: boolean }): void;
  onJump(): void;
  onMoveDir(dx: number, dz: number): void;
  onMove3d(dx: number, dy: number, dz: number, step?: boolean): void;
  onDismountBalloon(): void;
}

export interface HudRenderState {
  selectedItem: ItemType | null;
  activeBrushColor: SpiderColor | null;
  inventory: Partial<Record<ItemType, number>>;
  availableRecipes: RecipeId[];
  controlMode: ControlMode;
  buildDownMode: boolean;
  cameraMode: CameraMode;
  isTouchDevice: boolean;
  mouseLookActive: boolean;
  colorIndex: number;
  playerLook: PlayerLook;
  hasPersonalSpider: boolean;
  spiderLevel: number;
  spiderMode: SpiderMode;
  spiderColorHex: string | null;
  spiderRole?: SpiderRole;
  spiderWorkState?: SpiderWorkState;
  spiderWorkProgress?: number;
  hasSilkFan: boolean;
  autoTool: ToolType;
  muted: boolean;
  sessionMode: 'local' | 'lan' | 'p2p-host' | 'p2p-client';
  sessionConnected: boolean;
  peerCount: number;
  roomCode: string;
  joinUrl: string;
  qrSvg: string;
  frozenCount: number;
  worldSeed: number;
  worldSizeChunks: number;
  walkableClouds: boolean;
  atChasmEdge: boolean;
}

/**
 * Pure icon-based HUD — strictly NO text menus (SPECS.md §1).
 * Uses only SVG icons, color tiles, badges, ghosts, and numeric counters.
 */
export class HudUI {
  private root: HTMLElement;
  private cb: HudCallbacks;

  private modeBtn!: HTMLButtonElement;
  private camBtn!: HTMLButtonElement;
  private colorBtn!: HTMLButtonElement;
  private spiderBtn!: HTMLButtonElement;
  private spiderBadge!: HTMLSpanElement;
  private muteBtn!: HTMLButtonElement;
  private qrBtn!: HTMLButtonElement;
  private cleanupBtn!: HTMLButtonElement;
  private cleanupBadge!: HTMLSpanElement;
  private netDot!: HTMLSpanElement;

  private buildDownBtn!: HTMLButtonElement;
  private brushBtn!: HTMLButtonElement;
  private brushPopover!: HTMLDivElement;
  private brushColorBtns = new Map<SpiderColor, { btn: HTMLButtonElement; badge: HTMLSpanElement }>();
  private toolWrap!: HTMLDivElement;
  private crosshairEl!: HTMLDivElement;
  private hotbarSlots: ItemType[] = [...DEFAULT_HOTBAR_SLOTS];
  private hotbarSlotEls: { btn: HTMLButtonElement; iconWrap: HTMLSpanElement; badge: HTMLSpanElement }[] = [];
  private invItemButtons = new Map<ItemType, { btn: HTMLButtonElement; badge: HTMLSpanElement }>();
  private invCategoryRows = new Map<'blocks' | 'woodwork' | 'toys' | 'nature', { row: HTMLDivElement; items: ItemType[] }>();
  private inventoryModal!: HTMLDivElement;
  private bagBtn!: HTMLButtonElement;
  private bagBadge!: HTMLSpanElement;
  private craftOpenBtn!: HTMLButtonElement;
  private craftOpenBadge!: HTMLSpanElement;
  private noneBtn!: HTMLButtonElement;
  private craftButtons = new Map<RecipeId, HTMLButtonElement>();
  private lastInventory: Partial<Record<ItemType, number>> = {};
  private hasSeenInventory = false;

  private multiPad!: HTMLDivElement;
  private dpadLeft!: HTMLDivElement;
  private chasmChip!: HTMLDivElement;
  private figureArrows!: HTMLDivElement;
  private landBtn!: HTMLButtonElement;
  private horizArrowBtns: { btn: HTMLButtonElement; label: string }[] = [];

  private mineRing!: SVGSVGElement;
  private mineCircle!: SVGCircleElement;

  private tooltipEl!: HTMLDivElement;
  private activeTooltipTarget: HTMLElement | null = null;
  private readyRecipes = new Set<RecipeId>();

  private customizerPopover!: HTMLDivElement;
  private spiderPopover!: HTMLDivElement;
  private spiderRoleBadge!: HTMLDivElement;
  private bodyCatIcon!: HTMLDivElement;
  private accentCatIcon!: HTMLDivElement;
  private skinCatIcon!: HTMLDivElement;
  private bodySwatches = new Map<string, HTMLButtonElement>();
  private accentSwatches = new Map<string, HTMLButtonElement>();
  private skinSwatches = new Map<string, HTMLButtonElement>();
  private hatBtns = new Map<HatStyle, HTMLButtonElement>();
  private faceBtns = new Map<FaceStyle, HTMLButtonElement>();
  private spiderModeToggleBtn!: HTMLButtonElement;
  private spiderWorkBtn!: HTMLButtonElement;
  private spiderModeCurrent: SpiderMode = 'follow';
  private activeArrowHeldCount = 0;
  private arrowScreenX: number | null = null;
  private arrowScreenY: number | null = null;

  private qrModal!: HTMLDivElement;
  private qrFrame!: HTMLDivElement;
  private roomCodePill!: HTMLDivElement;
  private qrLink!: HTMLAnchorElement;
  private infoModal!: HTMLDivElement;
  private worldGenSection!: HTMLDivElement;
  private worldMetaEl!: HTMLDivElement;
  private seedInput!: HTMLInputElement;
  private sizeBtns = new Map<number, HTMLButtonElement>();
  private cloudsCheckbox!: HTMLInputElement;
  private draftSizeChunks = 7;
  private lastSyncedWorldSeed: number | null = null;
  private fileInput!: HTMLInputElement;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.root = root;
    this.cb = callbacks;
    this.buildDom();
  }

  private makeBtn(html: string, onClick: () => void, cls = '', tooltip = ''): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `icon-btn ${cls}`.trim();
    btn.innerHTML = html;
    if (tooltip) this.setTooltip(btn, tooltip);
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  private setTooltip(el: HTMLElement, text: string): void {
    if (el.dataset.tooltip === text) return;
    el.dataset.tooltip = text;
    el.setAttribute('aria-label', text);
    if (this.activeTooltipTarget === el && this.tooltipEl) {
      this.tooltipEl.textContent = text;
      this.positionTooltip(el);
    }
  }

  private positionTooltip(target: HTMLElement): void {
    const rect = target.getBoundingClientRect();
    this.tooltipEl.classList.remove('hidden');
    const tipRect = this.tooltipEl.getBoundingClientRect();
    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(10, Math.min(window.innerWidth - tipRect.width - 10, left));
    let top = rect.top - tipRect.height - 10;
    if (top < 10) {
      top = Math.min(window.innerHeight - tipRect.height - 10, rect.bottom + 10);
    }
    this.tooltipEl.style.left = `${left}px`;
    this.tooltipEl.style.top = `${top}px`;
  }

  private hideTooltip(): void {
    this.activeTooltipTarget = null;
    if (this.tooltipEl) this.tooltipEl.classList.add('hidden');
  }

  private initTooltipListeners(): void {
    this.root.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse') return;
      const target = (e.target as HTMLElement | null)?.closest?.('[data-tooltip]') as HTMLElement | null;
      if (!target || !target.dataset.tooltip) return;
      this.activeTooltipTarget = target;
      this.tooltipEl.textContent = target.dataset.tooltip;
      this.positionTooltip(target);
    });
    this.root.addEventListener('pointerout', (e) => {
      if (!this.activeTooltipTarget) return;
      const related = (e.relatedTarget as HTMLElement | null)?.closest?.('[data-tooltip]') as HTMLElement | null;
      if (related !== this.activeTooltipTarget) {
        this.hideTooltip();
      }
    });
    this.root.addEventListener('pointerdown', () => this.hideTooltip());
  }

  private buildDom(): void {
    this.root.innerHTML = '';

    // TOP ROW
    const topRow = document.createElement('div');
    topRow.className = 'hud-row';

    const topLeft = document.createElement('div');
    topLeft.className = 'hud-group';

    this.modeBtn = this.makeBtn(ICONS.oneBtn, () => this.cb.onToggleControlMode(), '', '1-Button-Modus (einfach)');
    this.camBtn = this.makeBtn(ICONS.camFollow, () => this.cb.onToggleCameraMode(), '', 'Kamera folgt Figur');
    const resetBtn = this.makeBtn(ICONS.camReset, () => this.cb.onResetCamera(), '', 'Kamera hinter Figur zurücksetzen');
    this.colorBtn = this.makeBtn(
      renderMiniAvatarSvg(PLAYER_PALETTE[0]),
      () => {
        this.spiderPopover.classList.add('hidden');
        this.customizerPopover.classList.toggle('hidden');
      },
      'avatar-mini-btn',
      'Figur anpassen (Farben, Hut, Gesicht)'
    );

    this.spiderBtn = this.makeBtn(
      ICONS.spider,
      () => {
        this.customizerPopover.classList.add('hidden');
        this.spiderPopover.classList.add('hidden');
        this.cb.onCallSpider();
      },
      '',
      'Eigene Spinne herrufen'
    );
    this.spiderBadge = document.createElement('span');
    this.spiderBadge.className = 'count-badge zero';
    this.spiderBadge.textContent = '0/1';
    this.spiderBtn.appendChild(this.spiderBadge);

    topLeft.append(this.modeBtn, this.camBtn, resetBtn, this.colorBtn, this.spiderBtn);

    const topRight = document.createElement('div');
    topRight.className = 'hud-group';

    this.muteBtn = this.makeBtn(ICONS.soundOn, () => this.cb.onToggleMute(), '', 'Ton ausschalten');
    const saveBtn = this.makeBtn(ICONS.save, () => this.cb.onExportSave(), '', 'Welt speichern (.spinnenland.json)');

    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.json,.spinnenland.json';
    this.fileInput.className = 'hidden';
    this.fileInput.addEventListener('change', () => {
      const f = this.fileInput.files?.[0];
      if (f) this.cb.onImportSave(f);
      this.fileInput.value = '';
    });
    const loadBtn = this.makeBtn(ICONS.load, () => this.fileInput.click(), '', 'Welt laden (.spinnenland.json)');

    this.qrBtn = this.makeBtn(
      ICONS.qr,
      () => {
        this.cb.onOpenQr();
        this.qrModal.classList.remove('hidden');
      },
      '',
      'Mitspieler einladen (QR-Code & LAN-Link)'
    );
    this.netDot = document.createElement('span');
    this.netDot.className = 'status-dot local';
    this.qrBtn.appendChild(this.netDot);

    this.cleanupBtn = this.makeBtn(
      ICONS.cleanup,
      () => this.cb.onCleanupDisconnected(),
      'hidden',
      'Eingefrorene Spieler aufräumen'
    );
    this.cleanupBadge = document.createElement('span');
    this.cleanupBadge.className = 'count-badge';
    this.cleanupBtn.appendChild(this.cleanupBadge);

    const infoBtn = this.makeBtn(
      ICONS.info,
      () => {
        this.customizerPopover.classList.add('hidden');
        this.spiderPopover.classList.add('hidden');
        this.brushPopover.classList.add('hidden');
        this.inventoryModal.classList.add('hidden');
        this.qrModal.classList.add('hidden');
        this.infoModal.classList.toggle('hidden');
      },
      '',
      'Info, Lizenz (MIT), Impressum & Datenschutz'
    );

    topRight.append(this.muteBtn, saveBtn, loadBtn, this.qrBtn, this.cleanupBtn, infoBtn, this.fileInput);
    topRow.append(topLeft, topRight);

    // Chasm edge jump indicator (double-click icon)
    this.chasmChip = document.createElement('div');
    this.chasmChip.className = 'chasm-chip hidden';
    this.chasmChip.innerHTML = ICONS.jump;

    // Near-figure floating directional arrows (shown while flying a balloon)
    this.figureArrows = document.createElement('div');
    this.figureArrows.className = 'figure-arrows hidden';
    const makeFloatBtn = (
      svg: string,
      cls: string,
      dx: number,
      dy: number,
      dz: number,
      tooltip: string
    ): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `float-arrow-btn ${cls}`;
      b.innerHTML = svg;
      this.setTooltip(b, tooltip);
      let held = false;
      let downAt = 0;
      b.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        b.setPointerCapture?.(e.pointerId);
        held = true;
        this.activeArrowHeldCount++;
        downAt = performance.now();
        this.cb.onMove3d(dx, dy, dz, false);
      });
      const release = (e: PointerEvent) => {
        e.stopPropagation();
        if (held) {
          held = false;
          this.activeArrowHeldCount = Math.max(0, this.activeArrowHeldCount - 1);
          const isQuickTap = performance.now() - downAt < 220;
          this.cb.onMove3d(dx, dy, dz, isQuickTap ? true : false);
          if (!isQuickTap) {
            this.cb.onMove3d(0, 0, 0, false);
          }
        }
      };
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      return b;
    };
    this.landBtn = this.makeBtn(ICONS.close, () => this.cb.onDismountBalloon(), 'float-arrow-btn pos-land', 'Vom Ballon absteigen');
    const arrowN = makeFloatBtn(ICONS.arrowUp, 'pos-n', 0, 0, -1, 'Vorwärts fliegen');
    const arrowS = makeFloatBtn(ICONS.arrowDown, 'pos-s', 0, 0, 1, 'Rückwärts fliegen');
    const arrowW = makeFloatBtn(ICONS.arrowLeft, 'pos-w', -1, 0, 0, 'Nach links fliegen');
    const arrowE = makeFloatBtn(ICONS.arrowRight, 'pos-e', 1, 0, 0, 'Nach rechts fliegen');
    this.horizArrowBtns = [
      { btn: arrowN, label: 'Vorwärts fliegen' },
      { btn: arrowS, label: 'Rückwärts fliegen' },
      { btn: arrowW, label: 'Nach links fliegen' },
      { btn: arrowE, label: 'Nach rechts fliegen' },
    ];
    this.figureArrows.append(
      arrowN,
      arrowS,
      arrowW,
      arrowE,
      makeFloatBtn(ICONS.jump, 'pos-up', 0, 1, 0, 'Höher fliegen (E / Leertaste)'),
      makeFloatBtn(ICONS.arrowDown, 'pos-down', 0, -1, 0, 'Tiefer fliegen / Landen (Q / Shift)'),
      this.landBtn
    );
    this.root.appendChild(this.figureArrows);

    // BOTTOM BAR: [ActionMode | AutoTool] [Hotbar items] [Crafting recipes]
    const bottomRow = document.createElement('div');
    bottomRow.className = 'hud-bottom-wrap';

    const modeGroup = document.createElement('div');
    modeGroup.className = 'hud-group';
    this.buildDownBtn = this.makeBtn(ICONS.buildDown, () => this.cb.onToggleBuildDown(), 'hidden', 'Abwärts bauen (Treppen & Leitern)');
    this.brushBtn = this.makeBtn(
      `<svg viewBox="0 0 32 32"><path d="M19 6l7 7-11 11-5-1-1-5z" fill="#8d6e63"/><path d="M9 22l-4 6 6-4z" fill="#3a2d22"/><path d="M17 8l7 7" stroke="#ffe082" stroke-width="2"/></svg>`,
      () => this.brushPopover.classList.toggle('hidden'),
      '',
      'Pinsel (Blöcke & Ballons anmalen)'
    );
    this.toolWrap = document.createElement('div');
    this.toolWrap.className = 'tool-badge-wrap';
    this.toolWrap.innerHTML = toolSvg('hand');
    this.setTooltip(this.toolWrap, `Werkzeug: ${TOOL_LABELS.hand}`);
    modeGroup.append(this.buildDownBtn, this.brushBtn, this.toolWrap);

    this.brushPopover = document.createElement('div');
    this.brushPopover.className = 'hud-popover brush-popover hidden';
    this.brushPopover.addEventListener('pointerdown', (e) => e.stopPropagation());
    const brushRow = document.createElement('div');
    brushRow.className = 'popover-row';
    for (const c of SPIDER_COLORS) {
      const btn = this.makeBtn(
        itemSvg(`paint_${c}` as ItemType),
        () => {
          this.cb.onSelectBrush(c);
          this.brushPopover.classList.add('hidden');
        },
        '',
        ITEM_LABELS[`paint_${c}` as ItemType]
      );
      const badge = document.createElement('span');
      badge.className = 'count-badge zero';
      badge.textContent = '0';
      btn.appendChild(badge);
      brushRow.appendChild(btn);
      this.brushColorBtns.set(c, { btn, badge });
    }
    this.brushPopover.appendChild(brushRow);
    this.root.appendChild(this.brushPopover);

    const hotbarGroup = document.createElement('div');
    hotbarGroup.className = 'hud-group hotbar-scroll';

    this.noneBtn = this.makeBtn(
      ICONS.noSelect,
      () => this.cb.onSelectItem(null),
      'active',
      'Laufen, Interagieren & Abbauen (kein Block gewählt)'
    );
    hotbarGroup.appendChild(this.noneBtn);

    for (let i = 0; i < this.hotbarSlots.length; i++) {
      const btn = this.makeBtn('', () => this.cb.onSelectItem(this.hotbarSlots[i]), '');
      const iconWrap = document.createElement('span');
      iconWrap.className = 'hotbar-icon-wrap';
      iconWrap.innerHTML = itemSvg(this.hotbarSlots[i]);
      const badge = document.createElement('span');
      badge.className = 'count-badge zero';
      badge.textContent = '0';
      btn.append(iconWrap, badge);
      hotbarGroup.appendChild(btn);
      this.hotbarSlotEls.push({ btn, iconWrap, badge });
    }

    const bagSvg = `<svg viewBox="0 0 32 32"><rect x="6" y="10" width="20" height="17" rx="5" fill="#8d6e63" stroke="#4e342e" stroke-width="2"/><path d="M11 10V7a5 5 0 0 1 10 0v3" fill="none" stroke="#4e342e" stroke-width="2.4"/><rect x="13" y="16" width="6" height="5" rx="1.5" fill="#ffca28"/></svg>`;
    const craftHammerSvg = `<svg viewBox="0 0 32 32"><path d="M8 25L20 13" stroke="#8d6e63" stroke-width="4" stroke-linecap="round"/><path d="M14 7l11 11-4 4-4-4-3-3-4-4z" fill="#607d8b" stroke="#37474f" stroke-width="1.5" stroke-linejoin="round"/></svg>`;

    this.bagBtn = this.makeBtn(
      bagSvg,
      () => this.toggleInventory(),
      '',
      'Inventar & Basteln öffnen (I)'
    );
    this.bagBadge = document.createElement('span');
    this.bagBadge.className = 'count-badge zero';
    this.bagBadge.textContent = '0';
    this.bagBtn.appendChild(this.bagBadge);
    hotbarGroup.appendChild(this.bagBtn);

    this.craftOpenBtn = this.makeBtn(
      craftHammerSvg,
      () => this.toggleInventory(),
      'craft-disabled',
      'Bastel-Rezepte öffnen (I)'
    );
    this.craftOpenBadge = document.createElement('span');
    this.craftOpenBadge.className = 'count-badge zero';
    this.craftOpenBadge.textContent = '0';
    this.craftOpenBtn.appendChild(this.craftOpenBadge);
    hotbarGroup.appendChild(this.craftOpenBtn);

    bottomRow.append(modeGroup, hotbarGroup);
    this.root.append(topRow, this.chasmChip, bottomRow);

    // Fullscreen semi-opaque Luanti-style Inventory & Crafting Overlay
    this.inventoryModal = document.createElement('div');
    this.inventoryModal.className = 'inventory-modal hidden';
    this.inventoryModal.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.target === this.inventoryModal) {
        this.inventoryModal.classList.add('hidden');
      }
    });

    const invCard = document.createElement('div');
    invCard.className = 'inventory-card';
    invCard.addEventListener('pointerdown', (e) => e.stopPropagation());

    const invHeader = document.createElement('div');
    invHeader.className = 'inventory-header';
    const invTitleIcon = document.createElement('div');
    invTitleIcon.className = 'cat-icon';
    invTitleIcon.innerHTML = bagSvg;
    this.setTooltip(invTitleIcon, 'Inventar & Basteln');
    const invCloseBtn = this.makeBtn(
      ICONS.close,
      () => this.inventoryModal.classList.add('hidden'),
      '',
      'Inventar schließen (Esc / I)'
    );
    invHeader.append(invTitleIcon, invCloseBtn);
    invCard.appendChild(invHeader);

    const catSvgs: Record<'blocks' | 'woodwork' | 'toys' | 'nature', string> = {
      blocks: itemSvg('dirt'),
      woodwork: itemSvg('wood_wall'),
      toys: itemSvg('silk_balloon'),
      nature: itemSvg('flower_red'),
    };
    const catLabels: Record<'blocks' | 'woodwork' | 'toys' | 'nature', string> = {
      blocks: 'Bausteine',
      woodwork: 'Holz-Bauteile',
      toys: 'Spielzeug & Seile',
      nature: 'Blumen & Farben',
    };

    for (const cat of INVENTORY_CATEGORIES) {
      const row = document.createElement('div');
      row.className = 'inventory-row';
      const catIcon = document.createElement('div');
      catIcon.className = 'cat-icon';
      catIcon.innerHTML = catSvgs[cat.id];
      this.setTooltip(catIcon, catLabels[cat.id]);
      row.appendChild(catIcon);
      for (const item of cat.items) {
        const btn = this.makeBtn(
          itemSvg(item),
          () => {
            if (
              item === 'paint_red' ||
              item === 'paint_yellow' ||
              item === 'paint_blue' ||
              item === 'paint_purple'
            ) {
              const color = item.slice(6) as SpiderColor;
              this.cb.onSelectBrush(color);
              this.inventoryModal.classList.add('hidden');
              return;
            }
            this.promoteToHotbar(item, this.lastInventory);
            this.cb.onSelectItem(item);
            this.inventoryModal.classList.add('hidden');
          },
          '',
          ITEM_LABELS[item]
        );
        const badge = document.createElement('span');
        badge.className = 'count-badge zero';
        badge.textContent = '0';
        btn.appendChild(badge);
        row.appendChild(btn);
        this.invItemButtons.set(item, { btn, badge });
      }
      this.invCategoryRows.set(cat.id, { row, items: cat.items });
      invCard.appendChild(row);
    }

    const invDivider = document.createElement('div');
    invDivider.className = 'inventory-divider';
    invCard.appendChild(invDivider);

    const craftRow = document.createElement('div');
    craftRow.className = 'inventory-row';
    const craftCatIcon = document.createElement('div');
    craftCatIcon.className = 'cat-icon';
    craftCatIcon.innerHTML = craftHammerSvg;
    this.setTooltip(craftCatIcon, 'Basteln');
    craftRow.appendChild(craftCatIcon);
    for (const recipeId of RECIPE_ORDER) {
      const def = CRAFTING_RECIPES[recipeId];
      const inputsHtml = Object.entries(def.inputs)
        .map(
          ([k, n]) =>
            `<span class="recipe-part">${itemSvg(k as ItemType)}<span class="recipe-qty">${n}</span></span>`
        )
        .join('<span class="recipe-op">+</span>');
      const outQty =
        def.output.count > 1 ? `<span class="recipe-qty">${def.output.count}</span>` : '';
      const formulaHtml = `${inputsHtml}<span class="recipe-arrow"><svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span class="recipe-part">${itemSvg(def.output.item)}${outQty}</span>`;
      const btn = this.makeBtn(
        formulaHtml,
        () => {
          if (this.readyRecipes.has(recipeId)) this.cb.onCraft(recipeId);
        },
        'craft-recipe-btn craft-disabled',
        recipeTooltip(recipeId, false)
      );
      craftRow.appendChild(btn);
      this.craftButtons.set(recipeId, btn);
    }
    invCard.appendChild(craftRow);

    this.inventoryModal.appendChild(invCard);
    this.root.appendChild(this.inventoryModal);

    // Multi-Button touch controls (ONLY shown on mobile/touch devices)
    this.multiPad = document.createElement('div');
    this.multiPad.className = 'multi-pad hidden';
    this.multiPad.append(
      this.makeBtn(ICONS.jump, () => this.cb.onJump(), '', 'Springen (Leertaste)'),
      this.makeBtn(ICONS.spider, () => this.cb.onCallSpider(), '', 'Spinne holen / rufen'),
      this.makeBtn(ICONS.interact, () => this.cb.onSelectItem(null), '', 'Auswahl aufheben')
    );
    this.root.appendChild(this.multiPad);

    this.dpadLeft = document.createElement('div');
    this.dpadLeft.className = 'dpad-left hidden';
    const makePad = (svg: string, dx: number, dz: number, tooltip: string): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dpad-btn';
      b.innerHTML = svg;
      this.setTooltip(b, tooltip);
      const start = (e: PointerEvent) => {
        e.stopPropagation();
        this.cb.onMoveDir(dx, dz);
      };
      const stop = (e: PointerEvent) => {
        e.stopPropagation();
        this.cb.onMoveDir(0, 0);
      };
      b.addEventListener('pointerdown', start);
      b.addEventListener('pointerup', stop);
      b.addEventListener('pointerleave', stop);
      b.addEventListener('pointercancel', stop);
      return b;
    };
    const spacer = () => document.createElement('div');
    this.dpadLeft.append(
      spacer(),
      makePad(ICONS.arrowUp, 0, -1, 'Vorwärts gehen (W / ↑)'),
      spacer(),
      makePad(ICONS.arrowLeft, -1, 0, 'Nach links gehen (A / ←)'),
      spacer(),
      makePad(ICONS.arrowRight, 1, 0, 'Nach rechts gehen (D / →)'),
      spacer(),
      makePad(ICONS.arrowDown, 0, 1, 'Rückwärts gehen (S / ↓)'),
      spacer()
    );
    this.root.appendChild(this.dpadLeft);

    // Radial hold-to-mine ring
    const ns = 'http://www.w3.org/2000/svg';
    this.mineRing = document.createElementNS(ns, 'svg');
    this.mineRing.setAttribute('viewBox', '0 0 80 80');
    this.mineRing.classList.add('mine-ring');
    const bg = document.createElementNS(ns, 'circle');
    bg.setAttribute('cx', '40');
    bg.setAttribute('cy', '40');
    bg.setAttribute('r', '30');
    bg.classList.add('bg');
    this.mineCircle = document.createElementNS(ns, 'circle');
    this.mineCircle.setAttribute('cx', '40');
    this.mineCircle.setAttribute('cy', '40');
    this.mineCircle.setAttribute('r', '30');
    this.mineCircle.classList.add('fg');
    const circ = 2 * Math.PI * 30;
    this.mineCircle.style.strokeDasharray = `${circ}`;
    this.mineCircle.style.strokeDashoffset = `${circ}`;
    this.mineRing.append(bg, this.mineCircle);
    this.root.appendChild(this.mineRing);

    // LAN QR Modal (minimal icon/QR/code only)
    this.qrModal = document.createElement('div');
    this.qrModal.className = 'modal-backdrop hidden';
    this.qrModal.addEventListener('click', () => this.qrModal.classList.add('hidden'));
    const card = document.createElement('div');
    card.className = 'modal-card';
    card.addEventListener('click', (e) => e.stopPropagation());
    this.qrFrame = document.createElement('div');
    this.qrFrame.className = 'qr-frame';
    this.roomCodePill = document.createElement('div');
    this.roomCodePill.className = 'room-code-pill';
    this.qrLink = document.createElement('a');
    this.qrLink.target = '_blank';
    this.qrLink.rel = 'noopener';
    this.qrLink.style.color = '#1e88e5';
    this.qrLink.style.fontWeight = '700';
    this.qrLink.style.fontSize = '14px';
    const qrPrivacyLink = document.createElement('a');
    qrPrivacyLink.href = './datenschutz.html';
    qrPrivacyLink.target = '_blank';
    qrPrivacyLink.rel = 'noopener nofollow';
    qrPrivacyLink.className = 'qr-privacy-link';
    qrPrivacyLink.textContent = 'Datenschutz-Hinweis (WebRTC P2P)';
    const closeBtn = this.makeBtn(ICONS.close, () => this.qrModal.classList.add('hidden'), '', 'Schließen');
    card.append(this.qrFrame, this.roomCodePill, this.qrLink, qrPrivacyLink, closeBtn);
    this.qrModal.appendChild(card);
    this.root.appendChild(this.qrModal);

    // Unobtrusive Info / License / Legal modal for parents & visitors
    this.infoModal = document.createElement('div');
    this.infoModal.className = 'modal-backdrop hidden';
    this.infoModal.addEventListener('click', () => this.infoModal.classList.add('hidden'));
    const infoCard = document.createElement('div');
    infoCard.className = 'modal-card info-card';
    infoCard.addEventListener('click', (e) => e.stopPropagation());

    const infoTitleRow = document.createElement('div');
    infoTitleRow.className = 'info-title-row';
    const infoHeading = document.createElement('strong');
    infoHeading.textContent = 'Spinnenland';
    const licensePill = document.createElement('span');
    licensePill.className = 'license-pill';
    licensePill.textContent = 'MIT-Lizenz';
    infoTitleRow.append(infoHeading, licensePill);

    const infoCredit = document.createElement('div');
    infoCredit.className = 'info-credit';
    infoCredit.innerHTML =
      'Entwickelt von Christof Spanring &middot; <a href="mailto:code@ctof.eu">code@ctof.eu</a>';

    // Compact World Generator / Parameters section inside ⓘ-Modal
    this.worldMetaEl = document.createElement('div');
    this.worldMetaEl.className = 'world-meta-pill';

    this.worldGenSection = document.createElement('div');
    this.worldGenSection.className = 'world-gen-section';

    const seedRow = document.createElement('div');
    seedRow.className = 'world-gen-row';
    const seedLabel = document.createElement('span');
    seedLabel.className = 'world-gen-label';
    seedLabel.textContent = 'Seed';
    this.seedInput = document.createElement('input');
    this.seedInput.type = 'number';
    this.seedInput.className = 'world-seed-input';
    this.seedInput.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.seedInput.addEventListener('keydown', (e) => e.stopPropagation());
    const diceBtn = this.makeBtn(
      `<svg viewBox="0 0 32 32"><rect x="5" y="5" width="22" height="22" rx="5" fill="#fff" stroke="currentColor" stroke-width="2.4"/><circle cx="11" cy="11" r="2" fill="currentColor"/><circle cx="21" cy="11" r="2" fill="currentColor"/><circle cx="16" cy="16" r="2" fill="currentColor"/><circle cx="11" cy="21" r="2" fill="currentColor"/><circle cx="21" cy="21" r="2" fill="currentColor"/></svg>`,
      () => {
        this.seedInput.value = `${randomWorldSeed()}`;
      },
      'world-dice-btn',
      'Zufalls-Seed würfeln'
    );
    seedRow.append(seedLabel, this.seedInput, diceBtn);

    const sizeRow = document.createElement('div');
    sizeRow.className = 'world-gen-row';
    for (const sz of ALLOWED_WORLD_SIZES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'world-size-btn';
      b.textContent = `${sz}×${sz}`;
      this.setTooltip(b, `Weltgröße ${sz * 16}×${sz * 16} Blöcke`);
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.draftSizeChunks = sz;
        for (const [k, btn] of this.sizeBtns.entries()) {
          btn.classList.toggle('active', k === sz);
        }
      });
      sizeRow.appendChild(b);
      this.sizeBtns.set(sz, b);
    }

    const cloudsRow = document.createElement('label');
    cloudsRow.className = 'world-clouds-row';
    this.cloudsCheckbox = document.createElement('input');
    this.cloudsCheckbox.type = 'checkbox';
    this.cloudsCheckbox.checked = true;
    const cloudsIcon = document.createElement('span');
    cloudsIcon.className = 'world-inline-icon';
    cloudsIcon.innerHTML = itemSvg('cloud');
    const cloudsTxt = document.createElement('span');
    cloudsTxt.textContent = 'Begehbare Wolken';
    cloudsRow.append(this.cloudsCheckbox, cloudsIcon, cloudsTxt);

    const newWorldBtn = document.createElement('button');
    newWorldBtn.type = 'button';
    newWorldBtn.className = 'world-create-btn';
    newWorldBtn.innerHTML = `<span class="world-inline-icon">${ICONS.camReset}</span><span>Neue Welt erstellen</span>`;
    newWorldBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const parsed = Number.parseInt(this.seedInput.value, 10);
      const nextSeed = Number.isFinite(parsed) ? parsed : randomWorldSeed();
      this.cb.onNewWorld({
        seed: nextSeed,
        sizeChunks: this.draftSizeChunks,
        walkableClouds: this.cloudsCheckbox.checked,
      });
      this.infoModal.classList.add('hidden');
    });

    this.worldGenSection.append(seedRow, sizeRow, cloudsRow, newWorldBtn);

    const infoLinks = document.createElement('div');
    infoLinks.className = 'info-links';
    const makeInfoLink = (label: string, href: string, rel: string): HTMLAnchorElement => {
      const a = document.createElement('a');
      a.textContent = label;
      a.href = href;
      a.target = '_blank';
      a.rel = rel;
      return a;
    };
    infoLinks.append(
      makeInfoLink('Impressum', './impressum.html', 'noopener nofollow'),
      makeInfoLink('Datenschutz', './datenschutz.html', 'noopener nofollow'),
      makeInfoLink('GitHub (MIT)', 'https://github.com/ctofeu/spinnenland', 'noopener')
    );

    const infoCloseBtn = this.makeBtn(ICONS.close, () => this.infoModal.classList.add('hidden'), '', 'Schließen');
    infoCard.append(infoTitleRow, infoCredit, this.worldMetaEl, this.worldGenSection, infoLinks, infoCloseBtn);
    this.infoModal.appendChild(infoCard);
    this.root.appendChild(this.infoModal);

    // Subtle center crosshair shown only during desktop Mouse-Look (Luanti-style)
    this.crosshairEl = document.createElement('div');
    this.crosshairEl.className = 'crosshair hidden';
    this.root.appendChild(this.crosshairEl);

    // Avatar Customizer Popover (expands directly under miniature figure button)
    this.customizerPopover = document.createElement('div');
    this.customizerPopover.className = 'hud-popover customizer-popover hidden';
    this.customizerPopover.addEventListener('pointerdown', (e) => e.stopPropagation());

    const bodyRow = document.createElement('div');
    bodyRow.className = 'popover-row';
    this.bodyCatIcon = document.createElement('div');
    this.bodyCatIcon.className = 'cat-icon';
    this.setTooltip(this.bodyCatIcon, 'Pullover-Farbe');
    bodyRow.appendChild(this.bodyCatIcon);
    for (const c of BODY_COLORS) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'swatch-dot';
      dot.style.background = c;
      this.setTooltip(dot, 'Pullover-Farbe');
      dot.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cb.onSetLook({ bodyColor: c });
      });
      bodyRow.appendChild(dot);
      this.bodySwatches.set(c, dot);
    }

    const accentRow = document.createElement('div');
    accentRow.className = 'popover-row';
    this.accentCatIcon = document.createElement('div');
    this.accentCatIcon.className = 'cat-icon';
    this.setTooltip(this.accentCatIcon, 'Hut- & Hosenfarbe');
    accentRow.appendChild(this.accentCatIcon);
    for (const c of ACCENT_COLORS) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'swatch-dot';
      dot.style.background = c;
      this.setTooltip(dot, 'Hut- & Hosenfarbe');
      dot.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cb.onSetLook({ accentColor: c });
      });
      accentRow.appendChild(dot);
      this.accentSwatches.set(c, dot);
    }

    const skinRow = document.createElement('div');
    skinRow.className = 'popover-row';
    this.skinCatIcon = document.createElement('div');
    this.skinCatIcon.className = 'cat-icon';
    this.setTooltip(this.skinCatIcon, 'Hautton');
    skinRow.appendChild(this.skinCatIcon);
    for (const c of SKIN_TONES) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'swatch-dot';
      dot.style.background = c;
      this.setTooltip(dot, 'Hautton');
      dot.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cb.onSetLook({ skinColor: c });
      });
      skinRow.appendChild(dot);
      this.skinSwatches.set(c, dot);
    }

    const hatRow = document.createElement('div');
    hatRow.className = 'popover-row';
    for (const h of HAT_STYLES) {
      const btn = this.makeBtn(hatIconSvg(h), () => this.cb.onSetLook({ hatStyle: h }), '', HAT_LABELS[h]);
      hatRow.appendChild(btn);
      this.hatBtns.set(h, btn);
    }

    const faceRow = document.createElement('div');
    faceRow.className = 'popover-row';
    for (const f of FACE_STYLES) {
      const btn = this.makeBtn(faceIconSvg(f), () => this.cb.onSetLook({ faceStyle: f }), '', FACE_LABELS[f]);
      faceRow.appendChild(btn);
      this.faceBtns.set(f, btn);
    }

    this.customizerPopover.append(bodyRow, accentRow, skinRow, hatRow, faceRow);
    this.root.appendChild(this.customizerPopover);

    // Spider Companion Popover (role header pill + work, pet, follow/stay, release)
    this.spiderPopover = document.createElement('div');
    this.spiderPopover.className = 'hud-popover spider-popover hidden';
    this.spiderPopover.addEventListener('pointerdown', (e) => e.stopPropagation());

    this.spiderRoleBadge = document.createElement('div');
    this.spiderRoleBadge.className = 'spider-evo-bar';

    const actionRow = document.createElement('div');
    actionRow.className = 'popover-row';
    const petBtn = this.makeBtn(
      `<svg viewBox="0 0 32 32"><path d="M16 26s-9-5.5-9-12a5.2 5.2 0 0 1 9-3.5A5.2 5.2 0 0 1 25 14c0 6.5-9 12-9 12z" fill="#ec407a"/></svg>`,
      () => this.cb.onPetSpider(),
      '',
      'Streicheln & spielen'
    );
    this.spiderModeToggleBtn = this.makeBtn(
      `<svg viewBox="0 0 32 32"><path d="M6 16h16M16 9l7 7-7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      () => this.cb.onSetSpiderMode(this.spiderModeCurrent === 'follow' ? 'stay' : 'follow'),
      '',
      'Folgen / Warten'
    );
    const releaseBtn = this.makeBtn(
      `<svg viewBox="0 0 32 32"><path d="M10 16h12M18 11l5 5-5 5M14 7H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h6" fill="none" stroke="#e53935" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      () => {
        this.cb.onReleaseSpider();
        this.spiderPopover.classList.add('hidden');
      },
      '',
      'Spinne wieder freilassen'
    );
    this.spiderWorkBtn = this.makeBtn(
      itemSvg('web_trampoline'),
      () => this.cb.onCommandSpiderWork(),
      'craft-ready',
      'Auftrag starten'
    );
    actionRow.append(this.spiderWorkBtn, petBtn, this.spiderModeToggleBtn, releaseBtn);

    this.spiderPopover.append(this.spiderRoleBadge, actionRow);
    this.root.appendChild(this.spiderPopover);

    // Floating mouse-over tooltip element (rendered outside scroll containers)
    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'hud-tooltip hidden';
    this.root.appendChild(this.tooltipEl);
    this.initTooltipListeners();
  }

  getHotbarSlots(): ItemType[] {
    return this.hotbarSlots.filter((item) => (this.lastInventory[item] ?? 0) > 0);
  }

  private promoteToHotbar(item: ItemType, inventory: Partial<Record<ItemType, number>>): void {
    if (this.hotbarSlots.includes(item)) return;
    const emptyIdx = this.hotbarSlots.findIndex((slot) => (inventory[slot] ?? 0) <= 0);
    const targetIdx = emptyIdx !== -1 ? emptyIdx : this.hotbarSlots.length - 1;
    this.hotbarSlots[targetIdx] = item;
  }

  toggleInventory(): void {
    this.customizerPopover.classList.add('hidden');
    this.spiderPopover.classList.add('hidden');
    this.brushPopover.classList.add('hidden');
    this.qrModal.classList.add('hidden');
    this.infoModal.classList.add('hidden');
    this.inventoryModal.classList.toggle('hidden');
  }

  setFigureArrows(visible: boolean, screenX: number, screenY: number, isFlying: boolean): void {
    this.figureArrows.classList.toggle('hidden', !visible);
    if (!visible) {
      this.arrowScreenX = null;
      this.arrowScreenY = null;
      return;
    }
    const targetX = Math.max(115, Math.min(window.innerWidth - 115, screenX));
    const targetY = Math.max(115, Math.min(window.innerHeight - 145, screenY));
    if (this.arrowScreenX === null || this.arrowScreenY === null) {
      this.arrowScreenX = targetX;
      this.arrowScreenY = targetY;
    } else if (this.activeArrowHeldCount === 0) {
      // Gently smooth when idle; freeze completely while holding an arrow so clicks never jitter!
      this.arrowScreenX += (targetX - this.arrowScreenX) * 0.18;
      this.arrowScreenY += (targetY - this.arrowScreenY) * 0.18;
    }
    this.figureArrows.style.left = `${this.arrowScreenX}px`;
    this.figureArrows.style.top = `${this.arrowScreenY}px`;
    this.landBtn.classList.toggle('hidden', !isFlying);
  }

  toggleSpiderPopover(): void {
    this.customizerPopover.classList.add('hidden');
    this.spiderPopover.classList.toggle('hidden');
  }

  openSpiderPopoverAt(screenX: number, screenY: number): void {
    this.customizerPopover.classList.add('hidden');
    const left = Math.max(12, Math.min(window.innerWidth - 260, screenX - 110));
    const top = Math.max(74, Math.min(window.innerHeight - 175, screenY - 120));
    this.spiderPopover.style.left = `${left}px`;
    this.spiderPopover.style.top = `${top}px`;
    this.spiderPopover.classList.remove('hidden');
  }

  closeModals(): void {
    this.qrModal.classList.add('hidden');
    this.infoModal.classList.add('hidden');
    this.customizerPopover.classList.add('hidden');
    this.spiderPopover.classList.add('hidden');
    this.brushPopover.classList.add('hidden');
    this.inventoryModal.classList.add('hidden');
  }

  pulseFallback(): void {
    this.modeBtn.classList.remove('pulse-fallback');
    void this.modeBtn.offsetWidth;
    this.modeBtn.classList.add('pulse-fallback');
  }

  pulseSpiderHint(): void {
    this.spiderBtn.classList.remove('pulse-fallback');
    void this.spiderBtn.offsetWidth;
    this.spiderBtn.classList.add('pulse-fallback');
  }

  setMineProgress(clientX: number, clientY: number, progress: number | null): void {
    if (progress === null) {
      this.mineRing.classList.remove('visible');
      return;
    }
    const circ = 2 * Math.PI * 30;
    this.mineRing.style.left = `${clientX}px`;
    this.mineRing.style.top = `${clientY}px`;
    this.mineCircle.style.strokeDashoffset = `${circ * (1 - Math.max(0, Math.min(1, progress)))}`;
    this.mineRing.classList.add('visible');
  }

  update(state: HudRenderState): void {
    // Control mode: desktop toggles Luanti Mouse-Look; mobile/touch toggles touch D-pad & action buttons
    const showMobilePads = state.isTouchDevice && state.controlMode === 'multi-button';
    this.multiPad.classList.toggle('hidden', !showMobilePads);
    this.dpadLeft.classList.toggle('hidden', !showMobilePads);
    this.crosshairEl.classList.toggle('hidden', !state.mouseLookActive);

    if (state.isTouchDevice) {
      this.modeBtn.innerHTML = state.controlMode === 'one-button' ? ICONS.oneBtn : ICONS.multiBtn;
      this.modeBtn.classList.toggle('active', state.controlMode === 'multi-button');
      this.setTooltip(
        this.modeBtn,
        state.controlMode === 'one-button'
          ? 'Einfacher Modus (klicken für Touch-Steuerkreuz)'
          : 'Touch-Steuerkreuz aktiv (klicken für einfach)'
      );
    } else {
      this.modeBtn.innerHTML = state.mouseLookActive ? ICONS.camFree : ICONS.oneBtn;
      this.modeBtn.classList.toggle('active', state.mouseLookActive);
      this.setTooltip(
        this.modeBtn,
        state.mouseLookActive
          ? 'Blick-Modus (Maus) aktiv — Esc zum Beenden'
          : 'Blick-Modus starten (Luanti-Stil: Maus dreht Kamera, WASD läuft in Blickrichtung)'
      );
    }

    // Camera mode
    this.camBtn.innerHTML = state.cameraMode === 'follow' ? ICONS.camFollow : ICONS.camFree;
    this.camBtn.classList.toggle('active', state.cameraMode === 'free');
    this.setTooltip(
      this.camBtn,
      state.cameraMode === 'follow'
        ? 'Kamera folgt Figur (klicken für freie Kamera)'
        : 'Freie Kamera (klicken für Folgen)'
    );

    // Live miniature figure button + speaking category icons in customizer
    this.colorBtn.innerHTML = renderMiniAvatarSvg(state.playerLook);
    this.bodyCatIcon.innerHTML = `<svg viewBox="0 0 24 24"><path d="M7 4l5 2 5-2 4 4-3 3-2-2v11H8V9l-2 2-3-3z" fill="${state.playerLook.bodyColor}" stroke="#3a2d22" stroke-width="1.3" stroke-linejoin="round"/></svg>`;
    this.accentCatIcon.innerHTML = `<svg viewBox="0 0 24 24"><path d="M6 5h12v14h-4v-7h-4v7H6z" fill="${state.playerLook.accentColor}" stroke="#3a2d22" stroke-width="1.3" stroke-linejoin="round"/></svg>`;
    const curSkin = state.playerLook.skinColor ?? '#ffdcb8';
    this.skinCatIcon.innerHTML = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="${curSkin}" stroke="#3a2d22" stroke-width="1.3"/><circle cx="9.5" cy="10.5" r="1" fill="#3a2d22"/><circle cx="14.5" cy="10.5" r="1" fill="#3a2d22"/></svg>`;

    for (const [c, dot] of this.bodySwatches.entries()) {
      dot.classList.toggle('active', state.playerLook.bodyColor.toLowerCase() === c.toLowerCase());
    }
    for (const [c, dot] of this.accentSwatches.entries()) {
      dot.classList.toggle('active', state.playerLook.accentColor.toLowerCase() === c.toLowerCase());
    }
    for (const [c, dot] of this.skinSwatches.entries()) {
      dot.classList.toggle('active', curSkin.toLowerCase() === c.toLowerCase());
    }
    const curHat = state.playerLook.hatStyle ?? 'cap';
    for (const [h, b] of this.hatBtns.entries()) {
      b.classList.toggle('active', curHat === h);
    }
    const curFace = state.playerLook.faceStyle ?? 'smile';
    for (const [f, b] of this.faceBtns.entries()) {
      b.classList.toggle('active', curFace === f);
    }

    // Spider companion badge + role header pill
    this.spiderModeCurrent = state.spiderMode;

    if (!state.hasPersonalSpider) {
      this.spiderBadge.className = 'count-badge zero';
      this.spiderBadge.style.background = '';
      this.spiderBadge.textContent = '0/1';
      this.setTooltip(this.spiderBtn, 'Keine Spinne — mit passender Blume anklicken!');
    } else {
      const stageColor = state.spiderColorHex ?? '#ab47bc';
      this.spiderBadge.className = 'count-badge spider-dot';
      this.spiderBadge.style.background = stageColor;
      this.spiderBadge.textContent = '';
      this.setTooltip(this.spiderBtn, 'Eigene Spinne herrufen (anklicken in 3D für Befehle)');
    }

    this.spiderModeToggleBtn.innerHTML =
      state.spiderMode === 'follow'
        ? `<svg viewBox="0 0 32 32"><path d="M6 16h16M16 9l7 7-7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`
        : `<svg viewBox="0 0 32 32"><rect x="9" y="9" width="14" height="14" rx="3" fill="currentColor"/></svg>`;
    this.spiderModeToggleBtn.classList.toggle('active', state.spiderMode === 'stay');
    this.setTooltip(
      this.spiderModeToggleBtn,
      state.spiderMode === 'follow'
        ? 'Spinne folgt dir (klicken für Warten)'
        : 'Spinne wartet hier (klicken für Folgen)'
    );

    const role: SpiderRole = state.spiderRole ?? 'trampoline';
    const workSpec = SPIDER_WORK_SPECS[role];
    const workState: SpiderWorkState = state.spiderWorkState ?? 'idle';
    const isBusy = workState !== 'idle';
    const dotHex = state.spiderColorHex ?? '#ab47bc';
    this.spiderRoleBadge.innerHTML = `<span class="evo-dot unlocked" style="background:${dotHex}"></span><span class="cat-icon">${itemSvg(workSpec.outputItem)}</span>`;
    this.setTooltip(this.spiderRoleBadge, `Talent: ${workSpec.label}`);

    this.spiderWorkBtn.innerHTML = itemSvg(workSpec.outputItem);
    this.spiderWorkBtn.classList.toggle('craft-ready', !isBusy);
    this.spiderWorkBtn.classList.toggle('active', isBusy);
    const secs = Math.round(workSpec.durationMs / 1000);
    this.setTooltip(
      this.spiderWorkBtn,
      workState === 'briefing'
        ? `Spinne hört dir zu... (${workSpec.label})`
        : workState === 'going_to_work'
        ? `Spinne läuft zum Material... (${workSpec.label})`
        : workState === 'working'
        ? `Spinne werkt fleißig... ${Math.round((state.spiderWorkProgress ?? 0) * 100)}%`
        : workState === 'delivering'
        ? 'Spinne bringt dir das fertige Teil!'
        : `Auftrag: ${workSpec.label} (~${secs} s)`
    );

    for (const entry of this.horizArrowBtns) {
      entry.btn.classList.toggle('arrow-locked', !state.hasSilkFan);
      this.setTooltip(
        entry.btn,
        state.hasSilkFan
          ? entry.label
          : 'Braucht Seiden-Fächer — von der Fächer-Spinne weben lassen!'
      );
    }

    // Mute
    this.muteBtn.innerHTML = state.muted ? ICONS.soundOff : ICONS.soundOn;
    this.setTooltip(this.muteBtn, state.muted ? 'Ton einschalten' : 'Ton ausschalten');

    // Session / Multiplayer indicator (LAN, Browser-P2P-Host, P2P-Client, or Local)
    this.qrBtn.classList.remove('hidden');
    if (state.sessionMode === 'lan') {
      this.netDot.className = 'status-dot online';
      this.setTooltip(this.qrBtn, 'Mitspieler einladen (QR-Code & LAN-Link)');
    } else if (state.sessionMode === 'p2p-host') {
      this.netDot.className = 'status-dot online';
      this.setTooltip(
        this.qrBtn,
        `Browser-Host aktiv (Raum ${state.roomCode}, ${state.peerCount} Mitspieler) — QR-Code zeigen`
      );
    } else if (state.sessionMode === 'p2p-client') {
      this.netDot.className = `status-dot ${state.sessionConnected ? 'online' : 'connecting'}`;
      this.setTooltip(
        this.qrBtn,
        state.sessionConnected
          ? `Verbunden mit Raum ${state.roomCode} — QR-Code zeigen`
          : `Verbinde mit Raum ${state.roomCode}...`
      );
    } else {
      this.netDot.className = 'status-dot local';
      this.setTooltip(this.qrBtn, 'Mitspieler einladen (Browser-Raum mit QR-Code öffnen)');
    }
    if (state.roomCode) {
      this.qrFrame.innerHTML = state.qrSvg;
      this.roomCodePill.textContent = state.roomCode;
      this.qrLink.textContent = state.joinUrl;
      this.qrLink.href = state.joinUrl;
    }

    // Host cleanup button (shown when frozen players exist on LAN or Browser-P2P host)
    const showCleanup =
      (state.sessionMode === 'lan' || state.sessionMode === 'p2p-host') && state.frozenCount > 0;
    this.cleanupBtn.classList.toggle('hidden', !showCleanup);
    if (showCleanup) {
      this.cleanupBadge.textContent = `${state.frozenCount}`;
      this.setTooltip(this.cleanupBtn, `Eingefrorene Spieler aufräumen (${state.frozenCount})`);
    }

    // Step-down build toggle (visible when a placeable block item is selected)
    const showBuildDown =
      state.selectedItem !== null &&
      state.selectedItem !== 'silk_balloon' &&
      state.selectedItem !== 'silk_fan' &&
      state.selectedItem !== 'paint_base' &&
      state.selectedItem !== 'boomerang';
    this.buildDownBtn.classList.toggle('hidden', !showBuildDown);
    this.buildDownBtn.classList.toggle('active', state.buildDownMode);
    this.setTooltip(
      this.buildDownBtn,
      state.buildDownMode ? 'Abwärts bauen: AN (Treppen & Leitern)' : 'Abwärts bauen: AUS'
    );

    // Auto tool indicator + Brush button & 4 paint pot counts
    this.toolWrap.innerHTML = toolSvg(state.autoTool);
    this.setTooltip(this.toolWrap, `Automatisches Werkzeug: ${TOOL_LABELS[state.autoTool]}`);

    this.brushBtn.classList.toggle('active', state.activeBrushColor !== null);
    this.brushBtn.style.borderColor = state.activeBrushColor ? SPIDER_COLOR_HEX[state.activeBrushColor] : '';
    this.brushBtn.style.boxShadow = state.activeBrushColor
      ? `0 0 0 3px ${SPIDER_COLOR_HEX[state.activeBrushColor]}66`
      : '';
    for (const c of SPIDER_COLORS) {
      const entry = this.brushColorBtns.get(c);
      if (!entry) continue;
      const cnt = state.inventory[`paint_${c}` as ItemType] ?? 0;
      entry.badge.textContent = `${cnt}`;
      entry.badge.classList.toggle('zero', cnt <= 0);
      entry.btn.classList.toggle('active', state.activeBrushColor === c);
      entry.btn.classList.toggle('craft-disabled', cnt <= 0);
    }

    // Auto-promote newly acquired active items (>0) into empty hotbar slots
    for (const cat of INVENTORY_CATEGORIES) {
      for (const item of cat.items) {
        if (PASSIVE_INVENTORY_ITEMS.has(item)) continue;
        const prev = this.hasSeenInventory ? (this.lastInventory[item] ?? 0) : 0;
        const cur = state.inventory[item] ?? 0;
        if (prev <= 0 && cur > 0 && !this.hotbarSlots.includes(item)) {
          const emptyIdx = this.hotbarSlots.findIndex((slot) => (state.inventory[slot] ?? 0) <= 0);
          if (emptyIdx !== -1) {
            this.hotbarSlots[emptyIdx] = item;
          }
        }
      }
    }
    this.lastInventory = { ...state.inventory };
    this.hasSeenInventory = true;

    // Luanti-style dynamic 8-slot hotbar (hide items with count 0!)
    this.noneBtn.classList.toggle('active', state.selectedItem === null && state.activeBrushColor === null);
    let visibleSlotNum = 0;
    for (let i = 0; i < this.hotbarSlots.length; i++) {
      const item = this.hotbarSlots[i];
      const slotEl = this.hotbarSlotEls[i];
      const count = state.inventory[item] ?? 0;
      slotEl.btn.classList.toggle('hidden', count <= 0);
      if (count <= 0) continue;
      visibleSlotNum++;
      if (slotEl.iconWrap.dataset.item !== item) {
        slotEl.iconWrap.dataset.item = item;
        slotEl.iconWrap.innerHTML = itemSvg(item);
      }
      slotEl.badge.textContent = `${count}`;
      slotEl.badge.classList.toggle('zero', false);
      slotEl.btn.classList.toggle('active', state.selectedItem === item);
      this.setTooltip(slotEl.btn, `${ITEM_LABELS[item]} (${count}) [${visibleSlotNum}]`);
    }

    // Fullscreen inventory category items (hide count 0 items & empty category rows!)
    const hotbarSet = new Set<ItemType>(this.hotbarSlots.filter((item) => (state.inventory[item] ?? 0) > 0));
    let hiddenTotal = 0;
    for (const [item, { btn, badge }] of this.invItemButtons.entries()) {
      const count = state.inventory[item] ?? 0;
      btn.classList.toggle('hidden', count <= 0);
      if (count <= 0) continue;
      if (!hotbarSet.has(item)) hiddenTotal += count;
      badge.textContent = `${count}`;
      badge.classList.toggle('zero', false);
      const isActiveBrush =
        state.activeBrushColor !== null && item === (`paint_${state.activeBrushColor}` as ItemType);
      btn.classList.toggle('active', state.selectedItem === item || isActiveBrush);
      btn.classList.toggle('in-hotbar', hotbarSet.has(item));
      this.setTooltip(btn, `${ITEM_LABELS[item]} (${count})`);
    }
    for (const { row, items } of this.invCategoryRows.values()) {
      const hasAny = items.some((it) => (state.inventory[it] ?? 0) > 0);
      row.classList.toggle('hidden', !hasAny);
    }
    this.bagBadge.textContent = `${hiddenTotal}`;
    this.bagBadge.classList.toggle('zero', hiddenTotal <= 0);
    const invOpen = !this.inventoryModal.classList.contains('hidden');
    this.bagBtn.classList.toggle('active', invOpen);

    // Craft button on hotbar highlights when recipes are ready
    const readyCount = state.availableRecipes.length;
    this.craftOpenBtn.classList.toggle('craft-ready', readyCount > 0);
    this.craftOpenBtn.classList.toggle('craft-disabled', readyCount <= 0);
    this.craftOpenBadge.textContent = `${readyCount}`;
    this.craftOpenBadge.classList.toggle('zero', readyCount <= 0);
    this.setTooltip(
      this.craftOpenBtn,
      readyCount > 0
        ? `Basteln öffnen: ${readyCount} Rezept${readyCount === 1 ? '' : 'e'} bereit (I)`
        : 'Bastel-Rezepte öffnen (I)'
    );

    // Crafting tiles (only valid recipes active; dimmed tiles remain hoverable for tooltips!)
    this.readyRecipes = new Set(state.availableRecipes);
    for (const [recipeId, btn] of this.craftButtons.entries()) {
      const ready = this.readyRecipes.has(recipeId);
      btn.classList.toggle('craft-ready', ready);
      btn.classList.toggle('craft-disabled', !ready);
      btn.setAttribute('aria-disabled', ready ? 'false' : 'true');
      this.setTooltip(btn, recipeTooltip(recipeId, ready));
    }

    // Info modal world generator summary & controls (editable on local, browser-P2P host, and LAN host)
    const canGenerateWorld =
      state.sessionMode === 'local' ||
      state.sessionMode === 'p2p-host' ||
      state.sessionMode === 'lan';
    this.worldGenSection.classList.toggle('hidden', !canGenerateWorld);
    this.worldMetaEl.textContent = `Welt: ${state.worldSizeChunks}×${state.worldSizeChunks} (${state.worldSizeChunks * 16}×${state.worldSizeChunks * 16}) · Seed: ${state.worldSeed || '—'} · Wolken: ${state.walkableClouds ? 'an' : 'aus'}`;
    if (canGenerateWorld && state.worldSeed && this.lastSyncedWorldSeed !== state.worldSeed) {
      this.lastSyncedWorldSeed = state.worldSeed;
      this.seedInput.value = `${state.worldSeed}`;
      this.draftSizeChunks = state.worldSizeChunks;
      this.cloudsCheckbox.checked = state.walkableClouds;
      for (const [k, btn] of this.sizeBtns.entries()) {
        btn.classList.toggle('active', k === state.worldSizeChunks);
      }
    }

    // Chasm edge indicator
    this.chasmChip.classList.toggle('hidden', !state.atChasmEdge);
  }
}
