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

import { ICONS, faceIconSvg, hatIconSvg, itemSvg, renderMiniAvatarSvg } from './hudIcons';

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
  onToggleSfxMute(): void;
  onToggleAmbientMute(): void;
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
  sfxMuted: boolean;
  ambientMuted: boolean;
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
  activeTrampolineTricks?: ('frontflip' | 'spin' | 'star')[];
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
  private musicBtn!: HTMLButtonElement;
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
  private craftBadge!: HTMLSpanElement;
  private craftBadgeNum!: HTMLSpanElement;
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
  private trickBtns = new Map<'frontflip' | 'spin' | 'star', HTMLButtonElement>();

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

    this.muteBtn = this.makeBtn(ICONS.soundOn, () => this.cb.onToggleSfxMute(), '');
    this.bindTooltip(this.muteBtn, () => t('muteOff'));
    this.musicBtn = this.makeBtn(ICONS.musicOn, () => this.cb.onToggleAmbientMute(), '');
    this.bindTooltip(this.musicBtn, () => t('musicMuteOff'));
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

    topRight.append(this.bedtimeBadgeBtn, this.muteBtn, this.musicBtn, this.fullscreenBtn, saveBtn, loadBtn, this.qrBtn, this.cleanupBtn, infoBtn, this.fileInput);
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
    const craftMiniHammerSvg = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 25L20 13" stroke="currentColor" stroke-width="4.2" stroke-linecap="round"/><path d="M14 7l11 11-4 4-4-4-3-3-4-4z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`;

    this.bagBtn = this.makeBtn(
      bagSvg,
      () => this.toggleInventory(),
      ''
    );
    this.bindTooltip(this.bagBtn, () => t('invOpenTooltip'));
    this.bagBadge = document.createElement('span');
    this.bagBadge.className = 'count-badge hidden';
    this.bagBadge.textContent = '0';
    this.craftBadge = document.createElement('span');
    this.craftBadge.className = 'craft-badge hidden';
    this.craftBadge.innerHTML = craftMiniHammerSvg;
    this.craftBadgeNum = document.createElement('span');
    this.craftBadgeNum.className = 'craft-badge-num';
    this.craftBadgeNum.textContent = '0';
    this.craftBadge.appendChild(this.craftBadgeNum);
    this.bagBtn.append(this.bagBadge, this.craftBadge);
    hotbarGroup.appendChild(this.bagBtn);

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
    this.trickBtns.set('frontflip', flipBtn);
    this.trickBtns.set('spin', spinBtn);
    this.trickBtns.set('star', starBtn);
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

    // Mute (SFX & Music+Water) & Fullscreen
    this.muteBtn.innerHTML = state.sfxMuted ? ICONS.soundOff : ICONS.soundOn;
    this.setTooltip(this.muteBtn, state.sfxMuted ? t('muteOn') : t('muteOff'));
    this.musicBtn.innerHTML = state.ambientMuted ? ICONS.musicOff : ICONS.musicOn;
    this.setTooltip(this.musicBtn, state.ambientMuted ? t('musicMuteOn') : t('musicMuteOff'));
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
    this.bagBadge.classList.toggle('hidden', hiddenTotal <= 0);
    const invOpen = !this.inventoryModal.classList.contains('hidden');
    this.bagBtn.classList.toggle('active', invOpen);

    // Merged crafting indicator badge on top-right of backpack button
    const readyCount = state.availableRecipes.length;
    this.bagBtn.classList.toggle('craft-ready', readyCount > 0);
    this.craftBadge.classList.toggle('hidden', readyCount <= 0);
    this.craftBadgeNum.textContent = `${readyCount}`;
    this.setTooltip(
      this.bagBtn,
      readyCount === 1
        ? `${t('invOpenTooltip')} — ${t('craftOpenReadyOne', { count: 1 })}`
        : readyCount > 1
        ? `${t('invOpenTooltip')} — ${t('craftOpenReadyMany', { count: readyCount })}`
        : t('invOpenTooltip')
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
    const activeTricks = new Set(state.activeTrampolineTricks ?? []);
    for (const [trick, btn] of this.trickBtns.entries()) {
      btn.classList.toggle('active', activeTricks.has(trick));
    }
    const painting = !bouncing && state.paintModeActive;
    this.modeGroupEl.classList.toggle('hidden', bouncing || painting || !showBuildDown);
    this.hotbarGroupEl.classList.toggle('hidden', bouncing || painting);
    this.paintBar.classList.toggle('hidden', !painting);
    this.trampolineBar.classList.toggle('hidden', !bouncing);
  }
}
