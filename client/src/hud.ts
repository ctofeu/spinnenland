import {
  CRAFTING_RECIPES,
  HOTBAR_ITEMS,
  PLAYER_PALETTE,
  RECIPE_ORDER,
} from '@shared/constants';

const ITEM_LABELS: Record<ItemType, string> = {
  grass: 'Gras',
  dirt: 'Erde',
  sand: 'Sand',
  stone: 'Stein',
  water: 'Wasserquelle',
  wood: 'Holz',
  rubber_tree: 'Gummibaum',
  ladder: 'Leiter',
  rubber: 'Gummi',
  silk: 'Seide',
  rubber_balloon: 'Gummi-Ballon',
  silk_balloon: 'Seide-Ballon',
};

const TOOL_LABELS: Record<ToolType, string> = {
  hand: 'Hand (Interagieren)',
  pickaxe: 'Spitzhacke (Stein)',
  shovel: 'Schaufel (Erde/Gras/Sand)',
  axe: 'Axt (Holz/Gummibaum)',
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
  ItemType,
  RecipeId,
  ToolType,
} from '@shared/types';

function itemSvg(item: ItemType): string {
  switch (item) {
    case 'grass':
      return `<svg viewBox="0 0 32 32"><rect x="4" y="6" width="24" height="22" rx="4" fill="#9c6b43"/><path d="M4 10a4 4 0 0 1 4-4h16a4 4 0 0 1 4 4v4H4z" fill="#6ec04f"/></svg>`;
    case 'dirt':
      return `<svg viewBox="0 0 32 32"><rect x="4" y="6" width="24" height="22" rx="4" fill="#9c6b43"/><circle cx="11" cy="14" r="2" fill="#7c512d"/><circle cx="21" cy="20" r="2.2" fill="#7c512d"/></svg>`;
    case 'sand':
      return `<svg viewBox="0 0 32 32"><rect x="4" y="6" width="24" height="22" rx="4" fill="#efd28d"/><circle cx="12" cy="15" r="1.8" fill="#cfa959"/><circle cx="20" cy="21" r="1.8" fill="#cfa959"/></svg>`;
    case 'stone':
      return `<svg viewBox="0 0 32 32"><rect x="4" y="6" width="24" height="22" rx="4" fill="#8d969c"/><rect x="8" y="10" width="8" height="6" rx="1" fill="#aab3b9"/><rect x="16" y="18" width="8" height="6" rx="1" fill="#6e777d"/></svg>`;
    case 'water':
      return `<svg viewBox="0 0 32 32"><rect x="4" y="6" width="24" height="22" rx="4" fill="#3fb8f0"/><path d="M6 15q5-4 10 0t10 0" stroke="#fff" stroke-width="2.5" fill="none"/></svg>`;
    case 'wood':
      return `<svg viewBox="0 0 32 32"><rect x="9" y="13" width="14" height="15" rx="2" fill="#9e6b3f"/><circle cx="16" cy="11" r="8" fill="#59a63d"/></svg>`;
    case 'rubber_tree':
      return `<svg viewBox="0 0 32 32"><rect x="10" y="13" width="12" height="15" rx="2" fill="#735a4c"/><circle cx="16" cy="11" r="8" fill="#4cb58d"/><path d="M16 16c2 2 2.5 4 0 5.5-2.5-1.5-2-3.5 0-5.5z" fill="#fff"/></svg>`;
    case 'ladder':
      return `<svg viewBox="0 0 32 32"><path d="M10 4v24M22 4v24M10 9h12M10 16h12M10 23h12" stroke="#b97a45" stroke-width="3.4" stroke-linecap="round"/></svg>`;
    case 'rubber':
      return `<svg viewBox="0 0 32 32"><path d="M16 4c6 7 9 12 9 16a9 9 0 1 1-18 0c0-4 3-9 9-16z" fill="#fff8e1" stroke="#b09c6d" stroke-width="2.4"/></svg>`;
    case 'silk':
      return `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="10" fill="#f3e5f5" stroke="#9575cd" stroke-width="2.2"/><path d="M10 14q6 4 12-2M10 20q6-3 12 1" stroke="#b39ddb" stroke-width="2" fill="none"/></svg>`;
    case 'rubber_balloon':
      return `<svg viewBox="0 0 32 32"><ellipse cx="16" cy="12" rx="8.5" ry="9.5" fill="#ff6b6b"/><path d="M16 21v7" stroke="#666" stroke-width="2"/><path d="M14 21h4l-2 2.5z" fill="#e53935"/></svg>`;
    case 'silk_balloon':
      return `<svg viewBox="0 0 32 32"><ellipse cx="16" cy="12" rx="9" ry="10" fill="#9b8cff"/><circle cx="13" cy="9" r="2.2" fill="#e1bee7"/><path d="M16 22v6" stroke="#666" stroke-width="2"/><path d="M14 22h4l-2 2.5z" fill="#7e57c2"/></svg>`;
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
};

export interface HudCallbacks {
  onSelectItem(item: ItemType | null): void;
  onToggleControlMode(): void;
  onToggleBuildDown(): void;
  onToggleCameraMode(): void;
  onResetCamera(): void;
  onCycleColor(): void;
  onCallSpider(): void;
  onToggleMute(): void;
  onCraft(recipeId: RecipeId): void;
  onExportSave(): void;
  onImportSave(file: File): void;
  onOpenQr(): void;
  onCleanupDisconnected(): void;
  onJump(): void;
  onMoveDir(dx: number, dz: number): void;
  onMove3d(dx: number, dy: number, dz: number, step?: boolean): void;
  onDismountBalloon(): void;
}

export interface HudRenderState {
  selectedItem: ItemType | null;
  inventory: Partial<Record<ItemType, number>>;
  availableRecipes: RecipeId[];
  controlMode: ControlMode;
  buildDownMode: boolean;
  cameraMode: CameraMode;
  isTouchDevice: boolean;
  mouseLookActive: boolean;
  colorIndex: number;
  hasPersonalSpider: boolean;
  autoTool: ToolType;
  muted: boolean;
  isLan: boolean;
  roomCode: string;
  joinUrl: string;
  qrSvg: string;
  frozenCount: number;
  atChasmEdge: boolean;
  inWater: boolean;
  submerged: boolean;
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
  private toolWrap!: HTMLDivElement;
  private crosshairEl!: HTMLDivElement;
  private itemButtons = new Map<ItemType, { btn: HTMLButtonElement; badge: HTMLSpanElement }>();
  private noneBtn!: HTMLButtonElement;
  private craftButtons = new Map<RecipeId, HTMLButtonElement>();

  private multiPad!: HTMLDivElement;
  private dpadLeft!: HTMLDivElement;
  private chasmChip!: HTMLDivElement;
  private underwaterOverlay!: HTMLDivElement;
  private figureArrows!: HTMLDivElement;
  private landBtn!: HTMLButtonElement;
  private swimPad!: HTMLDivElement;

  private mineRing!: SVGSVGElement;
  private mineCircle!: SVGCircleElement;

  private tooltipEl!: HTMLDivElement;
  private activeTooltipTarget: HTMLElement | null = null;
  private readyRecipes = new Set<RecipeId>();

  private qrModal!: HTMLDivElement;
  private qrFrame!: HTMLDivElement;
  private roomCodePill!: HTMLDivElement;
  private qrLink!: HTMLAnchorElement;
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
    this.colorBtn = this.makeBtn('', () => this.cb.onCycleColor(), 'swatch-btn', 'Figur-Farbe wechseln');

    this.spiderBtn = this.makeBtn(ICONS.spider, () => this.cb.onCallSpider(), '', 'Spinne holen (max. 1)');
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

    topRight.append(this.muteBtn, saveBtn, loadBtn, this.qrBtn, this.cleanupBtn, this.fileInput);
    topRow.append(topLeft, topRight);

    // Chasm edge jump indicator (double-click icon)
    this.chasmChip = document.createElement('div');
    this.chasmChip.className = 'chasm-chip hidden';
    this.chasmChip.innerHTML = ICONS.jump;

    // Soft aqua tint while diving underwater
    this.underwaterOverlay = document.createElement('div');
    this.underwaterOverlay.className = 'underwater-overlay hidden';
    this.root.appendChild(this.underwaterOverlay);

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
        held = true;
        downAt = performance.now();
        this.cb.onMove3d(dx, dy, dz, false);
      });
      const release = (e: PointerEvent) => {
        e.stopPropagation();
        if (held) {
          held = false;
          this.cb.onMove3d(0, 0, 0, false);
        }
      };
      b.addEventListener('pointerup', release);
      b.addEventListener('pointerleave', release);
      b.addEventListener('pointercancel', release);
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (performance.now() - downAt < 220) {
          this.cb.onMove3d(dx, dy, dz, true);
        }
      });
      return b;
    };
    this.landBtn = this.makeBtn(ICONS.close, () => this.cb.onDismountBalloon(), 'float-arrow-btn pos-land', 'Vom Ballon absteigen');
    this.figureArrows.append(
      makeFloatBtn(ICONS.arrowUp, 'pos-n', 0, 0, -1, 'Vorwärts fliegen'),
      makeFloatBtn(ICONS.arrowDown, 'pos-s', 0, 0, 1, 'Rückwärts fliegen'),
      makeFloatBtn(ICONS.arrowLeft, 'pos-w', -1, 0, 0, 'Nach links fliegen'),
      makeFloatBtn(ICONS.arrowRight, 'pos-e', 1, 0, 0, 'Nach rechts fliegen'),
      makeFloatBtn(ICONS.jump, 'pos-up', 0, 1, 0, 'Höher fliegen (E / Leertaste)'),
      makeFloatBtn(ICONS.arrowDown, 'pos-down', 0, -1, 0, 'Tiefer fliegen / Landen (Q / Shift)'),
      this.landBtn
    );
    this.root.appendChild(this.figureArrows);

    // Compact non-intrusive Swim-Up / Dive-Down pill (keeps center clear for 1-click swimming!)
    this.swimPad = document.createElement('div');
    this.swimPad.className = 'swim-pad hidden';
    this.swimPad.append(
      makeFloatBtn(ICONS.jump, 'pos-up', 0, 1, 0, 'Auftauchen / Hochschwimmen (E / Leertaste)'),
      makeFloatBtn(ICONS.arrowDown, 'pos-down', 0, -1, 0, 'Abtauchen / Tieferschwimmen (Q / Shift)')
    );
    this.root.appendChild(this.swimPad);

    // BOTTOM BAR: [ActionMode | AutoTool] [Hotbar items] [Crafting recipes]
    const bottomRow = document.createElement('div');
    bottomRow.className = 'hud-bottom-wrap';

    const modeGroup = document.createElement('div');
    modeGroup.className = 'hud-group';
    this.buildDownBtn = this.makeBtn(ICONS.buildDown, () => this.cb.onToggleBuildDown(), 'hidden', 'Abwärts bauen (Treppen & Leitern)');
    this.toolWrap = document.createElement('div');
    this.toolWrap.className = 'tool-badge-wrap';
    this.toolWrap.innerHTML = toolSvg('hand');
    this.setTooltip(this.toolWrap, `Werkzeug: ${TOOL_LABELS.hand}`);
    modeGroup.append(this.buildDownBtn, this.toolWrap);

    const hotbarGroup = document.createElement('div');
    hotbarGroup.className = 'hud-group hotbar-scroll';

    this.noneBtn = this.makeBtn(
      ICONS.noSelect,
      () => this.cb.onSelectItem(null),
      'active',
      'Laufen, Interagieren & Abbauen (kein Block gewählt)'
    );
    hotbarGroup.appendChild(this.noneBtn);

    for (const item of HOTBAR_ITEMS) {
      const btn = this.makeBtn(itemSvg(item), () => this.cb.onSelectItem(item), '', ITEM_LABELS[item]);
      const badge = document.createElement('span');
      badge.className = 'count-badge';
      badge.textContent = '0';
      btn.appendChild(badge);
      hotbarGroup.appendChild(btn);
      this.itemButtons.set(item, { btn, badge });
    }

    const craftGroup = document.createElement('div');
    craftGroup.className = 'hud-group';
    for (const recipeId of RECIPE_ORDER) {
      const btn = this.makeBtn(
        itemSvg(recipeId),
        () => {
          if (this.readyRecipes.has(recipeId)) this.cb.onCraft(recipeId);
        },
        'craft-disabled',
        recipeTooltip(recipeId, false)
      );
      craftGroup.appendChild(btn);
      this.craftButtons.set(recipeId, btn);
    }

    bottomRow.append(modeGroup, hotbarGroup, craftGroup);
    this.root.append(topRow, this.chasmChip, bottomRow);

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
    const closeBtn = this.makeBtn(ICONS.close, () => this.qrModal.classList.add('hidden'), '', 'Schließen');
    card.append(this.qrFrame, this.roomCodePill, this.qrLink, closeBtn);
    this.qrModal.appendChild(card);
    this.root.appendChild(this.qrModal);

    // Subtle center crosshair shown only during desktop Mouse-Look (Luanti-style)
    this.crosshairEl = document.createElement('div');
    this.crosshairEl.className = 'crosshair hidden';
    this.root.appendChild(this.crosshairEl);

    // Floating mouse-over tooltip element (rendered outside scroll containers)
    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'hud-tooltip hidden';
    this.root.appendChild(this.tooltipEl);
    this.initTooltipListeners();
  }

  setFigureArrows(visible: boolean, screenX: number, screenY: number, isFlying: boolean): void {
    this.figureArrows.classList.toggle('hidden', !visible);
    if (!visible) return;
    const cx = Math.max(110, Math.min(window.innerWidth - 110, screenX));
    const cy = Math.max(110, Math.min(window.innerHeight - 140, screenY));
    this.figureArrows.style.left = `${cx}px`;
    this.figureArrows.style.top = `${cy}px`;
    this.landBtn.classList.toggle('hidden', !isFlying);
  }

  closeModals(): void {
    this.qrModal.classList.add('hidden');
  }

  pulseFallback(): void {
    this.modeBtn.classList.remove('pulse-fallback');
    void this.modeBtn.offsetWidth;
    this.modeBtn.classList.add('pulse-fallback');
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

    // Color swatch
    const look = PLAYER_PALETTE[state.colorIndex % PLAYER_PALETTE.length];
    this.colorBtn.style.background = look.bodyColor;
    this.colorBtn.style.borderColor = look.accentColor;

    // Personal spider badge (max 1)
    this.spiderBadge.textContent = state.hasPersonalSpider ? '1/1' : '0/1';
    this.spiderBadge.classList.toggle('zero', !state.hasPersonalSpider);
    this.setTooltip(
      this.spiderBtn,
      state.hasPersonalSpider ? 'Eigene Spinne rufen & streicheln (1/1)' : 'Eigene Spinne holen (0/1)'
    );

    // Mute
    this.muteBtn.innerHTML = state.muted ? ICONS.soundOff : ICONS.soundOn;
    this.setTooltip(this.muteBtn, state.muted ? 'Ton einschalten' : 'Ton ausschalten');

    // LAN indicator
    this.netDot.className = `status-dot ${state.isLan ? 'online' : 'local'}`;
    this.qrBtn.classList.toggle('hidden', !state.isLan);
    if (state.isLan) {
      this.qrFrame.innerHTML = state.qrSvg;
      this.roomCodePill.textContent = state.roomCode;
      this.qrLink.textContent = state.joinUrl;
      this.qrLink.href = state.joinUrl;
    }

    // Host cleanup button (only shown when frozen players exist on LAN host)
    const showCleanup = state.isLan && state.frozenCount > 0;
    this.cleanupBtn.classList.toggle('hidden', !showCleanup);
    if (showCleanup) {
      this.cleanupBadge.textContent = `${state.frozenCount}`;
      this.setTooltip(this.cleanupBtn, `Eingefrorene Spieler aufräumen (${state.frozenCount})`);
    }

    // Step-down build toggle (visible when a placeable item is selected)
    const showBuildDown = state.selectedItem !== null && state.selectedItem !== 'rubber_balloon' && state.selectedItem !== 'silk_balloon';
    this.buildDownBtn.classList.toggle('hidden', !showBuildDown);
    this.buildDownBtn.classList.toggle('active', state.buildDownMode);
    this.setTooltip(
      this.buildDownBtn,
      state.buildDownMode ? 'Abwärts bauen: AN (Treppen & Leitern)' : 'Abwärts bauen: AUS'
    );

    // Auto tool indicator
    this.toolWrap.innerHTML = toolSvg(state.autoTool);
    this.setTooltip(this.toolWrap, `Automatisches Werkzeug: ${TOOL_LABELS[state.autoTool]}`);

    // Hotbar
    this.noneBtn.classList.toggle('active', state.selectedItem === null);
    for (const [item, { btn, badge }] of this.itemButtons.entries()) {
      const count = state.inventory[item] ?? 0;
      badge.textContent = `${count}`;
      badge.classList.toggle('zero', count <= 0);
      btn.classList.toggle('active', state.selectedItem === item);
      this.setTooltip(btn, `${ITEM_LABELS[item]} (${count})`);
    }

    // Crafting tiles (only valid recipes active; dimmed tiles remain hoverable for tooltips!)
    this.readyRecipes = new Set(state.availableRecipes);
    for (const [recipeId, btn] of this.craftButtons.entries()) {
      const ready = this.readyRecipes.has(recipeId);
      btn.classList.toggle('craft-ready', ready);
      btn.classList.toggle('craft-disabled', !ready);
      btn.setAttribute('aria-disabled', ready ? 'false' : 'true');
      this.setTooltip(btn, recipeTooltip(recipeId, ready));
    }

    // Chasm edge indicator, underwater tint & compact swim up/down pill
    this.chasmChip.classList.toggle('hidden', !state.atChasmEdge);
    this.underwaterOverlay.classList.toggle('hidden', !state.submerged);
    this.swimPad.classList.toggle('hidden', !state.inWater);
  }
}
