import {
  ACCENT_COLORS,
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
  SPIDER_ROLE_TASKS,
  SPIDER_TASK_SPECS,
  SPIDER_WORK_SPECS,
  isFlowerBlock,
  isSpiderTaskAvailable,
} from '@shared/constants';

import {
  formatMessage,
  getDict,
  getLocale,
  onLocaleChange,
  t,
  type TranslationUi,
} from './i18n';
import { DEFAULT_WORLD_CONFIG, type WorldConfig } from '@shared/config/worldConfig';
import { DEFAULT_CLIENT_CONFIG, type ClientConfig } from './config/clientConfig';
import { DayNightDialWidget } from './hud/dayNightDial';
import { InfoModalController } from './hud/infoModal';
import { QrModalController, type HudDomHelpers } from './hud/qrModal';
import { SettingsModalController } from './hud/settingsModal';
import { VirtualJoystick } from './hud/virtualJoystick';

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
  DaySpiderColor,
  FaceStyle,
  HatStyle,
  ItemType,
  PlayerLook,
  RecipeId,
  SpiderColor,
  SpiderMode,
  SpiderRole,
  SpiderTaskId,
  SpiderWorkState,
} from '@shared/types';
import type { AudioChannel, VolumeSettings } from './audio';

import {
  ICONS,
  faceIconSvg,
  hatIconSvg,
  itemSvg,
  paintRandomSvg,
  renderMiniAvatarSvg,
} from './hudIcons';

export interface HudCallbacks {
  onSelectItem(item: ItemType | null): void;
  onSelectBrush(color: SpiderColor | null): void;
  onSmellFlower(flower: ItemType): void;
  onLureNearbySpider(spiderId: string, flower: ItemType): void;
  onExitPaintMode(): void;
  onToggleControlMode(): void;
  onToggleBuildDown(): void;
  onToggleCameraMode(): void;
  onResetCamera(): void;
  onSetLook(patch: Partial<PlayerLook>): void;
  onCallSpider(): void;
  onPetSpider(): void;
  onSetSpiderMode(mode: SpiderMode): void;
  onCommandSpiderWork(task: SpiderTaskId): void;
  onReleaseSpider(): void;
  onToggleMute(): void;
  onToggleFullscreen(): void;
  onCraft(recipeId: RecipeId): void;
  onExportSave(): void;
  onImportSave(file: File): void;
  getVolumes(): VolumeSettings;
  onSetVolume(channel: AudioChannel, value: number): void;
  onOpenQr(): void;
  onStartDemo(): void;
  onExitDemo(): void;
  onRetryP2p?(): void;
  onPlaySolo?(): void;
  onCleanupDisconnected(): void;
  onNewWorld(opts: {
    seed: number;
    sizeChunks: number;
    walkableClouds: boolean;
    nightMode?: boolean;
  }): void;
  onSetBedtimeMode(dusks: 0 | 1 | 2): void;
  onUpdateWorldConfig?(patch: Partial<WorldConfig>): void;
  onUpdateClientConfig?(patch: Partial<ClientConfig>): void;
  onResetClientConfig?(): void;
  onMove3d(dx: number, dy: number, dz: number, step?: boolean): void;
  onDismountBalloon(): void;
  onDiveStart(): void;
  onPerformAirTrick(trick: 'frontflip' | 'spin' | 'star' | 'exit'): void;
}

export interface HudRenderState {
  selectedItem: ItemType | null;
  activeBrushColor: SpiderColor | null;
  paintModeActive: boolean;
  inventory: Partial<Record<ItemType, number>>;
  availableRecipes: RecipeId[];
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
  spiderActiveTask?: SpiderTaskId | null;
  spiderLastOrderedTask?: SpiderTaskId | null;
  hasSilkFan: boolean;
  muted: boolean;
  isFullscreen: boolean;
  sessionMode: 'local' | 'lan' | 'p2p-host' | 'p2p-client';
  sessionConnected: boolean;
  peerCount: number;
  connectedClients: number;
  isHostAdmin?: boolean;
  p2pPhase?: 'idle' | 'relays' | 'waiting_host' | 'loading_world' | 'connected' | 'error';
  relayCount?: number;
  p2pError?: string;
  roomCode: string;
  joinUrl: string;
  qrSvg: string;
  frozenCount: number;
  worldSeed: number;
  worldSizeChunks: number;
  walkableClouds: boolean;
  nightMode?: boolean;
  dayTime?: number;
  demoMode?: boolean;
  bedtime?: { dusksRemaining: number; triggered: boolean } | null;
  worldConfig?: WorldConfig;
  clientConfig?: ClientConfig;
  atChasmEdge: boolean;
  onTrampolineJump?: boolean;
  activeTrampolineTricks?: ('frontflip' | 'spin' | 'star')[];
  nearbyLurableSpider?: { spiderId: string; color: SpiderColor; flower: ItemType } | null;
  isFlying?: boolean;
  isDiving?: boolean;
  isSubmerged?: boolean;
  canDive?: boolean;
  hasHardwareKeyboard?: boolean;
}

/**
 * Pure icon-based HUD — strictly NO text menus (SPECS.md §1).
 * Uses only SVG icons, color tiles, badges, ghosts, and numeric counters.
 */
export class HudUI {
  private root: HTMLElement;
  private cb: HudCallbacks;

  private modeBtn!: HTMLButtonElement;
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
  private invPassiveItems = new Map<ItemType, { el: HTMLElement; badge: HTMLSpanElement }>();
  private invCollectedRow!: HTMLDivElement;
  private invCategoryRows = new Map<'blocks' | 'woodwork' | 'toys' | 'nature', { row: HTMLDivElement; items: ItemType[] }>();
  private lureSpiderBtn!: HTMLButtonElement;
  private lureSpiderTarget: { spiderId: string; flower: ItemType } | null = null;
  private underwaterVeil!: HTMLDivElement;
  private joystick!: VirtualJoystick;
  private vertPad!: HTMLDivElement;
  private vertUpBtn!: HTMLButtonElement;
  private vertDownBtn!: HTMLButtonElement;
  private vertDismountBtn!: HTMLButtonElement;
  private vertPadDy = 0;
  private diveBtn!: HTMLButtonElement;
  private inventoryModal!: HTMLDivElement;
  private bagBtn!: HTMLButtonElement;
  private bagBadge!: HTMLSpanElement;
  private craftBadge!: HTMLSpanElement;
  private craftBadgeNum!: HTMLSpanElement;
  private noneBtn!: HTMLButtonElement;
  private craftButtons = new Map<RecipeId, HTMLButtonElement>();
  private lastInventory: Partial<Record<ItemType, number>> = {};
  private hasSeenInventory = false;

  private topRowEl!: HTMLDivElement;
  private bottomRowEl!: HTMLDivElement;
  private dayNightDial!: DayNightDialWidget;
  private dayNightDialEl!: HTMLDivElement;
  private chasmChip!: HTMLDivElement;
  private figureArrows!: HTMLDivElement;
  private landBtn!: HTMLButtonElement;
  private horizArrowBtns: { btn: HTMLButtonElement; labelKey: keyof TranslationUi }[] = [];
  private modeGroupEl!: HTMLDivElement;
  private hotbarGroupEl!: HTMLDivElement;
  private trampolineBar!: HTMLDivElement;
  private trickBtns = new Map<'frontflip' | 'spin' | 'star', { btn: HTMLButtonElement; badge: HTMLSpanElement }>();
  private trickComboPill!: HTMLDivElement;
  private trickComboSlots: HTMLSpanElement[] = [];

  private mineRing!: SVGSVGElement;
  private mineCircle!: SVGCircleElement;

  private tooltipEl!: HTMLDivElement;
  private p2pOverlay!: HTMLDivElement;
  private p2pOverlayCode!: HTMLDivElement;
  private p2pOverlayStatus!: HTMLDivElement;
  private p2pOverlayMeta!: HTMLDivElement;
  private p2pOverlayHint!: HTMLParagraphElement;
  private activeTooltipTarget: HTMLElement | null = null;
  private readyRecipes = new Set<RecipeId>();
  private localizedRefreshers: (() => void)[] = [];
  private lastState: HudRenderState | null = null;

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
  private spiderTasksRow!: HTMLDivElement;
  private spiderTaskKey = '';
  private spiderTaskBtns = new Map<SpiderTaskId, HTMLButtonElement>();
  private spiderModeCurrent: SpiderMode = 'follow';
  private activeArrowHeldCount = 0;

  private qrModal!: QrModalController;
  private infoModal!: InfoModalController;
  private settingsModal!: SettingsModalController;
  private bedtimeBadgeBtn!: HTMLButtonElement;
  private bedtimeBadgeCount!: HTMLSpanElement;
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
    if (this.infoModal) {
      this.infoModal.langSelect.value = getLocale();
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
    this.topRowEl = topRow;

    const topLeft = document.createElement('div');
    topLeft.className = 'hud-group';

    this.modeBtn = this.makeBtn(ICONS.oneBtn, () => this.cb.onToggleControlMode(), '');
    this.bindTooltip(this.modeBtn, () => t('mouseLookStartTooltip'));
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

    topLeft.append(this.modeBtn, resetBtn, this.colorBtn, this.spiderBtn);

    const topRight = document.createElement('div');
    topRight.className = 'hud-group';

    this.muteBtn = this.makeBtn(ICONS.soundOn, () => this.cb.onToggleMute(), '');
    this.bindTooltip(this.muteBtn, () => t('muteOff'));

    this.fileInput = document.createElement('input');
    this.fileInput.type = 'file';
    this.fileInput.accept = '.json,.spinnenland.json';
    this.fileInput.className = 'hidden';
    this.fileInput.addEventListener('change', () => {
      const f = this.fileInput.files?.[0];
      if (f) this.cb.onImportSave(f);
      this.fileInput.value = '';
    });

    this.qrBtn = this.makeBtn(
      ICONS.qr,
      () => {
        this.cb.onOpenQr();
        this.qrModal.open();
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
        this.qrModal.close();
        this.infoModal.toggle();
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
        this.qrModal.close();
        this.infoModal.open();
      },
      'hidden'
    );
    this.bedtimeBadgeCount = document.createElement('span');
    this.bedtimeBadgeCount.className = 'count-badge';
    this.bedtimeBadgeBtn.appendChild(this.bedtimeBadgeCount);

    topRight.append(this.bedtimeBadgeBtn, this.muteBtn, this.fullscreenBtn, this.qrBtn, this.cleanupBtn, infoBtn, this.fileInput);

    this.dayNightDial = new DayNightDialWidget();
    this.dayNightDialEl = this.dayNightDial.element;
    this.bindTooltip(this.dayNightDialEl, () => t('dayNightDialTooltip'));

    topRow.append(topLeft, this.dayNightDialEl, topRight);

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
    this.bottomRowEl = bottomRow;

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
    // Clean neutral buttons (no permanent green glow) + numbered slot badges + visual 2-slot combo pill!
    const trickSvgs: Record<'frontflip' | 'spin' | 'star', string> = {
      frontflip: `<svg viewBox="0 0 32 32"><path d="M9 21a8 8 0 1 1 13 3" fill="none" stroke="#ff7043" stroke-width="3" stroke-linecap="round"/><path d="M19 25l4-1-1-4" fill="none" stroke="#ff7043" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      spin: `<svg viewBox="0 0 32 32"><ellipse cx="16" cy="16" rx="10" ry="5" fill="none" stroke="#42a5f5" stroke-width="3"/><path d="M23 11l3 4-5 1" fill="none" stroke="#42a5f5" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      star: `<svg viewBox="0 0 32 32"><path d="M16 5l3.2 6.8 7.3 1-5.3 5.1 1.3 7.2L16 21.6 9.5 25.1l1.3-7.2-5.3-5.1 7.3-1z" fill="#ffca28" stroke="#f57f17" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
    };
    const makeTrickBtn = (trick: 'frontflip' | 'spin' | 'star', labelKey: 'trickFrontflip' | 'trickSpin' | 'trickStar') => {
      const btn = this.makeBtn(trickSvgs[trick], () => this.cb.onPerformAirTrick(trick), '');
      this.bindTooltip(btn, () => t(labelKey));
      const badge = document.createElement('span');
      badge.className = 'count-badge trick-slot-badge hidden';
      btn.appendChild(badge);
      this.trickBtns.set(trick, { btn, badge });
      return btn;
    };
    this.trampolineBar = document.createElement('div');
    this.trampolineBar.className = 'hud-group trampoline-bar hidden';
    const flipBtn = makeTrickBtn('frontflip', 'trickFrontflip');
    const spinBtn = makeTrickBtn('spin', 'trickSpin');
    const starBtn = makeTrickBtn('star', 'trickStar');

    // Visual 2-slot combo indicator: [1] + [2]
    this.trickComboPill = document.createElement('div');
    this.trickComboPill.className = 'trampoline-combo-pill';
    const slot1 = document.createElement('span');
    slot1.className = 'combo-slot';
    const plus = document.createElement('span');
    plus.className = 'combo-plus';
    plus.textContent = '+';
    const slot2 = document.createElement('span');
    slot2.className = 'combo-slot';
    this.trickComboSlots = [slot1, slot2];
    this.trickComboPill.append(slot1, plus, slot2);

    const exitJumpBtn = this.makeBtn(
      ICONS.arrowRight,
      () => this.cb.onPerformAirTrick('exit'),
      ''
    );
    this.bindTooltip(exitJumpBtn, () => t('trampolineExit'));
    this.trampolineBar.append(flipBtn, spinBtn, starBtn, this.trickComboPill, exitJumpBtn);

    bottomRow.append(modeGroup, hotbarGroup, this.paintBar, this.trampolineBar);
    this.lureSpiderBtn = this.makeBtn(
      '',
      () => {
        if (this.lureSpiderTarget) {
          this.cb.onLureNearbySpider(this.lureSpiderTarget.spiderId, this.lureSpiderTarget.flower);
        }
      },
      'lure-spider-btn craft-ready hidden'
    );
    this.root.append(topRow, this.chasmChip, this.lureSpiderBtn, bottomRow);

    // Subtle translucent underwater screen tint while submerged
    this.underwaterVeil = document.createElement('div');
    this.underwaterVeil.className = 'underwater-veil hidden';
    this.root.appendChild(this.underwaterVeil);

    // Bottom-left analog virtual joystick (balloon flight, diving, & touch-only walk/swim)
    this.joystick = new VirtualJoystick(this.root, {
      onLockedAttempt: () => this.pulseSpiderHint(),
    });

    // Bottom-right vertical action pad (Up / Down / Dismount) for balloon flight & diving
    this.vertPad = document.createElement('div');
    this.vertPad.className = 'vjoy-vert-pad hidden';
    const makeVertBtn = (svg: string, dy: number): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'icon-btn';
      b.innerHTML = svg;
      let held = false;
      b.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        b.setPointerCapture?.(e.pointerId);
        held = true;
        this.vertPadDy = dy;
      });
      const release = (e: PointerEvent) => {
        e.stopPropagation();
        if (held) {
          held = false;
          if (this.vertPadDy === dy) this.vertPadDy = 0;
        }
      };
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      return b;
    };
    this.vertUpBtn = makeVertBtn(ICONS.arrowUp, 1);
    this.bindTooltip(this.vertUpBtn, () => t('diveUpTooltip'));
    this.vertDownBtn = makeVertBtn(ICONS.arrowDown, -1);
    this.bindTooltip(this.vertDownBtn, () => t('diveDownTooltip'));
    this.vertDismountBtn = this.makeBtn(ICONS.close, () => this.cb.onDismountBalloon(), '');
    this.bindTooltip(this.vertDismountBtn, () => t('dismountBalloon'));
    this.vertPad.append(this.vertUpBtn, this.vertDownBtn, this.vertDismountBtn);
    this.root.appendChild(this.vertPad);

    // Floating touch Dive button shown in deep water (>= 2 blocks deep) before diving
    this.diveBtn = this.makeBtn(
      `<svg viewBox="0 0 32 32"><path d="M5 11c2.5-2 5-2 7.5 0s5 2 7.5 0 5-2 7 0" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M16 14v11M11 20l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      () => this.cb.onDiveStart(),
      'dive-btn hidden'
    );
    this.bindTooltip(this.diveBtn, () => t('diveBtnTooltip'));
    this.root.appendChild(this.diveBtn);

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

    // Passive / Collected row: flowers are clickable to smell (never build tools), paint_base & silk_fan are passive badges
    this.invCollectedRow = document.createElement('div');
    this.invCollectedRow.className = 'inventory-row inventory-collected-row hidden';
    const collectedCatIcon = document.createElement('div');
    collectedCatIcon.className = 'cat-icon';
    collectedCatIcon.innerHTML = itemSvg('flower_vase');
    this.bindTooltip(collectedCatIcon, () => t('collectedRowTooltip'));
    this.invCollectedRow.appendChild(collectedCatIcon);
    for (const item of PASSIVE_INVENTORY_ITEMS) {
      const badge = document.createElement('span');
      badge.className = 'count-badge zero';
      badge.textContent = '0';
      if (isFlowerBlock(item as Parameters<typeof isFlowerBlock>[0])) {
        const btn = this.makeBtn(
          itemSvg(item),
          () => {
            this.cb.onSmellFlower(item);
            this.inventoryModal.classList.add('hidden');
          },
          'collected-flower-btn'
        );
        this.bindTooltip(btn, () => getDict().items[item]);
        btn.appendChild(badge);
        this.invCollectedRow.appendChild(btn);
        this.invPassiveItems.set(item, { el: btn, badge });
      } else {
        const wrap = document.createElement('div');
        wrap.className = 'icon-btn passive-inv-badge hidden';
        wrap.innerHTML = itemSvg(item);
        this.bindTooltip(wrap, () => getDict().items[item]);
        wrap.appendChild(badge);
        this.invCollectedRow.appendChild(wrap);
        this.invPassiveItems.set(item, { el: wrap, badge });
      }
    }
    invCard.appendChild(this.invCollectedRow);

    const catSvgs: Record<'blocks' | 'woodwork' | 'toys' | 'nature', string> = {
      blocks: itemSvg('dirt'),
      woodwork: itemSvg('wood_wall'),
      toys: itemSvg('silk_balloon'),
      nature: itemSvg('flower_red'),
    };

    for (const cat of INVENTORY_CATEGORIES) {
      const activeItems = cat.items.filter((it) => !PASSIVE_INVENTORY_ITEMS.has(it));
      if (activeItems.length === 0) continue;
      const row = document.createElement('div');
      row.className = 'inventory-row';
      const catIcon = document.createElement('div');
      catIcon.className = 'cat-icon';
      catIcon.innerHTML = catSvgs[cat.id];
      this.bindTooltip(catIcon, () => getDict().categories[cat.id]);
      row.appendChild(catIcon);
      for (const item of activeItems) {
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
            if (item === 'silk_balloon') {
              this.cb.onSelectItem('silk_balloon');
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
      this.invCategoryRows.set(cat.id, { row, items: activeItems });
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

    // Shared DOM helpers for extracted modal controllers
    const domHelpers: HudDomHelpers = {
      makeBtn: (svg, onClick, extraClass) => this.makeBtn(svg, onClick, extraClass),
      bindTooltip: (el, getText) => this.bindTooltip(el, getText),
      bindText: (el, getText) => this.bindText(el, getText),
    };
    this.qrModal = new QrModalController(this.root, domHelpers, {
      onStartDemo: () => this.cb.onStartDemo(),
      onExitDemo: () => this.cb.onExitDemo(),
      onOpenDemoSettings: () => this.settingsModal.open('demo'),
    });
    this.infoModal = new InfoModalController(this.root, domHelpers, {
      onNewWorld: (opts) => this.cb.onNewWorld(opts),
      onSetBedtimeMode: (dusks) => this.cb.onSetBedtimeMode(dusks),
      onExportSave: () => this.cb.onExportSave(),
      onImportSaveClick: () => this.fileInput.click(),
      getVolumes: () => this.cb.getVolumes(),
      onSetVolume: (channel, value) => this.cb.onSetVolume(channel, value),
      onOpenSettings: () => this.settingsModal.open(),
      onPlaySolo: () => this.cb.onPlaySolo?.(),
    });
    this.settingsModal = new SettingsModalController(this.root, domHelpers, {
      onUpdateWorldConfig: (patch) => this.cb.onUpdateWorldConfig?.(patch),
      onUpdateClientConfig: (patch) => this.cb.onUpdateClientConfig?.(patch),
      onResetAllClientConfig: () => this.cb.onResetClientConfig?.(),
      onBackToInfo: () => {
        this.settingsModal.close();
        this.infoModal.open();
      },
    });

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
    this.spiderTasksRow = document.createElement('div');
    this.spiderTasksRow.className = 'popover-row spider-tasks-row';
    actionRow.append(petBtn, this.spiderModeToggleBtn, releaseBtn);

    this.spiderPopover.append(this.spiderRoleBadge, this.spiderTasksRow, actionRow);
    this.root.appendChild(this.spiderPopover);

    // Floating mouse-over tooltip element (rendered outside scroll containers)
    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'hud-tooltip hidden';
    this.root.appendChild(this.tooltipEl);
    this.initTooltipListeners();

    // Clear full-screen P2P connecting overlay for guest clients until welcome snapshot arrives
    this.p2pOverlay = document.createElement('div');
    this.p2pOverlay.className = 'goodnight-overlay p2p-connect-overlay hidden';
    const p2pCard = document.createElement('div');
    p2pCard.className = 'goodnight-card';
    const p2pTitle = document.createElement('h2');
    p2pTitle.className = 'goodnight-title';
    p2pTitle.textContent = 'Spinnenland';
    this.p2pOverlayCode = document.createElement('div');
    this.p2pOverlayCode.className = 'room-code-pill';
    const p2pStatusRow = document.createElement('div');
    p2pStatusRow.className = 'p2p-status-row';
    const p2pDot = document.createElement('span');
    p2pDot.className = 'p2p-pulse-dot';
    this.p2pOverlayStatus = document.createElement('div');
    this.p2pOverlayStatus.className = 'p2p-status-text';
    p2pStatusRow.append(p2pDot, this.p2pOverlayStatus);
    this.p2pOverlayMeta = document.createElement('div');
    this.p2pOverlayMeta.className = 'qr-host-status';
    this.p2pOverlayHint = document.createElement('p');
    this.p2pOverlayHint.className = 'goodnight-subtitle';
    this.bindText(this.p2pOverlayHint, () => t('p2pConnectHint'));
    const p2pBtnRow = document.createElement('div');
    p2pBtnRow.className = 'p2p-btn-row';
    const p2pRetryBtn = document.createElement('button');
    p2pRetryBtn.type = 'button';
    p2pRetryBtn.className = 'world-create-btn';
    this.bindText(p2pRetryBtn, () => t('p2pRetryBtn'));
    p2pRetryBtn.addEventListener('click', () => this.cb.onRetryP2p?.());
    const p2pSoloBtn = document.createElement('button');
    p2pSoloBtn.type = 'button';
    p2pSoloBtn.className = 'world-create-btn p2p-solo-btn';
    this.bindText(p2pSoloBtn, () => t('p2pPlaySoloBtn'));
    p2pSoloBtn.addEventListener('click', () => this.cb.onPlaySolo?.());
    p2pBtnRow.append(p2pRetryBtn, p2pSoloBtn);
    p2pCard.append(
      p2pTitle,
      this.p2pOverlayCode,
      p2pStatusRow,
      this.p2pOverlayMeta,
      this.p2pOverlayHint,
      p2pBtnRow
    );
    this.p2pOverlay.appendChild(p2pCard);
    this.root.appendChild(this.p2pOverlay);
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
    this.qrModal.close();
    this.infoModal.close();
    this.inventoryModal.classList.toggle('hidden');
  }

  getJoystickValue(): { x: number; y: number } {
    return this.joystick.getValue();
  }

  isJoystickActive(): boolean {
    return this.joystick.isActive();
  }

  getVerticalPadDy(): number {
    return this.vertPadDy;
  }

  setFigureArrows(_visible: boolean, _screenX: number, _screenY: number, _isFlying: boolean): void {
    // Replaced by corner virtual joystick + vertical action pad so the figure stays fully visible!
    this.figureArrows.classList.add('hidden');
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
    this.qrModal.close();
    this.infoModal.close();
    this.settingsModal.close();
    this.customizerPopover.classList.add('hidden');
    this.spiderPopover.classList.add('hidden');
    this.inventoryModal.classList.add('hidden');
  }

  setDayTime(dayTime: number): void {
    this.dayNightDial.setDayTime(dayTime);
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

    // Control mode: desktop First-Person toggle; touch shows exit button while in First-Person
    const inFirstPerson = state.cameraMode === 'first_person' || state.mouseLookActive;
    this.crosshairEl.classList.toggle('hidden', !inFirstPerson);
    const showModeBtn = !state.isTouchDevice || inFirstPerson;
    this.modeBtn.classList.toggle('hidden', !showModeBtn);
    if (showModeBtn) {
      this.modeBtn.innerHTML = inFirstPerson ? ICONS.camFree : ICONS.oneBtn;
      this.modeBtn.classList.toggle('active', inFirstPerson);
      this.setTooltip(
        this.modeBtn,
        inFirstPerson ? t('mouseLookActiveTooltip') : t('mouseLookStartTooltip')
      );
    }

    // Minimalist analog Day/Night clock dial (visible only in Day/Night mode)
    const showDial = Boolean(state.nightMode);
    this.dayNightDialEl.classList.toggle('hidden', !showDial);
    if (showDial && state.dayTime !== undefined) {
      this.setDayTime(state.dayTime);
    }

    // Camera mode
    this.dayNightDial.setPhases(
      state.worldConfig?.duskStart ?? 0.625,
      state.worldConfig?.nightStart ?? 0.6875,
      state.worldConfig?.dawnStart ?? 0.9375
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

    const role: SpiderRole = state.spiderRole ?? 'play';
    const workSpec = SPIDER_WORK_SPECS[role];
    const roleLabel = dict.spiderRoles[role];
    const workState: SpiderWorkState = state.spiderWorkState ?? 'idle';
    const isBusy = workState !== 'idle';
    const dotHex = state.spiderColorHex ?? '#ab47bc';
    this.spiderRoleBadge.innerHTML = `<span class="evo-dot unlocked" style="background:${dotHex}"></span><span class="cat-icon">${itemSvg(workSpec.outputItem)}</span>`;
    this.setTooltip(this.spiderRoleBadge, t('spiderTalent', { role: roleLabel }));

    // Show ONLY currently buildable tasks for this spider role (consecutive click 2x starts auto-loop!)
    const availableTasks = SPIDER_ROLE_TASKS[role].filter((task) =>
      isSpiderTaskAvailable(task, state.inventory)
    );
    const nextTaskKey = `${role}:${availableTasks.join(',')}`;
    if (nextTaskKey !== this.spiderTaskKey) {
      this.spiderTaskKey = nextTaskKey;
      this.spiderTasksRow.innerHTML = '';
      this.spiderTaskBtns.clear();
      for (const task of availableTasks) {
        const iconHtml =
          task === 'paint_random'
            ? paintRandomSvg()
            : itemSvg(SPIDER_TASK_SPECS[task].outputItem);
        const btn = this.makeBtn(
          iconHtml,
          () => {
            this.cb.onCommandSpiderWork(task);
            this.spiderPopover.classList.add('hidden');
          },
          'spider-task-btn'
        );
        const badge = document.createElement('span');
        badge.className = 'task-loop-badge hidden';
        badge.textContent = '↻';
        btn.appendChild(badge);
        this.spiderTasksRow.appendChild(btn);
        this.spiderTaskBtns.set(task, btn);
      }
    }

    for (const [task, btn] of this.spiderTaskBtns.entries()) {
      const tSpec = SPIDER_TASK_SPECS[task];
      const taskLabel =
        task === 'paint_random' ? t('spiderTaskRandomPaint') : dict.items[tSpec.outputItem];
      const isActiveTask = isBusy && state.spiderActiveTask === task;
      const isLoopingTask = Boolean(state.spiderLoopWork && state.spiderActiveTask === task);
      const isReadyToLoop = !isLoopingTask && state.spiderLastOrderedTask === task;
      btn.classList.toggle('active', isActiveTask || isLoopingTask);
      btn.classList.toggle('loop-active', isLoopingTask);
      btn.classList.toggle('craft-ready', !isActiveTask && !isLoopingTask);
      const loopBadge = btn.querySelector('.task-loop-badge');
      if (loopBadge) loopBadge.classList.toggle('hidden', !isLoopingTask);

      const secs = Math.round(tSpec.durationMs / 1000);
      if (isLoopingTask) {
        this.setTooltip(btn, t('spiderLoopActiveTooltip', { role: taskLabel }));
      } else if (isActiveTask) {
        this.setTooltip(
          btn,
          workState === 'briefing'
            ? t('spiderBriefing', { role: taskLabel })
            : workState === 'going_to_work'
            ? t('spiderGoingToWork', { role: taskLabel })
            : workState === 'working'
            ? t('spiderWorking', { pct: Math.round((state.spiderWorkProgress ?? 0) * 100) })
            : t('spiderDelivering')
        );
      } else if (isReadyToLoop) {
        this.setTooltip(btn, t('spiderOrderLoopHint', { role: taskLabel, secs }));
      } else {
        this.setTooltip(btn, t('spiderWorkOrder', { role: taskLabel, secs }));
      }
    }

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
    let hostStatus: string | undefined;
    if (state.sessionMode === 'p2p-host') {
      const base = t('p2pHostReady', {
        relays: state.relayCount ?? 0,
        count: state.peerCount,
      });
      hostStatus = state.p2pError ? `${base} · ${state.p2pError}` : base;
    }
    if (state.roomCode) {
      this.qrModal.update(
        state.qrSvg,
        state.roomCode,
        state.joinUrl,
        hostStatus,
        state.connectedClients
      );
    }

    // Clear P2P guest connecting overlay (shown until welcome snapshot arrives)
    const showP2pOverlay = state.sessionMode === 'p2p-client' && !state.sessionConnected;
    this.p2pOverlay.classList.toggle('hidden', !showP2pOverlay);
    if (showP2pOverlay) {
      this.p2pOverlayCode.textContent = state.roomCode;
      this.p2pOverlayStatus.textContent = t('inviteP2pClientConnecting', { room: state.roomCode });
      const metaParts = [`Relays: ${state.relayCount ?? 0}`];
      if (state.p2pPhase && state.p2pPhase !== 'connected') {
        metaParts.push(state.p2pPhase);
      }
      if (state.p2pError) {
        metaParts.push(state.p2pError);
      }
      this.p2pOverlayMeta.textContent = metaParts.join(' · ');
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

    // Passive / Collected row update
    let hasAnyPassive = false;
    for (const [item, { el, badge }] of this.invPassiveItems.entries()) {
      const count = state.inventory[item] ?? 0;
      el.classList.toggle('hidden', count <= 0);
      if (count <= 0) continue;
      hasAnyPassive = true;
      badge.textContent = `${count}`;
      badge.classList.toggle('zero', false);
      this.setTooltip(el, `${dict.items[item]} (${count})`);
    }
    this.invCollectedRow.classList.toggle('hidden', !hasAnyPassive);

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

    // Info modal world generator & host-only bedtime/demo controls
    const canGenerateWorld =
      state.isHostAdmin !== false &&
      (state.sessionMode === 'local' ||
        state.sessionMode === 'p2p-host' ||
        state.sessionMode === 'lan');
    this.qrModal.setDemoAllowed(true);
    this.infoModal.update({
      canGenerateWorld,
      canOpenSettings: true,
      canLeaveP2p: state.sessionMode === 'p2p-client',
      worldSeed: state.worldSeed,
      worldSizeChunks: state.worldSizeChunks,
      walkableClouds: state.walkableClouds,
      nightMode: state.nightMode ?? true,
      bedtime: state.bedtime ?? null,
    });
    this.settingsModal.update({
      visible: !state.demoMode,
      showAllSettings: state.sessionMode === 'lan' && state.isHostAdmin === true,
      canEditWorld: canGenerateWorld,
      worldConfig: state.worldConfig ?? DEFAULT_WORLD_CONFIG,
      clientConfig: state.clientConfig ?? DEFAULT_CLIENT_CONFIG,
    });
    const showBedtimeBadge = Boolean(state.bedtime && !state.bedtime.triggered);
    this.bedtimeBadgeBtn.classList.toggle('hidden', !showBedtimeBadge);
    if (showBedtimeBadge && state.bedtime) {
      this.bedtimeBadgeCount.textContent = `${state.bedtime.dusksRemaining}×`;
      this.setTooltip(
        this.bedtimeBadgeBtn,
        t('bedtimeArmedTooltip', { count: state.bedtime.dusksRemaining })
      );
    }

    // Demo Mode: hide all HUD menus & keep only the scannable QR code in top-right!
    const inDemo = Boolean(state.demoMode);
    this.topRowEl.classList.toggle('hidden', inDemo);
    this.bottomRowEl.classList.toggle('hidden', inDemo);
    this.qrModal.setDemoCornerVisible(inDemo);
    if (inDemo) {
      this.closeModals();
      this.chasmChip.classList.add('hidden');
      this.lureSpiderBtn.classList.add('hidden');
      this.lureSpiderTarget = null;
      this.figureArrows.classList.add('hidden');
      this.crosshairEl.classList.add('hidden');
      this.underwaterVeil.classList.add('hidden');
      this.joystick.setVisible(false);
      this.vertPad.classList.add('hidden');
      this.diveBtn.classList.add('hidden');
      this.vertPadDy = 0;
      if (state.roomCode) {
        this.qrModal.update(
          state.qrSvg,
          state.roomCode,
          state.joinUrl,
          hostStatus,
          state.connectedClients
        );
      }
      return;
    }

    // Underwater translucent veil while submerged
    this.underwaterVeil.classList.toggle('hidden', !state.isSubmerged);

    // Virtual joystick + vertical action pad visibility rules
    const flying = Boolean(state.isFlying);
    const diving = Boolean(state.isDiving);
    const bouncing = Boolean(state.onTrampolineJump);
    const showWalkJoystick =
      state.isTouchDevice &&
      !bouncing &&
      !flying &&
      !diving &&
      (!state.hasHardwareKeyboard || inFirstPerson);
    this.joystick.setVisible(flying || diving || showWalkJoystick);
    this.joystick.setLocked(flying && !state.hasSilkFan);

    const showVertPad = flying || diving;
    this.vertPad.classList.toggle('hidden', !showVertPad);
    if (!showVertPad) this.vertPadDy = 0;
    this.vertDismountBtn.classList.toggle('hidden', !flying);
    this.setTooltip(this.vertUpBtn, flying ? t('flyUp') : t('diveUpTooltip'));
    this.setTooltip(this.vertDownBtn, flying ? t('flyDown') : t('diveDownTooltip'));

    const showDiveBtn =
      state.isTouchDevice && Boolean(state.canDive) && !diving && !flying && !bouncing;
    this.diveBtn.classList.toggle('hidden', !showDiveBtn);

    // Chasm edge indicator
    this.chasmChip.classList.toggle('hidden', !state.atChasmEdge);

    // Contextual Spider Flower Lure button (near a wild spider with its desired flower in inventory)
    const lure = state.nearbyLurableSpider ?? null;
    if (lure && !state.onTrampolineJump) {
      const changed =
        !this.lureSpiderTarget ||
        this.lureSpiderTarget.spiderId !== lure.spiderId ||
        this.lureSpiderTarget.flower !== lure.flower;
      this.lureSpiderTarget = { spiderId: lure.spiderId, flower: lure.flower };
      if (changed) {
        this.lureSpiderBtn.innerHTML = itemSvg(lure.flower);
      }
      this.lureSpiderBtn.style.borderColor = SPIDER_COLOR_HEX[lure.color];
      this.setTooltip(
        this.lureSpiderBtn,
        t('lureSpiderBtn', { item: dict.items[lure.flower] })
      );
      this.lureSpiderBtn.classList.remove('hidden');
    } else {
      this.lureSpiderTarget = null;
      this.lureSpiderBtn.classList.add('hidden');
    }

    // Swap bottom bar between Trampoline Jump Tricks, Contextual Paint Mode, and normal Hotbar
    const orderedTricks = (state.activeTrampolineTricks ?? []).slice(0, 2);
    const trickIcons: Record<'frontflip' | 'spin' | 'star', string> = {
      frontflip: `<svg viewBox="0 0 32 32"><path d="M9 21a8 8 0 1 1 13 3" fill="none" stroke="#ff7043" stroke-width="3" stroke-linecap="round"/><path d="M19 25l4-1-1-4" fill="none" stroke="#ff7043" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      spin: `<svg viewBox="0 0 32 32"><ellipse cx="16" cy="16" rx="10" ry="5" fill="none" stroke="#42a5f5" stroke-width="3"/><path d="M23 11l3 4-5 1" fill="none" stroke="#42a5f5" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      star: `<svg viewBox="0 0 32 32"><path d="M16 5l3.2 6.8 7.3 1-5.3 5.1 1.3 7.2L16 21.6 9.5 25.1l1.3-7.2-5.3-5.1 7.3-1z" fill="#ffca28" stroke="#f57f17" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
    };
    for (const [trick, { btn, badge }] of this.trickBtns.entries()) {
      const slotIdx = orderedTricks.indexOf(trick);
      btn.classList.toggle('active', slotIdx !== -1);
      badge.classList.toggle('hidden', slotIdx === -1);
      if (slotIdx !== -1) badge.textContent = `${slotIdx + 1}`;
    }
    this.trickComboPill.classList.toggle('combo-full', orderedTricks.length === 2);
    for (let i = 0; i < 2; i++) {
      const slot = this.trickComboSlots[i];
      const tr = orderedTricks[i];
      slot.classList.toggle('filled', Boolean(tr));
      if (slot.dataset.trick !== (tr ?? '')) {
        slot.dataset.trick = tr ?? '';
        slot.innerHTML = tr ? trickIcons[tr] : '';
      }
    }
    const painting = !bouncing && state.paintModeActive;
    this.modeGroupEl.classList.toggle('hidden', bouncing || painting || !showBuildDown);
    this.hotbarGroupEl.classList.toggle('hidden', bouncing || painting);
    this.paintBar.classList.toggle('hidden', !painting);
    this.trampolineBar.classList.toggle('hidden', !bouncing);
  }
}
