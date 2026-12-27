import type { FaceStyle, HatStyle, ItemType, PlayerLook } from '@shared/types';

export function renderMiniAvatarSvg(look: PlayerLook): string {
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

export function hatIconSvg(hat: HatStyle): string {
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

export function faceIconSvg(face: FaceStyle): string {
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

export function itemSvg(item: ItemType): string {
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

export const ICONS = {
  oneBtn: `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="10" fill="none" stroke="currentColor" stroke-width="2.5"/><circle cx="16" cy="16" r="4.5" fill="currentColor"/></svg>`,
  multiBtn: `<svg viewBox="0 0 32 32"><rect x="4" y="4" width="10" height="10" rx="3" fill="currentColor"/><rect x="18" y="4" width="10" height="10" rx="3" fill="currentColor"/><rect x="4" y="18" width="10" height="10" rx="3" fill="currentColor"/><rect x="18" y="18" width="10" height="10" rx="3" fill="currentColor"/></svg>`,
  camFollow: `<svg viewBox="0 0 32 32"><rect x="4" y="9" width="18" height="14" rx="4" fill="currentColor"/><path d="M22 13l6-3v12l-6-3z" fill="currentColor"/></svg>`,
  camFree: `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="9" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M16 3v5M16 24v5M3 16h5M24 16h5" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>`,
  camReset: `<svg viewBox="0 0 32 32"><path d="M24 14A8.5 8.5 0 1 0 22 22" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M24 8v6h-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  spider: `<svg viewBox="0 0 32 32"><circle cx="16" cy="17" r="6" fill="#5d4a66"/><circle cx="13.5" cy="15.5" r="1.5" fill="#fff"/><circle cx="18.5" cy="15.5" r="1.5" fill="#fff"/><path d="M10 15L4 11M10 18L4 19M10 21L5 25M22 15l6-4M22 18l6 1M22 21l5 4" stroke="#3b2f42" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  soundOn: `<svg viewBox="0 0 32 32"><path d="M6 12h6l7-5v18l-7-5H6z" fill="currentColor"/><path d="M23 11q4 5 0 10" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>`,
  soundOff: `<svg viewBox="0 0 32 32"><path d="M6 12h6l7-5v18l-7-5H6z" fill="currentColor"/><path d="M22 12l6 8M28 12l-6 8" stroke="#e53935" stroke-width="2.8" stroke-linecap="round"/></svg>`,
  musicOn: `<svg viewBox="0 0 32 32"><path d="M12 22V9l13-3v13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="9.5" cy="22.5" r="3.2" fill="currentColor"/><circle cx="22.5" cy="19.5" r="3.2" fill="currentColor"/></svg>`,
  musicOff: `<svg viewBox="0 0 32 32"><path d="M12 22V9l13-3v13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/><circle cx="9.5" cy="22.5" r="3.2" fill="currentColor" opacity="0.55"/><circle cx="22.5" cy="19.5" r="3.2" fill="currentColor" opacity="0.55"/><path d="M6 26L26 6" stroke="#e53935" stroke-width="3" stroke-linecap="round"/></svg>`,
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
