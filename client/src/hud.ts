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

import {
  LOCALE_LIST,
  formatMessage,
  getDict,
  getLocale,
  onLocaleChange,
  setLocale,
  t,
  type LocaleCode,
  type TranslationUi,
} from './i18n';

function recipeTooltip(recipeId: RecipeId, ready: boolean): string {
  const dict = getDict();
  const def = CRAFTING_RECIPES[recipeId];
  const needs = Object.entries(def.inputs)
    .map(([k, n]) => `${n}× ${dict.items[k as ItemType]}`)
    .join(' + ');
  const out = `${def.output.count > 1 ? `${def.output.count}× ` : ''}${dict.items[def.output.item]}`;
  return formatMessage(ready ? dict.ui.recipeReady : dict.ui.recipeNeeds, { out, needs });
}
import type {
  CameraMode,
  ControlMode,
  DaySpiderColor,
  FaceStyle,
  HatStyle,
  ItemType,
  PlayerLook,
  RecipeId,
  SpiderColor,
  SpiderMode,
  SpiderRole,
  SpiderWorkState,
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
      return `<svg viewBox="0 0 32 32"><rect x="4" y="6" width="24" height="22" rx="4" fill="#e5be8a" stroke="#a6723b" stroke-width="2"/><path d="M5 13h22M5 20h22" stroke="#c08c54" stroke-width="2"/><path d="M7 9.5h18M7 16.5h18M7 23.5h18" stroke="#f7e2bc" stroke-width="1.4" stroke-linecap="round"/></svg>`;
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
    case 'flower_vase':
      return `<svg viewBox="0 0 32 32"><path d="M11 16h10l1 11H10z" fill="#d7ccc8" stroke="#6d4c41" stroke-width="1.6" stroke-linejoin="round"/><rect x="11" y="16" width="10" height="3" fill="#4fc3f7"/><line x1="16" y1="16" x2="16" y2="9" stroke="#43a047" stroke-width="2"/><circle cx="11" cy="10" r="3.4" fill="#ef5350"/><circle cx="21" cy="10" r="3.4" fill="#ffca28"/><circle cx="14" cy="6.5" r="3.2" fill="#42a5f5"/><circle cx="19" cy="7.5" r="3.2" fill="#ab47bc"/></svg>`;
    case 'glow_mushroom':
      return `<svg viewBox="0 0 32 32"><rect x="13" y="16" width="6" height="11" rx="2" fill="#e0f2f1" stroke="#00897b" stroke-width="1.5"/><path d="M6 17a10 10 0 0 1 20 0z" fill="#64ffda" stroke="#00796b" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="12" r="2" fill="#e0fff9"/><circle cx="20" cy="13" r="1.6" fill="#e0fff9"/></svg>`;
    case 'firefly_lamp':
      return `<svg viewBox="0 0 32 32"><rect x="8" y="9" width="16" height="15" rx="3" fill="#fff59d" stroke="#5d4037" stroke-width="2.2"/><path d="M12 9V6h8v3" fill="none" stroke="#5d4037" stroke-width="2.2"/><rect x="6" y="24" width="20" height="3.5" rx="1.5" fill="#5d4037"/><circle cx="14" cy="15" r="1.8" fill="#ffee58"/><circle cx="19" cy="18" r="1.5" fill="#ffb300"/></svg>`;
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
  fullscreenEnter: `<svg viewBox="0 0 32 32"><path d="M6 12V6h6M20 6h6v6M26 20v6h-6M12 26H6v-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  fullscreenExit: `<svg viewBox="0 0 32 32"><path d="M12 6v6H6M20 6v6h6M26 20h-6v6M6 20h6v6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
};

export interface HudCallbacks {
  onSelectItem(item: ItemType | null): void;
  onSelectBrush(color: SpiderColor | null): void;
  onExitPaintMode(): void;
  onToggleControlMode(): void;
  onToggleBuildDown(): void;
  onToggleCameraMode(): void;
  onResetCamera(): void;
  onSetLook(patch: Partial<PlayerLook>): void;
  onCallSpider(): void;
  onPetSpider(): void;
  onSetSpiderMode(mode: SpiderMode): void;
  onCommandSpiderWork(): void;
  onSetSpiderLoop(loop: boolean): void;
  onReleaseSpider(): void;
  onToggleMute(): void;
  onToggleFullscreen(): void;
  onCraft(recipeId: RecipeId): void;
  onExportSave(): void;
  onImportSave(file: File): void;
  onOpenQr(): void;
  onCleanupDisconnected(): void;
  onNewWorld(opts: {
    seed: number;
    sizeChunks: number;
    walkableClouds: boolean;
    nightMode?: boolean;
  }): void;
  onSetBedtimeMode(dusks: 0 | 1 | 2): void;
  onJump(): void;
  onMoveDir(dx: number, dz: number): void;
  onMove3d(dx: number, dy: number, dz: number, step?: boolean): void;
  onDismountBalloon(): void;
  onPerformAirTrick(trick: 'frontflip' | 'spin' | 'star' | 'exit'): void;
}

export interface HudRenderState {
  selectedItem: ItemType | null;
  activeBrushColor: SpiderColor | null;
  paintModeActive: boolean;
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
  spiderLoopWork?: boolean;
  hasSilkFan: boolean;
  muted: boolean;
  isFullscreen: boolean;
  sessionMode: 'local' | 'lan' | 'p2p-host' | 'p2p-client';
  sessionConnected: boolean;
  peerCount: number;
  isHostAdmin?: boolean;
  roomCode: string;
  joinUrl: string;
  qrSvg: string;
  frozenCount: number;
  worldSeed: number;
  worldSizeChunks: number;
  walkableClouds: boolean;
  nightMode?: boolean;
  bedtime?: { dusksRemaining: number; triggered: boolean } | null;
  atChasmEdge: boolean;
  onTrampolineJump?: boolean;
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
  private fullscreenBtn!: HTMLButtonElement;
  private qrBtn!: HTMLButtonElement;
  private cleanupBtn!: HTMLButtonElement;
  private cleanupBadge!: HTMLSpanElement;
  private netDot!: HTMLSpanElement;

  private buildDownBtn!: HTMLButtonElement;
  private paintBar!: HTMLDivElement;
  private paintColorBtns = new Map<DaySpiderColor, { btn: HTMLButtonElement; badge: HTMLSpanElement }>();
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
  private horizArrowBtns: { btn: HTMLButtonElement; labelKey: keyof TranslationUi }[] = [];
  private modeGroupEl!: HTMLDivElement;
  private hotbarGroupEl!: HTMLDivElement;
  private trampolineBar!: HTMLDivElement;

  private mineRing!: SVGSVGElement;
  private mineCircle!: SVGCircleElement;

  private tooltipEl!: HTMLDivElement;
  private activeTooltipTarget: HTMLElement | null = null;
  private readyRecipes = new Set<RecipeId>();
  private localizedRefreshers: (() => void)[] = [];
  private lastState: HudRenderState | null = null;
  private langSelect!: HTMLSelectElement;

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
  private spiderLoopBtn!: HTMLButtonElement;
  private spiderLoopCurrent = false;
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
  private bedtimeSection!: HTMLDivElement;
  private bedtimeBtns = new Map<0 | 1 | 2, HTMLButtonElement>();
  private bedtimeBadgeBtn!: HTMLButtonElement;
  private bedtimeBadgeCount!: HTMLSpanElement;
  private goodnightOverlay!: HTMLDivElement;
  private worldMetaEl!: HTMLDivElement;
  private seedInput!: HTMLInputElement;
  private sizeBtns = new Map<number, HTMLButtonElement>();
  private cloudsCheckbox!: HTMLInputElement;
  private nightCheckbox!: HTMLInputElement;
  private draftSizeChunks = 7;
  private lastSyncedWorldSeed: number | null = null;
  private fileInput!: HTMLInputElement;

  constructor(root: HTMLElement, callbacks: HudCallbacks) {
    this.root = root;
    this.cb = callbacks;
    this.buildDom();
    onLocaleChange(() => this.refreshLanguage());
  }

  private bindTooltip(el: HTMLElement, getText: () => string): void {
    const apply = () => this.setTooltip(el, getText());
    this.localizedRefreshers.push(apply);
    apply();
  }

  private bindText(el: HTMLElement, getText: () => string): void {
    const apply = () => {
      el.textContent = getText();
    };
    this.localizedRefreshers.push(apply);
    apply();
  }

  private refreshLanguage(): void {
    for (const refresh of this.localizedRefreshers) {
      refresh();
    }
    if (this.langSelect) {
      this.langSelect.value = getLocale();
    }
    if (this.lastState) {
      this.update(this.lastState);
    }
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

    this.modeBtn = this.makeBtn(ICONS.oneBtn, () => this.cb.onToggleControlMode(), '');
    this.bindTooltip(this.modeBtn, () => t('controlOneBtnTooltip'));
    this.camBtn = this.makeBtn(ICONS.camFollow, () => this.cb.onToggleCameraMode(), '');
    this.bindTooltip(this.camBtn, () => t('camFollowTooltip'));
    const resetBtn = this.makeBtn(ICONS.camReset, () => this.cb.onResetCamera(), '');
    this.bindTooltip(resetBtn, () => t('camResetTooltip'));
    this.colorBtn = this.makeBtn(
      renderMiniAvatarSvg(PLAYER_PALETTE[0]),
      () => {
        this.spiderPopover.classList.add('hidden');
        this.customizerPopover.classList.toggle('hidden');
      },
      'avatar-mini-btn'
    );
    this.bindTooltip(this.colorBtn, () => t('customizeTooltip'));

    this.spiderBtn = this.makeBtn(
      ICONS.spider,
      () => {
        this.customizerPopover.classList.add('hidden');
        this.spiderPopover.classList.add('hidden');
        this.cb.onCallSpider();
      },
      ''
    );
    this.bindTooltip(this.spiderBtn, () => t('callSpiderHave'));
    this.spiderBadge = document.createElement('span');
    this.spiderBadge.className = 'count-badge zero';
    this.spiderBadge.textContent = '0/1';
    this.spiderBtn.appendChild(this.spiderBadge);

    topLeft.append(this.modeBtn, this.camBtn, resetBtn, this.colorBtn, this.spiderBtn);

    const topRight = document.createElement('div');
    topRight.className = 'hud-group';

    this.muteBtn = this.makeBtn(ICONS.soundOn, () => this.cb.onToggleMute(), '');
    this.bindTooltip(this.muteBtn, () => t('muteOff'));
    const saveBtn = this.makeBtn(ICONS.save, () => this.cb.onExportSave(), '');
    this.bindTooltip(saveBtn, () => t('saveWorld'));

    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.json,.spinnenland.json';
    this.fileInput.className = 'hidden';
    this.fileInput.addEventListener('change', () => {
      const f = this.fileInput.files?.[0];
      if (f) this.cb.onImportSave(f);
      this.fileInput.value = '';
    });
    const loadBtn = this.makeBtn(ICONS.load, () => this.fileInput.click(), '');
    this.bindTooltip(loadBtn, () => t('loadWorld'));

    this.qrBtn = this.makeBtn(
      ICONS.qr,
      () => {
        this.cb.onOpenQr();
        this.qrModal.classList.remove('hidden');
      },
      ''
    );
    this.bindTooltip(this.qrBtn, () => t('inviteLan'));
    this.netDot = document.createElement('span');
    this.netDot.className = 'status-dot local';
    this.qrBtn.appendChild(this.netDot);

    this.cleanupBtn = this.makeBtn(
      ICONS.cleanup,
      () => this.cb.onCleanupDisconnected(),
      'hidden'
    );
    this.cleanupBadge = document.createElement('span');
    this.cleanupBadge.className = 'count-badge';
    this.cleanupBtn.appendChild(this.cleanupBadge);

    const infoBtn = this.makeBtn(
      ICONS.info,
      () => {
        this.customizerPopover.classList.add('hidden');
        this.spiderPopover.classList.add('hidden');
        this.inventoryModal.classList.add('hidden');
        this.qrModal.classList.add('hidden');
        this.infoModal.classList.toggle('hidden');
      },
      ''
    );
    this.bindTooltip(infoBtn, () => t('infoTooltip'));

    this.fullscreenBtn = this.makeBtn(ICONS.fullscreenEnter, () => this.cb.onToggleFullscreen(), '');
    const fsSupported =
      Boolean(document.fullscreenEnabled) ||
      Boolean((document as Document & { webkitFullscreenEnabled?: boolean }).webkitFullscreenEnabled);
    this.fullscreenBtn.classList.toggle('hidden', !fsSupported);
    this.bindTooltip(this.fullscreenBtn, () => t('fullscreenEnter'));

    this.bedtimeBadgeBtn = this.makeBtn(
      `<svg viewBox="0 0 32 32"><path d="M21 6a10 10 0 1 0 5 18 8 8 0 1 1-5-18z" fill="#5c6bc0" stroke="#3949ab" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
      () => {
        this.customizerPopover.classList.add('hidden');
        this.spiderPopover.classList.add('hidden');
        this.inventoryModal.classList.add('hidden');
        this.qrModal.classList.add('hidden');
        this.infoModal.classList.remove('hidden');
      },
      'hidden'
    );
    this.bedtimeBadgeCount = document.createElement('span');
    this.bedtimeBadgeCount.className = 'count-badge';
    this.bedtimeBadgeBtn.appendChild(this.bedtimeBadgeCount);

    topRight.append(this.bedtimeBadgeBtn, this.muteBtn, this.fullscreenBtn, saveBtn, loadBtn, this.qrBtn, this.cleanupBtn, infoBtn, this.fileInput);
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
      tooltipKey: keyof TranslationUi
    ): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `float-arrow-btn ${cls}`;
      b.innerHTML = svg;
      this.bindTooltip(b, () => t(tooltipKey));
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
    this.landBtn = this.makeBtn(ICONS.close, () => this.cb.onDismountBalloon(), 'float-arrow-btn pos-land');
    this.bindTooltip(this.landBtn, () => t('dismountBalloon'));
    const arrowN = makeFloatBtn(ICONS.arrowUp, 'pos-n', 0, 0, -1, 'flyForward');
    const arrowS = makeFloatBtn(ICONS.arrowDown, 'pos-s', 0, 0, 1, 'flyBack');
    const arrowW = makeFloatBtn(ICONS.arrowLeft, 'pos-w', -1, 0, 0, 'flyLeft');
    const arrowE = makeFloatBtn(ICONS.arrowRight, 'pos-e', 1, 0, 0, 'flyRight');
    this.horizArrowBtns = [
      { btn: arrowN, labelKey: 'flyForward' },
      { btn: arrowS, labelKey: 'flyBack' },
      { btn: arrowW, labelKey: 'flyLeft' },
      { btn: arrowE, labelKey: 'flyRight' },
    ];
    this.figureArrows.append(
      arrowN,
      arrowS,
      arrowW,
      arrowE,
      makeFloatBtn(ICONS.jump, 'pos-up', 0, 1, 0, 'flyUp'),
      makeFloatBtn(ICONS.arrowDown, 'pos-down', 0, -1, 0, 'flyDown'),
      this.landBtn
    );
    this.root.appendChild(this.figureArrows);

    // BOTTOM BAR: [BuildDown?] [Hotbar items | PaintBar | TrampolineBar]
    const bottomRow = document.createElement('div');
    bottomRow.className = 'hud-bottom-wrap';

    const modeGroup = document.createElement('div');
    modeGroup.className = 'hud-group hidden';
    this.modeGroupEl = modeGroup;
    this.buildDownBtn = this.makeBtn(ICONS.buildDown, () => this.cb.onToggleBuildDown(), 'hidden');
    this.bindTooltip(this.buildDownBtn, () => t('buildDownOff'));
    modeGroup.append(this.buildDownBtn);

    // Contextual Paint Mode bar (replaces hotbar when painting wooden blocks!)
    this.paintBar = document.createElement('div');
    this.paintBar.className = 'hud-group paint-bar hidden';
    const paintExitBtn = this.makeBtn(
      ICONS.noSelect,
      () => this.cb.onExitPaintMode(),
      ''
    );
    this.bindTooltip(paintExitBtn, () => t('paintModeExit'));
    this.paintBar.appendChild(paintExitBtn);
    for (const c of SPIDER_COLORS) {
      const paintItem = `paint_${c}` as ItemType;
      const btn = this.makeBtn(
        itemSvg(paintItem),
        () => this.cb.onSelectBrush(c),
        'hidden'
      );
      this.bindTooltip(btn, () => getDict().items[paintItem]);
      const badge = document.createElement('span');
      badge.className = 'count-badge zero';
      badge.textContent = '0';
      btn.appendChild(badge);
      this.paintBar.appendChild(btn);
      this.paintColorBtns.set(c, { btn, badge });
    }

    const hotbarGroup = document.createElement('div');
    hotbarGroup.className = 'hud-group hotbar-scroll';
    this.hotbarGroupEl = hotbarGroup;

    this.noneBtn = this.makeBtn(
      ICONS.noSelect,
      () => this.cb.onSelectItem(null),
      'active'
    );
    this.bindTooltip(this.noneBtn, () => t('pointerTooltip'));
    hotbarGroup.appendChild(this.noneBtn);

    for (let i = 0; i < this.hotbarSlots.length; i++) {
      const btn = this.makeBtn(
        '',
        () => {
          const item = this.hotbarSlots[i];
          if (
            item === 'paint_red' ||
            item === 'paint_yellow' ||
            item === 'paint_blue' ||
            item === 'paint_purple'
          ) {
            this.cb.onSelectBrush(item.slice(6) as SpiderColor);
            return;
          }
          this.cb.onSelectItem(item);
        },
        ''
      );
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
      ''
    );
    this.bindTooltip(this.bagBtn, () => t('invOpenTooltip'));
    this.bagBadge = document.createElement('span');
    this.bagBadge.className = 'count-badge zero';
    this.bagBadge.textContent = '0';
    this.bagBtn.appendChild(this.bagBadge);
    hotbarGroup.appendChild(this.bagBtn);

    this.craftOpenBtn = this.makeBtn(
      craftHammerSvg,
      () => this.toggleInventory(),
      'craft-disabled'
    );
    this.bindTooltip(this.craftOpenBtn, () => t('craftOpenTooltip'));
    this.craftOpenBadge = document.createElement('span');
    this.craftOpenBadge.className = 'count-badge zero';
    this.craftOpenBadge.textContent = '0';
    this.craftOpenBtn.appendChild(this.craftOpenBadge);
    hotbarGroup.appendChild(this.craftOpenBtn);

    // Trampoline jump-trick selection bar (replaces inventory bar while bouncing!)
    this.trampolineBar = document.createElement('div');
    this.trampolineBar.className = 'hud-group trampoline-bar hidden';
    const flipBtn = this.makeBtn(
      `<svg viewBox="0 0 32 32"><path d="M9 21a8 8 0 1 1 13 3" fill="none" stroke="#ff7043" stroke-width="3" stroke-linecap="round"/><path d="M19 25l4-1-1-4" fill="none" stroke="#ff7043" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      () => this.cb.onPerformAirTrick('frontflip'),
      'craft-ready'
    );
    this.bindTooltip(flipBtn, () => t('trickFrontflip'));
    const spinBtn = this.makeBtn(
      `<svg viewBox="0 0 32 32"><ellipse cx="16" cy="16" rx="10" ry="5" fill="none" stroke="#42a5f5" stroke-width="3"/><path d="M23 11l3 4-5 1" fill="none" stroke="#42a5f5" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      () => this.cb.onPerformAirTrick('spin'),
      'craft-ready'
    );
    this.bindTooltip(spinBtn, () => t('trickSpin'));
    const starBtn = this.makeBtn(
      `<svg viewBox="0 0 32 32"><path d="M16 5l3.2 6.8 7.3 1-5.3 5.1 1.3 7.2L16 21.6 9.5 25.1l1.3-7.2-5.3-5.1 7.3-1z" fill="#ffca28" stroke="#f57f17" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
      () => this.cb.onPerformAirTrick('star'),
      'craft-ready'
    );
    this.bindTooltip(starBtn, () => t('trickStar'));
    const exitJumpBtn = this.makeBtn(
      ICONS.arrowRight,
      () => this.cb.onPerformAirTrick('exit'),
      ''
    );
    this.bindTooltip(exitJumpBtn, () => t('trampolineExit'));
    this.trampolineBar.append(flipBtn, spinBtn, starBtn, exitJumpBtn);

    bottomRow.append(modeGroup, hotbarGroup, this.paintBar, this.trampolineBar);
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
    this.bindTooltip(invTitleIcon, () => t('invTitleTooltip'));
    const invCloseBtn = this.makeBtn(
      ICONS.close,
      () => this.inventoryModal.classList.add('hidden'),
      ''
    );
    this.bindTooltip(invCloseBtn, () => t('invCloseTooltip'));
    invHeader.append(invTitleIcon, invCloseBtn);
    invCard.appendChild(invHeader);

    const catSvgs: Record<'blocks' | 'woodwork' | 'toys' | 'nature', string> = {
      blocks: itemSvg('dirt'),
      woodwork: itemSvg('wood_wall'),
      toys: itemSvg('silk_balloon'),
      nature: itemSvg('flower_red'),
    };

    for (const cat of INVENTORY_CATEGORIES) {
      const row = document.createElement('div');
      row.className = 'inventory-row';
      const catIcon = document.createElement('div');
      catIcon.className = 'cat-icon';
      catIcon.innerHTML = catSvgs[cat.id];
      this.bindTooltip(catIcon, () => getDict().categories[cat.id]);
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
          ''
        );
        this.bindTooltip(btn, () => getDict().items[item]);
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
    this.bindTooltip(craftCatIcon, () => t('craftSectionTooltip'));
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
    const mpJump = this.makeBtn(ICONS.jump, () => this.cb.onJump(), '');
    this.bindTooltip(mpJump, () => t('jumpTooltip'));
    const mpSpider = this.makeBtn(ICONS.spider, () => this.cb.onCallSpider(), '');
    this.bindTooltip(mpSpider, () => t('callSpiderBtnTooltip'));
    const mpClear = this.makeBtn(ICONS.interact, () => this.cb.onSelectItem(null), '');
    this.bindTooltip(mpClear, () => t('clearSelectionTooltip'));
    this.multiPad.append(mpJump, mpSpider, mpClear);
    this.root.appendChild(this.multiPad);

    this.dpadLeft = document.createElement('div');
    this.dpadLeft.className = 'dpad-left hidden';
    const makePad = (
      svg: string,
      dx: number,
      dz: number,
      tooltipKey: keyof TranslationUi
    ): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dpad-btn';
      b.innerHTML = svg;
      this.bindTooltip(b, () => t(tooltipKey));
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
      makePad(ICONS.arrowUp, 0, -1, 'walkForward'),
      spacer(),
      makePad(ICONS.arrowLeft, -1, 0, 'walkLeft'),
      spacer(),
      makePad(ICONS.arrowRight, 1, 0, 'walkRight'),
      spacer(),
      makePad(ICONS.arrowDown, 0, 1, 'walkBack'),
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
    this.bindText(qrPrivacyLink, () => t('privacyP2pLink'));
    const closeBtn = this.makeBtn(ICONS.close, () => this.qrModal.classList.add('hidden'), '');
    this.bindTooltip(closeBtn, () => t('close'));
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
    this.bindText(licensePill, () => t('licensePill'));
    infoTitleRow.append(infoHeading, licensePill);

    const infoCredit = document.createElement('div');
    infoCredit.className = 'info-credit';
    const devSpan = document.createElement('span');
    this.bindText(devSpan, () => t('developedBy'));
    const mailSep = document.createTextNode(' · ');
    const mailLink = document.createElement('a');
    mailLink.href = 'mailto:code@ctof.eu';
    mailLink.textContent = 'code@ctof.eu';
    infoCredit.append(devSpan, mailSep, mailLink);

    // Language selector (all 24 EU languages + 12 additional major languages)
    const langRow = document.createElement('label');
    langRow.className = 'lang-row';
    const globeIcon = document.createElement('span');
    globeIcon.className = 'world-inline-icon';
    globeIcon.innerHTML = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><ellipse cx="12" cy="12" rx="4" ry="9" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 9h17M3.5 15h17" stroke="currentColor" stroke-width="1.6"/></svg>`;
    this.bindTooltip(globeIcon, () => t('languageLabel'));
    this.langSelect = document.createElement('select');
    this.langSelect.className = 'lang-select';
    for (const meta of LOCALE_LIST) {
      const opt = document.createElement('option');
      opt.value = meta.code;
      opt.textContent = meta.nativeName;
      this.langSelect.appendChild(opt);
    }
    this.langSelect.value = getLocale();
    this.bindTooltip(this.langSelect, () => t('languageLabel'));
    this.langSelect.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.langSelect.addEventListener('keydown', (e) => e.stopPropagation());
    this.langSelect.addEventListener('change', () => {
      void setLocale(this.langSelect.value as LocaleCode);
    });
    langRow.append(globeIcon, this.langSelect);

    // Compact World Generator / Parameters section inside ⓘ-Modal
    this.worldMetaEl = document.createElement('div');
    this.worldMetaEl.className = 'world-meta-pill';

    this.worldGenSection = document.createElement('div');
    this.worldGenSection.className = 'world-gen-section';

    const seedRow = document.createElement('div');
    seedRow.className = 'world-gen-row';
    const seedLabel = document.createElement('span');
    seedLabel.className = 'world-gen-label';
    this.bindText(seedLabel, () => t('seedLabel'));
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
      'world-dice-btn'
    );
    this.bindTooltip(diceBtn, () => t('rollSeedTooltip'));
    seedRow.append(seedLabel, this.seedInput, diceBtn);

    const sizeRow = document.createElement('div');
    sizeRow.className = 'world-gen-row';
    for (const sz of ALLOWED_WORLD_SIZES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'world-size-btn';
      b.textContent = `${sz}×${sz}`;
      this.bindTooltip(b, () => t('worldSizeTooltip', { size: sz * 16 }));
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
    this.bindText(cloudsTxt, () => t('walkableClouds'));
    cloudsRow.append(this.cloudsCheckbox, cloudsIcon, cloudsTxt);

    const nightRow = document.createElement('label');
    nightRow.className = 'world-clouds-row';
    this.nightCheckbox = document.createElement('input');
    this.nightCheckbox.type = 'checkbox';
    this.nightCheckbox.checked = true;
    const nightIcon = document.createElement('span');
    nightIcon.className = 'world-inline-icon';
    nightIcon.innerHTML = `<svg viewBox="0 0 32 32"><path d="M21 6a10 10 0 1 0 5 18 8 8 0 1 1-5-18z" fill="#5c6bc0" stroke="#3949ab" stroke-width="1.5" stroke-linejoin="round"/><circle cx="23" cy="11" r="1.5" fill="#fff59d"/><circle cx="26" cy="16" r="1" fill="#fff59d"/></svg>`;
    const nightTxt = document.createElement('span');
    this.bindText(nightTxt, () => t('nightModeLabel'));
    nightRow.append(this.nightCheckbox, nightIcon, nightTxt);

    const newWorldBtn = document.createElement('button');
    newWorldBtn.type = 'button';
    newWorldBtn.className = 'world-create-btn';
    const newWorldIcon = document.createElement('span');
    newWorldIcon.className = 'world-inline-icon';
    newWorldIcon.innerHTML = ICONS.camReset;
    const newWorldLabel = document.createElement('span');
    this.bindText(newWorldLabel, () => t('newWorldBtn'));
    newWorldBtn.append(newWorldIcon, newWorldLabel);
    newWorldBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const parsed = Number.parseInt(this.seedInput.value, 10);
      const nextSeed = Number.isFinite(parsed) ? parsed : randomWorldSeed();
      this.cb.onNewWorld({
        seed: nextSeed,
        sizeChunks: this.draftSizeChunks,
        walkableClouds: this.cloudsCheckbox.checked,
        nightMode: this.nightCheckbox.checked,
      });
      this.infoModal.classList.add('hidden');
    });

    this.worldGenSection.append(seedRow, sizeRow, cloudsRow, nightRow, newWorldBtn);

    // Host-only Bedtime Mode (Safe-Exit) selector inside ⓘ-Modal
    this.bedtimeSection = document.createElement('div');
    this.bedtimeSection.className = 'world-gen-section bedtime-section';
    const bedtimeLabelRow = document.createElement('div');
    bedtimeLabelRow.className = 'world-gen-row';
    const bedtimeIcon = document.createElement('span');
    bedtimeIcon.className = 'world-inline-icon';
    bedtimeIcon.innerHTML = `<svg viewBox="0 0 32 32"><path d="M21 6a10 10 0 1 0 5 18 8 8 0 1 1-5-18z" fill="#5c6bc0" stroke="#3949ab" stroke-width="1.5" stroke-linejoin="round"/><circle cx="23" cy="11" r="1.5" fill="#fff59d"/></svg>`;
    const bedtimeLabel = document.createElement('span');
    bedtimeLabel.className = 'world-gen-label';
    this.bindText(bedtimeLabel, () => t('bedtimeLabel'));
    bedtimeLabelRow.append(bedtimeIcon, bedtimeLabel);

    const bedtimeBtnRow = document.createElement('div');
    bedtimeBtnRow.className = 'world-gen-row';
    const bedtimeChoices: { value: 0 | 1 | 2; labelKey: keyof TranslationUi }[] = [
      { value: 0, labelKey: 'bedtimeOff' },
      { value: 1, labelKey: 'bedtimeNextDusk' },
      { value: 2, labelKey: 'bedtimeSecondDusk' },
    ];
    for (const choice of bedtimeChoices) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'world-size-btn';
      this.bindText(b, () => t(choice.labelKey));
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cb.onSetBedtimeMode(choice.value);
      });
      bedtimeBtnRow.appendChild(b);
      this.bedtimeBtns.set(choice.value, b);
    }
    this.bedtimeSection.append(bedtimeLabelRow, bedtimeBtnRow);

    const infoLinks = document.createElement('div');
    infoLinks.className = 'info-links';
    const makeInfoLink = (getLabel: () => string, href: string, rel: string): HTMLAnchorElement => {
      const a = document.createElement('a');
      this.bindText(a, getLabel);
      a.href = href;
      a.target = '_blank';
      a.rel = rel;
      return a;
    };
    infoLinks.append(
      makeInfoLink(() => t('imprintLink'), './impressum.html', 'noopener nofollow'),
      makeInfoLink(() => t('privacyLink'), './datenschutz.html', 'noopener nofollow'),
      makeInfoLink(() => 'GitHub (MIT)', 'https://github.com/ctofeu/spinnenland', 'noopener')
    );

    const infoCloseBtn = this.makeBtn(ICONS.close, () => this.infoModal.classList.add('hidden'), '');
    this.bindTooltip(infoCloseBtn, () => t('close'));
    infoCard.append(infoTitleRow, infoCredit, langRow, this.worldMetaEl, this.worldGenSection, this.bedtimeSection, infoLinks, infoCloseBtn);
    this.infoModal.appendChild(infoCard);
    this.root.appendChild(this.infoModal);

    // Soothing Goodnight Safe-Exit Overlay shown to all players when bedtime dusk is reached
    this.goodnightOverlay = document.createElement('div');
    this.goodnightOverlay.className = 'goodnight-overlay hidden';
    const gnCard = document.createElement('div');
    gnCard.className = 'goodnight-card';
    const gnArt = document.createElement('div');
    gnArt.className = 'goodnight-art';
    gnArt.innerHTML = `<svg viewBox="0 0 180 120"><circle cx="32" cy="24" r="2.2" fill="#fff59d"/><circle cx="148" cy="28" r="2.6" fill="#fff59d"/><circle cx="122" cy="18" r="1.8" fill="#ffe082"/><circle cx="58" cy="40" r="1.6" fill="#ffe082"/><path d="M98 18a30 30 0 1 0 18 52 24 24 0 1 1-18-52z" fill="#ffe082"/><ellipse cx="90" cy="96" rx="22" ry="13" fill="#7e57c2"/><circle cx="82" cy="94" r="2.5" fill="#fff"/><circle cx="98" cy="94" r="2.5" fill="#fff"/><path d="M79 94h6M95 94h6" stroke="#2a2018" stroke-width="2" stroke-linecap="round"/><path d="M68 92l-14-8M68 98l-16 2M70 103l-12 9M112 92l14-8M112 98l16 2M110 103l12 9" stroke="#3b2f42" stroke-width="3.2" stroke-linecap="round"/></svg>`;
    const gnTitle = document.createElement('h2');
    gnTitle.className = 'goodnight-title';
    this.bindText(gnTitle, () => t('goodnightTitle'));
    const gnSubtitle = document.createElement('p');
    gnSubtitle.className = 'goodnight-subtitle';
    this.bindText(gnSubtitle, () => t('goodnightSubtitle'));
    const gnSaveBtn = document.createElement('button');
    gnSaveBtn.type = 'button';
    gnSaveBtn.className = 'goodnight-save-btn';
    this.bindText(gnSaveBtn, () => t('goodnightSaveBtn'));
    gnSaveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cb.onExportSave();
    });
    gnCard.append(gnArt, gnTitle, gnSubtitle, gnSaveBtn);
    this.goodnightOverlay.appendChild(gnCard);
    this.root.appendChild(this.goodnightOverlay);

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
    this.bindTooltip(this.bodyCatIcon, () => t('shirtColor'));
    bodyRow.appendChild(this.bodyCatIcon);
    for (const c of BODY_COLORS) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'swatch-dot';
      dot.style.background = c;
      this.bindTooltip(dot, () => t('shirtColor'));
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
    this.bindTooltip(this.accentCatIcon, () => t('accentColor'));
    accentRow.appendChild(this.accentCatIcon);
    for (const c of ACCENT_COLORS) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'swatch-dot';
      dot.style.background = c;
      this.bindTooltip(dot, () => t('accentColor'));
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
    this.bindTooltip(this.skinCatIcon, () => t('skinColor'));
    skinRow.appendChild(this.skinCatIcon);
    for (const c of SKIN_TONES) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'swatch-dot';
      dot.style.background = c;
      this.bindTooltip(dot, () => t('skinColor'));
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
      const btn = this.makeBtn(hatIconSvg(h), () => this.cb.onSetLook({ hatStyle: h }), '');
      this.bindTooltip(btn, () => getDict().hats[h]);
      hatRow.appendChild(btn);
      this.hatBtns.set(h, btn);
    }

    const faceRow = document.createElement('div');
    faceRow.className = 'popover-row';
    for (const f of FACE_STYLES) {
      const btn = this.makeBtn(faceIconSvg(f), () => this.cb.onSetLook({ faceStyle: f }), '');
      this.bindTooltip(btn, () => getDict().faces[f]);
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
      () => {
        this.cb.onPetSpider();
        this.spiderPopover.classList.add('hidden');
      },
      ''
    );
    this.bindTooltip(petBtn, () => t('petSpider'));
    this.spiderModeToggleBtn = this.makeBtn(
      `<svg viewBox="0 0 32 32"><path d="M6 16h16M16 9l7 7-7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      () => {
        this.cb.onSetSpiderMode(this.spiderModeCurrent === 'follow' ? 'stay' : 'follow');
        this.spiderPopover.classList.add('hidden');
      },
      ''
    );
    this.bindTooltip(this.spiderModeToggleBtn, () => t('spiderFollow'));
    const releaseBtn = this.makeBtn(
      `<svg viewBox="0 0 32 32"><path d="M10 16h12M18 11l5 5-5 5M14 7H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h6" fill="none" stroke="#e53935" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      () => {
        this.cb.onReleaseSpider();
        this.spiderPopover.classList.add('hidden');
      },
      ''
    );
    this.bindTooltip(releaseBtn, () => t('releaseSpider'));
    this.spiderWorkBtn = this.makeBtn(
      itemSvg('web_trampoline'),
      () => {
        this.cb.onCommandSpiderWork();
        this.spiderPopover.classList.add('hidden');
      },
      'craft-ready'
    );
    this.spiderLoopBtn = this.makeBtn(
      `<svg viewBox="0 0 32 32"><path d="M9 12a7 7 0 0 1 12-4l2 2M23 20a7 7 0 0 1-12 4l-2-2" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M23 6v4h-4M9 26v-4h4" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      () => {
        this.cb.onSetSpiderLoop(!this.spiderLoopCurrent);
        this.spiderPopover.classList.add('hidden');
      },
      ''
    );
    this.bindTooltip(this.spiderLoopBtn, () => t('spiderLoopOff'));
    actionRow.append(this.spiderWorkBtn, this.spiderLoopBtn, petBtn, this.spiderModeToggleBtn, releaseBtn);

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
    const halfW = Math.min(176, window.innerWidth * 0.46);
    const targetX = Math.max(halfW, Math.min(window.innerWidth - halfW, screenX));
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
    this.lastState = state;
    const dict = getDict();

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
          ? t('controlOneBtnTooltip')
          : t('controlMultiBtnTooltip')
      );
    } else {
      this.modeBtn.innerHTML = state.mouseLookActive ? ICONS.camFree : ICONS.oneBtn;
      this.modeBtn.classList.toggle('active', state.mouseLookActive);
      this.setTooltip(
        this.modeBtn,
        state.mouseLookActive ? t('mouseLookActiveTooltip') : t('mouseLookStartTooltip')
      );
    }

    // Camera mode
    this.camBtn.innerHTML = state.cameraMode === 'follow' ? ICONS.camFollow : ICONS.camFree;
    this.camBtn.classList.toggle('active', state.cameraMode === 'free');
    this.setTooltip(
      this.camBtn,
      state.cameraMode === 'follow' ? t('camFollowTooltip') : t('camFreeTooltip')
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
      this.setTooltip(this.spiderBtn, t('callSpiderNone'));
    } else {
      const stageColor = state.spiderColorHex ?? '#ab47bc';
      this.spiderBadge.className = 'count-badge spider-dot';
      this.spiderBadge.style.background = stageColor;
      this.spiderBadge.textContent = '';
      this.setTooltip(this.spiderBtn, t('callSpiderHave'));
    }

    this.spiderModeToggleBtn.innerHTML =
      state.spiderMode === 'follow'
        ? `<svg viewBox="0 0 32 32"><path d="M6 16h16M16 9l7 7-7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`
        : `<svg viewBox="0 0 32 32"><rect x="9" y="9" width="14" height="14" rx="3" fill="currentColor"/></svg>`;
    this.spiderModeToggleBtn.classList.toggle('active', state.spiderMode === 'stay');
    this.setTooltip(
      this.spiderModeToggleBtn,
      state.spiderMode === 'follow' ? t('spiderFollow') : t('spiderStay')
    );

    const role: SpiderRole = state.spiderRole ?? 'trampoline';
    const workSpec = SPIDER_WORK_SPECS[role];
    const roleLabel = dict.spiderRoles[role];
    const workState: SpiderWorkState = state.spiderWorkState ?? 'idle';
    const isBusy = workState !== 'idle';
    const dotHex = state.spiderColorHex ?? '#ab47bc';
    this.spiderRoleBadge.innerHTML = `<span class="evo-dot unlocked" style="background:${dotHex}"></span><span class="cat-icon">${itemSvg(workSpec.outputItem)}</span>`;
    this.setTooltip(this.spiderRoleBadge, t('spiderTalent', { role: roleLabel }));

    this.spiderWorkBtn.innerHTML = itemSvg(workState === 'bouquet_gathering' ? 'flower_vase' : workSpec.outputItem);
    this.spiderWorkBtn.classList.toggle('craft-ready', !isBusy);
    this.spiderWorkBtn.classList.toggle('active', isBusy);
    this.spiderLoopCurrent = Boolean(state.spiderLoopWork);
    this.spiderLoopBtn.classList.toggle('active', this.spiderLoopCurrent);
    this.setTooltip(
      this.spiderLoopBtn,
      this.spiderLoopCurrent ? t('spiderLoopOn') : t('spiderLoopOff')
    );
    const secs = Math.round(workSpec.durationMs / 1000);
    this.setTooltip(
      this.spiderWorkBtn,
      workState === 'briefing'
        ? t('spiderBriefing', { role: roleLabel })
        : workState === 'going_to_work'
        ? t('spiderGoingToWork', { role: roleLabel })
        : workState === 'working'
        ? t('spiderWorking', { pct: Math.round((state.spiderWorkProgress ?? 0) * 100) })
        : workState === 'delivering' || workState === 'bouquet_gathering'
        ? t('spiderDelivering')
        : t('spiderWorkOrder', { role: roleLabel, secs })
    );

    for (const entry of this.horizArrowBtns) {
      entry.btn.classList.toggle('arrow-locked', !state.hasSilkFan);
      this.setTooltip(
        entry.btn,
        state.hasSilkFan ? t(entry.labelKey) : t('flyNeedsFan')
      );
    }

    // Mute & Fullscreen
    this.muteBtn.innerHTML = state.muted ? ICONS.soundOff : ICONS.soundOn;
    this.setTooltip(this.muteBtn, state.muted ? t('muteOn') : t('muteOff'));
    this.fullscreenBtn.innerHTML = state.isFullscreen ? ICONS.fullscreenExit : ICONS.fullscreenEnter;
    this.fullscreenBtn.classList.toggle('active', state.isFullscreen);
    this.setTooltip(
      this.fullscreenBtn,
      state.isFullscreen ? t('fullscreenExit') : t('fullscreenEnter')
    );

    // Session / Multiplayer indicator (LAN, Browser-P2P-Host, P2P-Client, or Local)
    this.qrBtn.classList.remove('hidden');
    if (state.sessionMode === 'lan') {
      this.netDot.className = 'status-dot online';
      this.setTooltip(this.qrBtn, t('inviteLan'));
    } else if (state.sessionMode === 'p2p-host') {
      this.netDot.className = 'status-dot online';
      this.setTooltip(
        this.qrBtn,
        t('inviteP2pHost', { room: state.roomCode, count: state.peerCount })
      );
    } else if (state.sessionMode === 'p2p-client') {
      this.netDot.className = `status-dot ${state.sessionConnected ? 'online' : 'connecting'}`;
      this.setTooltip(
        this.qrBtn,
        state.sessionConnected
          ? t('inviteP2pClientConnected', { room: state.roomCode })
          : t('inviteP2pClientConnecting', { room: state.roomCode })
      );
    } else {
      this.netDot.className = 'status-dot local';
      this.setTooltip(this.qrBtn, t('inviteLocal'));
    }
    if (state.roomCode) {
      this.qrFrame.innerHTML = state.qrSvg;
      this.roomCodePill.textContent = state.roomCode;
      this.qrLink.textContent = state.joinUrl;
      this.qrLink.href = state.joinUrl;
    }

    // Host cleanup button (shown when frozen players exist and viewer is the host admin)
    const showCleanup =
      state.isHostAdmin !== false &&
      (state.sessionMode === 'lan' || state.sessionMode === 'p2p-host') &&
      state.frozenCount > 0;
    this.cleanupBtn.classList.toggle('hidden', !showCleanup);
    if (showCleanup) {
      this.cleanupBadge.textContent = `${state.frozenCount}`;
      this.setTooltip(this.cleanupBtn, t('cleanupFrozen', { count: state.frozenCount }));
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
      state.buildDownMode ? t('buildDownOn') : t('buildDownOff')
    );

    // Contextual Paint Mode bar: show only available paint pots (>0)
    for (const c of SPIDER_COLORS) {
      const entry = this.paintColorBtns.get(c);
      if (!entry) continue;
      const cnt = state.inventory[`paint_${c}` as ItemType] ?? 0;
      entry.btn.classList.toggle('hidden', cnt <= 0);
      entry.badge.textContent = `${cnt}`;
      entry.badge.classList.toggle('zero', cnt <= 0);
      const isActive = state.activeBrushColor === c;
      entry.btn.classList.toggle('active', isActive);
      entry.btn.style.borderColor = isActive ? SPIDER_COLOR_HEX[c] : '';
      entry.btn.style.boxShadow = isActive ? `0 0 0 3px ${SPIDER_COLOR_HEX[c]}66` : '';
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
      const isActiveBrush =
        state.activeBrushColor !== null && item === (`paint_${state.activeBrushColor}` as ItemType);
      slotEl.btn.classList.toggle('active', state.selectedItem === item || isActiveBrush);
      this.setTooltip(slotEl.btn, `${dict.items[item]} (${count}) [${visibleSlotNum}]`);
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
      this.setTooltip(btn, `${dict.items[item]} (${count})`);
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
      readyCount === 1
        ? t('craftOpenReadyOne', { count: readyCount })
        : readyCount > 1
        ? t('craftOpenReadyMany', { count: readyCount })
        : t('craftOpenTooltip')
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

    // Info modal world generator & host-only bedtime controls
    const canGenerateWorld =
      state.isHostAdmin !== false &&
      (state.sessionMode === 'local' ||
        state.sessionMode === 'p2p-host' ||
        state.sessionMode === 'lan');
    this.worldGenSection.classList.toggle('hidden', !canGenerateWorld);
    this.bedtimeSection.classList.toggle('hidden', !canGenerateWorld);

    const activeBedtime = state.bedtime && !state.bedtime.triggered ? state.bedtime.dusksRemaining : 0;
    for (const [val, btn] of this.bedtimeBtns.entries()) {
      btn.classList.toggle('active', val === activeBedtime);
    }
    const showBedtimeBadge = Boolean(state.bedtime && !state.bedtime.triggered);
    this.bedtimeBadgeBtn.classList.toggle('hidden', !showBedtimeBadge);
    if (showBedtimeBadge && state.bedtime) {
      this.bedtimeBadgeCount.textContent = `${state.bedtime.dusksRemaining}×`;
      this.setTooltip(
        this.bedtimeBadgeBtn,
        t('bedtimeArmedTooltip', { count: state.bedtime.dusksRemaining })
      );
    }
    this.goodnightOverlay.classList.toggle('hidden', !state.bedtime?.triggered);
    this.worldMetaEl.textContent = t('worldMeta', {
      chunks: state.worldSizeChunks,
      blocks: state.worldSizeChunks * 16,
      seed: state.worldSeed || '—',
      clouds: state.walkableClouds ? t('cloudsOn') : t('cloudsOff'),
    });
    if (canGenerateWorld && state.worldSeed && this.lastSyncedWorldSeed !== state.worldSeed) {
      this.lastSyncedWorldSeed = state.worldSeed;
      this.seedInput.value = `${state.worldSeed}`;
      this.draftSizeChunks = state.worldSizeChunks;
      this.cloudsCheckbox.checked = state.walkableClouds;
      this.nightCheckbox.checked = state.nightMode ?? true;
      for (const [k, btn] of this.sizeBtns.entries()) {
        btn.classList.toggle('active', k === state.worldSizeChunks);
      }
    }

    // Chasm edge indicator
    this.chasmChip.classList.toggle('hidden', !state.atChasmEdge);

    // Swap bottom bar between Trampoline Jump Tricks, Contextual Paint Mode, and normal Hotbar
    const bouncing = Boolean(state.onTrampolineJump);
    const painting = !bouncing && state.paintModeActive;
    this.modeGroupEl.classList.toggle('hidden', bouncing || painting || !showBuildDown);
    this.hotbarGroupEl.classList.toggle('hidden', bouncing || painting);
    this.paintBar.classList.toggle('hidden', !painting);
    this.trampolineBar.classList.toggle('hidden', !bouncing);
  }
}
