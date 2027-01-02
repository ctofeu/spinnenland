import type { ConfigCategory, ConfigFieldSpec } from '@shared/config/schema';
import {
  DEFAULT_WORLD_CONFIG,
  WORLD_CONFIG_SPECS,
  type WorldConfig,
} from '@shared/config/worldConfig';
import {
  CLIENT_CONFIG_SPECS,
  DEFAULT_CLIENT_CONFIG,
  type ClientConfig,
} from '../config/clientConfig';
import { ICONS } from '../hudIcons';
import { getLocale, t, type TranslationUi } from '../i18n';
import type { HudDomHelpers } from './qrModal';

export interface SettingsModalCallbacks {
  onUpdateWorldConfig(patch: Partial<WorldConfig>): void;
  onUpdateClientConfig(patch: Partial<ClientConfig>): void;
  onResetAllClientConfig(): void;
  onBackToInfo(): void;
}

export interface SettingsModalState {
  visible: boolean;
  /** True only for local LAN host running on the computer; web hosts see curated `editableInInfo` fields. */
  showAllSettings: boolean;
  /** True for host/singleplayer; false for P2P/LAN guests (who may still adjust client/demo settings). */
  canEditWorld?: boolean;
  worldConfig: WorldConfig;
  clientConfig: ClientConfig;
}

const CATEGORY_ORDER: { id: ConfigCategory; labelKey: keyof TranslationUi }[] = [
  { id: 'dayNight', labelKey: 'settingsCatDayNight' },
  { id: 'spiders', labelKey: 'settingsCatSpiders' },
  { id: 'clouds', labelKey: 'settingsCatClouds' },
  { id: 'physics', labelKey: 'settingsCatPhysics' },
  { id: 'camera', labelKey: 'settingsCatCamera' },
  { id: 'audio', labelKey: 'settingsCatAudio' },
  { id: 'demo', labelKey: 'settingsCatDemo' },
];

function formatValue(spec: ConfigFieldSpec, val: number): string {
  if (spec.unit === 'ms') {
    const sec = val / 1000;
    return sec >= 60 ? `${(sec / 60).toFixed(1)} min` : `${sec.toFixed(sec % 1 === 0 ? 0 : 1)} s`;
  }
  const numStr = spec.step < 1 ? val.toFixed(spec.step < 0.1 ? 2 : 1) : `${Math.round(val)}`;
  return spec.unit ? `${numStr} ${spec.unit}` : numStr;
}

/**
 * Host-only advanced Settings modal reachable from the ⓘ-Modal.
 * - Curated subset (`editableInInfo: true`) for web-hosted sessions (local/P2P-host).
 * - Full parameter set for the local LAN host (`mode === 'lan' && isHostAdmin`).
 */
export class SettingsModalController {
  readonly element: HTMLDivElement;
  private cb: SettingsModalCallbacks;
  private tabsEl: HTMLDivElement;
  private bodyEl: HTMLDivElement;
  private activeCategory: ConfigCategory = 'dayNight';
  private lastSignature = '';
  private lastState: SettingsModalState | null = null;
  private lastEditedAt = new Map<string, number>();

  constructor(root: HTMLElement, h: HudDomHelpers, cb: SettingsModalCallbacks) {
    this.cb = cb;

    this.element = document.createElement('div');
    this.element.className = 'modal-backdrop hidden';
    this.element.addEventListener('click', () => this.close());

    const card = document.createElement('div');
    card.className = 'modal-card settings-card';
    card.addEventListener('click', (e) => e.stopPropagation());

    const header = document.createElement('div');
    header.className = 'settings-header';
    const title = document.createElement('strong');
    h.bindText(title, () => t('settingsTitle'));
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'world-size-btn settings-reset-btn';
    h.bindText(resetBtn, () => t('settingsResetAll'));
    resetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const now = Date.now();
      const allowWorld = this.lastState?.canEditWorld !== false;
      if (allowWorld) {
        for (const s of WORLD_CONFIG_SPECS) this.lastEditedAt.set(s.key, now);
        this.cb.onUpdateWorldConfig({ ...DEFAULT_WORLD_CONFIG });
      }
      for (const s of CLIENT_CONFIG_SPECS) this.lastEditedAt.set(s.key, now);
      this.cb.onResetAllClientConfig();
    });
    const closeBtn = h.makeBtn(ICONS.close, () => this.close(), '');
    h.bindTooltip(closeBtn, () => t('close'));
    header.append(title, resetBtn, closeBtn);

    this.tabsEl = document.createElement('div');
    this.tabsEl.className = 'settings-tabs';

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'settings-body';

    card.append(header, this.tabsEl, this.bodyEl);
    this.element.appendChild(card);
    root.appendChild(this.element);
  }

  open(initialCategory?: ConfigCategory): void {
    if (initialCategory) {
      this.activeCategory = initialCategory;
    }
    this.element.classList.remove('hidden');
    if (this.lastState) this.render(this.lastState, true);
  }

  close(): void {
    this.element.classList.add('hidden');
  }

  isOpen(): boolean {
    return !this.element.classList.contains('hidden');
  }

  update(state: SettingsModalState): void {
    this.lastState = state;
    if (!state.visible) {
      this.close();
      return;
    }
    if (this.isOpen()) {
      this.render(state, false);
    }
  }

  private getSpecsFor(showAll: boolean, canEditWorld: boolean): ConfigFieldSpec[] {
    const all: ConfigFieldSpec[] = canEditWorld
      ? [...WORLD_CONFIG_SPECS, ...CLIENT_CONFIG_SPECS]
      : [...CLIENT_CONFIG_SPECS];
    return showAll ? all : all.filter((s) => s.editableInInfo);
  }

  private render(state: SettingsModalState, force: boolean): void {
    const lang = getLocale() === 'de' ? 'de' : 'en';
    const canEditWorld = state.canEditWorld !== false;
    const specs = this.getSpecsFor(state.showAllSettings, canEditWorld);
    const availableCats = CATEGORY_ORDER.filter((c) => specs.some((s) => s.category === c.id));
    if (!availableCats.some((c) => c.id === this.activeCategory) && availableCats.length > 0) {
      this.activeCategory = availableCats[0].id;
    }

    const sig = `${lang}|${state.showAllSettings}|${canEditWorld}|${this.activeCategory}|${specs.length}`;
    if (force || sig !== this.lastSignature) {
      this.lastSignature = sig;
      this.tabsEl.innerHTML = '';
      for (const cat of availableCats) {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = `settings-tab${cat.id === this.activeCategory ? ' active' : ''}`;
        tab.textContent = t(cat.labelKey);
        tab.addEventListener('click', (e) => {
          e.stopPropagation();
          this.activeCategory = cat.id;
          this.render(state, true);
        });
        this.tabsEl.appendChild(tab);
      }

      this.bodyEl.innerHTML = '';
      const catSpecs = specs.filter((s) => s.category === this.activeCategory);
      for (const spec of catSpecs) {
        const currentVal =
          spec.scope === 'world'
            ? state.worldConfig[spec.key as keyof WorldConfig]
            : state.clientConfig[spec.key as keyof ClientConfig];

        const row = document.createElement('div');
        row.className = 'settings-row';

        const top = document.createElement('div');
        top.className = 'settings-row-top';
        const label = document.createElement('span');
        label.className = 'settings-label';
        label.textContent = spec.label[lang];
        const valueEl = document.createElement('span');
        valueEl.className = 'settings-val';
        valueEl.textContent = formatValue(spec, currentVal);

        const itemReset = document.createElement('button');
        itemReset.type = 'button';
        itemReset.className = 'settings-item-reset';
        itemReset.textContent = '↺';
        itemReset.title = `${formatValue(spec, spec.defaultValue)}`;
        itemReset.addEventListener('click', (e) => {
          e.stopPropagation();
          this.lastEditedAt.set(spec.key, Date.now());
          slider.value = `${spec.defaultValue}`;
          valueEl.textContent = formatValue(spec, spec.defaultValue);
          if (spec.scope === 'world') {
            this.cb.onUpdateWorldConfig({ [spec.key]: spec.defaultValue } as Partial<WorldConfig>);
          } else {
            this.cb.onUpdateClientConfig({ [spec.key]: spec.defaultValue } as Partial<ClientConfig>);
          }
        });

        top.append(label, valueEl, itemReset);

        const isToggle = spec.min === 0 && spec.max === 1 && spec.step === 1;
        const slider = document.createElement('input');
        slider.type = isToggle ? 'checkbox' : 'range';
        slider.className = isToggle ? 'settings-toggle' : 'volume-slider settings-slider';
        if (isToggle) {
          slider.checked = currentVal >= 0.5;
          valueEl.textContent = currentVal >= 0.5 ? 'ON' : 'OFF';
        } else {
          slider.min = `${spec.min}`;
          slider.max = `${spec.max}`;
          slider.step = `${spec.step}`;
          slider.value = `${currentVal}`;
        }
        slider.dataset.cfgKey = spec.key;
        slider.addEventListener('pointerdown', (e) => e.stopPropagation());
        slider.addEventListener('keydown', (e) => e.stopPropagation());
        slider.addEventListener(isToggle ? 'change' : 'input', (e) => {
          e.stopPropagation();
          this.lastEditedAt.set(spec.key, Date.now());
          const v = isToggle ? (slider.checked ? 1 : 0) : Number(slider.value);
          valueEl.textContent = isToggle ? (v >= 0.5 ? 'ON' : 'OFF') : formatValue(spec, v);
          if (spec.scope === 'world') {
            this.cb.onUpdateWorldConfig({ [spec.key]: v } as Partial<WorldConfig>);
          } else {
            this.cb.onUpdateClientConfig({ [spec.key]: v } as Partial<ClientConfig>);
          }
        });

        row.append(top, slider);
        this.bodyEl.appendChild(row);
      }
      return;
    }

    // Keep live slider values synchronized when values change externally without snapping back active edits
    const now = Date.now();
    const inputs = this.bodyEl.querySelectorAll<HTMLInputElement>('input[data-cfg-key]');
    for (const input of inputs) {
      if (document.activeElement === input) continue;
      const key = input.dataset.cfgKey;
      if (!key) continue;
      const editedAt = this.lastEditedAt.get(key) ?? 0;
      if (now - editedAt < 700) continue;
      const spec = specs.find((s) => s.key === key);
      if (!spec) continue;
      const nextVal =
        spec.scope === 'world'
          ? state.worldConfig[spec.key as keyof WorldConfig]
          : state.clientConfig[spec.key as keyof ClientConfig];
      const isToggle = input.type === 'checkbox';
      if (isToggle) {
        const want = nextVal >= 0.5;
        if (input.checked !== want) {
          input.checked = want;
          const valEl = input.parentElement?.querySelector('.settings-val');
          if (valEl) valEl.textContent = want ? 'ON' : 'OFF';
        }
      } else if (Number(input.value) !== nextVal) {
        input.value = `${nextVal}`;
        const valEl = input.parentElement?.querySelector('.settings-val');
        if (valEl) valEl.textContent = formatValue(spec, nextVal);
      }
    }
  }
}

export { DEFAULT_CLIENT_CONFIG };
