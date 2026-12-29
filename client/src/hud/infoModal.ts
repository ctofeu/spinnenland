import { ALLOWED_WORLD_SIZES, randomWorldSeed } from '@shared/constants';
import type { AudioChannel, VolumeSettings } from '../audio';
import { ICONS, itemSvg } from '../hudIcons';
import {
  LOCALE_LIST,
  getLocale,
  setLocale,
  t,
  type LocaleCode,
  type TranslationUi,
} from '../i18n';
import type { HudDomHelpers } from './qrModal';

export interface InfoModalCallbacks {
  onNewWorld(opts: {
    seed: number;
    sizeChunks: number;
    walkableClouds: boolean;
    nightMode?: boolean;
  }): void;
  onSetBedtimeMode(dusks: 0 | 1 | 2): void;
  onExportSave(): void;
  onImportSaveClick(): void;
  getVolumes(): VolumeSettings;
  onSetVolume(channel: AudioChannel, value: number): void;
  onOpenSettings?(): void;
  onPlaySolo?(): void;
}

export interface InfoModalState {
  canGenerateWorld: boolean;
  canOpenSettings?: boolean;
  canLeaveP2p?: boolean;
  worldSeed: number;
  worldSizeChunks: number;
  walkableClouds: boolean;
  nightMode: boolean;
  bedtime: { dusksRemaining: number; triggered: boolean } | null;
}

/** Self-contained ⓘ-Modal (credits, MIT/legal links, 36-language picker, world generator, bedtime mode & goodnight overlay). */
export class InfoModalController {
  readonly element: HTMLDivElement;
  readonly langSelect: HTMLSelectElement;
  readonly goodnightOverlay: HTMLDivElement;

  private worldMetaEl: HTMLDivElement;
  private leaveP2pBtn: HTMLButtonElement;
  private settingsBtn: HTMLButtonElement;
  private worldGenSection: HTMLDivElement;
  private bedtimeSection: HTMLDivElement;
  private bedtimeBtns = new Map<0 | 1 | 2, HTMLButtonElement>();
  private seedInput: HTMLInputElement;
  private sizeBtns = new Map<number, HTMLButtonElement>();
  private cloudsCheckbox: HTMLInputElement;
  private nightCheckbox: HTMLInputElement;
  private draftSizeChunks = 7;
  private lastSyncedWorldSeed: number | null = null;

  constructor(root: HTMLElement, h: HudDomHelpers, cb: InfoModalCallbacks) {
    this.element = document.createElement('div');
    this.element.className = 'modal-backdrop hidden';
    this.element.addEventListener('click', () => this.close());

    const infoCard = document.createElement('div');
    infoCard.className = 'modal-card info-card';
    infoCard.addEventListener('click', (e) => e.stopPropagation());

    const infoTitleRow = document.createElement('div');
    infoTitleRow.className = 'info-title-row';
    const infoHeading = document.createElement('strong');
    infoHeading.textContent = 'Spinnenland';
    const licensePill = document.createElement('span');
    licensePill.className = 'license-pill';
    h.bindText(licensePill, () => t('licensePill'));
    infoTitleRow.append(infoHeading, licensePill);

    const infoCredit = document.createElement('div');
    infoCredit.className = 'info-credit';
    const devSpan = document.createElement('span');
    h.bindText(devSpan, () => t('developedBy'));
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
    h.bindTooltip(globeIcon, () => t('languageLabel'));
    this.langSelect = document.createElement('select');
    this.langSelect.className = 'lang-select';
    for (const meta of LOCALE_LIST) {
      const opt = document.createElement('option');
      opt.value = meta.code;
      opt.textContent = meta.nativeName;
      this.langSelect.appendChild(opt);
    }
    this.langSelect.value = getLocale();
    h.bindTooltip(this.langSelect, () => t('languageLabel'));
    this.langSelect.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.langSelect.addEventListener('keydown', (e) => e.stopPropagation());
    this.langSelect.addEventListener('change', () => {
      void setLocale(this.langSelect.value as LocaleCode);
    });
    langRow.append(globeIcon, this.langSelect);

    // World generator / parameters
    this.worldMetaEl = document.createElement('div');
    this.worldMetaEl.className = 'world-meta-pill';

    this.leaveP2pBtn = document.createElement('button');
    this.leaveP2pBtn.type = 'button';
    this.leaveP2pBtn.className = 'world-create-btn p2p-solo-btn hidden';
    const leaveP2pIcon = document.createElement('span');
    leaveP2pIcon.className = 'world-inline-icon';
    leaveP2pIcon.innerHTML = `<svg viewBox="0 0 24 24"><path d="M9 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4M16 17l5-5-5-5M21 12H9" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    const leaveP2pLabel = document.createElement('span');
    h.bindText(leaveP2pLabel, () => t('p2pPlaySoloBtn'));
    this.leaveP2pBtn.append(leaveP2pIcon, leaveP2pLabel);
    h.bindTooltip(this.leaveP2pBtn, () => t('p2pPlaySoloBtn'));
    this.leaveP2pBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
      cb.onPlaySolo?.();
    });

    this.settingsBtn = document.createElement('button');
    this.settingsBtn.type = 'button';
    this.settingsBtn.className = 'info-action-btn settings-open-btn hidden';
    const settingsIcon = document.createElement('span');
    settingsIcon.className = 'world-inline-icon';
    settingsIcon.innerHTML = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    const settingsLabel = document.createElement('span');
    h.bindText(settingsLabel, () => t('settingsBtn'));
    this.settingsBtn.append(settingsIcon, settingsLabel);
    h.bindTooltip(this.settingsBtn, () => t('settingsBtn'));
    this.settingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
      cb.onOpenSettings?.();
    });

    this.worldGenSection = document.createElement('div');
    this.worldGenSection.className = 'world-gen-section';

    const seedRow = document.createElement('div');
    seedRow.className = 'world-gen-row';
    const seedLabel = document.createElement('span');
    seedLabel.className = 'world-gen-label';
    h.bindText(seedLabel, () => t('seedLabel'));
    this.seedInput = document.createElement('input');
    this.seedInput.type = 'number';
    this.seedInput.className = 'world-seed-input';
    this.seedInput.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.seedInput.addEventListener('keydown', (e) => e.stopPropagation());
    const diceBtn = h.makeBtn(
      `<svg viewBox="0 0 32 32"><rect x="5" y="5" width="22" height="22" rx="5" fill="#fff" stroke="currentColor" stroke-width="2.4"/><circle cx="11" cy="11" r="2" fill="currentColor"/><circle cx="21" cy="11" r="2" fill="currentColor"/><circle cx="16" cy="16" r="2" fill="currentColor"/><circle cx="11" cy="21" r="2" fill="currentColor"/><circle cx="21" cy="21" r="2" fill="currentColor"/></svg>`,
      () => {
        this.seedInput.value = `${randomWorldSeed()}`;
      },
      'world-dice-btn'
    );
    h.bindTooltip(diceBtn, () => t('rollSeedTooltip'));
    seedRow.append(seedLabel, this.seedInput, diceBtn);

    const sizeRow = document.createElement('div');
    sizeRow.className = 'world-gen-row';
    for (const sz of ALLOWED_WORLD_SIZES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'world-size-btn';
      b.textContent = `${sz}×${sz}`;
      h.bindTooltip(b, () => t('worldSizeTooltip', { size: sz * 16 }));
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
    h.bindText(cloudsTxt, () => t('walkableClouds'));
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
    h.bindText(nightTxt, () => t('nightModeLabel'));
    nightRow.append(this.nightCheckbox, nightIcon, nightTxt);

    const newWorldBtn = document.createElement('button');
    newWorldBtn.type = 'button';
    newWorldBtn.className = 'world-create-btn';
    const newWorldIcon = document.createElement('span');
    newWorldIcon.className = 'world-inline-icon';
    newWorldIcon.innerHTML = ICONS.camReset;
    const newWorldLabel = document.createElement('span');
    h.bindText(newWorldLabel, () => t('newWorldBtn'));
    newWorldBtn.append(newWorldIcon, newWorldLabel);
    newWorldBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const parsed = Number.parseInt(this.seedInput.value, 10);
      const nextSeed = Number.isFinite(parsed) ? parsed : randomWorldSeed();
      cb.onNewWorld({
        seed: nextSeed,
        sizeChunks: this.draftSizeChunks,
        walkableClouds: this.cloudsCheckbox.checked,
        nightMode: this.nightCheckbox.checked,
      });
      this.close();
    });

    this.worldGenSection.append(seedRow, sizeRow, cloudsRow, nightRow, newWorldBtn);

    // Host-only Bedtime Mode (Safe-Exit) selector
    this.bedtimeSection = document.createElement('div');
    this.bedtimeSection.className = 'world-gen-section bedtime-section';
    const bedtimeLabelRow = document.createElement('div');
    bedtimeLabelRow.className = 'world-gen-row';
    const bedtimeIcon = document.createElement('span');
    bedtimeIcon.className = 'world-inline-icon';
    bedtimeIcon.innerHTML = `<svg viewBox="0 0 32 32"><path d="M21 6a10 10 0 1 0 5 18 8 8 0 1 1-5-18z" fill="#5c6bc0" stroke="#3949ab" stroke-width="1.5" stroke-linejoin="round"/><circle cx="23" cy="11" r="1.5" fill="#fff59d"/></svg>`;
    const bedtimeLabel = document.createElement('span');
    bedtimeLabel.className = 'world-gen-label';
    h.bindText(bedtimeLabel, () => t('bedtimeLabel'));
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
      h.bindText(b, () => t(choice.labelKey));
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        cb.onSetBedtimeMode(choice.value);
      });
      bedtimeBtnRow.appendChild(b);
      this.bedtimeBtns.set(choice.value, b);
    }
    this.bedtimeSection.append(bedtimeLabelRow, bedtimeBtnRow);

    // Save / Load row moved cleanly out of top-right HUD into ⓘ-Modal
    const saveRow = document.createElement('div');
    saveRow.className = 'info-save-row';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'info-action-btn';
    const saveIcon = document.createElement('span');
    saveIcon.className = 'world-inline-icon';
    saveIcon.innerHTML = ICONS.save;
    const saveLabel = document.createElement('span');
    h.bindText(saveLabel, () => t('saveWorld'));
    saveBtn.append(saveIcon, saveLabel);
    h.bindTooltip(saveBtn, () => t('saveWorld'));
    saveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      cb.onExportSave();
    });

    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.className = 'info-action-btn';
    const loadIcon = document.createElement('span');
    loadIcon.className = 'world-inline-icon';
    loadIcon.innerHTML = ICONS.load;
    const loadLabel = document.createElement('span');
    h.bindText(loadLabel, () => t('loadWorld'));
    loadBtn.append(loadIcon, loadLabel);
    h.bindTooltip(loadBtn, () => t('loadWorld'));
    loadBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      cb.onImportSaveClick();
    });
    saveRow.append(saveBtn, loadBtn);

    // 3-Channel Volume Mixer (Action SFX, Spider Music, Water/Ambience)
    const mixerSection = document.createElement('div');
    mixerSection.className = 'volume-mixer-section';
    const initialVols = cb.getVolumes();
    const channelSpecs: {
      channel: AudioChannel;
      iconSvg: string;
      labelKey: keyof TranslationUi;
    }[] = [
      {
        channel: 'sfx',
        labelKey: 'volumeSfx',
        iconSvg: `<svg viewBox="0 0 24 24"><path d="M5 19L15 9" stroke="#8d6e63" stroke-width="2.8" stroke-linecap="round"/><path d="M11 5l8 8-3 3-3-3-2-2-3-3z" fill="#607d8b" stroke="#37474f" stroke-width="1.3" stroke-linejoin="round"/></svg>`,
      },
      {
        channel: 'music',
        labelKey: 'volumeMusic',
        iconSvg: `<svg viewBox="0 0 24 24"><path d="M9 17V6l10-2v11" fill="none" stroke="#7e57c2" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="7" cy="17.5" r="2.6" fill="#7e57c2"/><circle cx="17" cy="15.5" r="2.6" fill="#7e57c2"/></svg>`,
      },
      {
        channel: 'ambience',
        labelKey: 'volumeAmbience',
        iconSvg: `<svg viewBox="0 0 24 24"><path d="M12 3.5C12 3.5 6.5 10 6.5 14a5.5 5.5 0 0 0 11 0C17.5 10 12 3.5 12 3.5z" fill="#4fc3f7" stroke="#0288d1" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.6 14.5a2.6 2.6 0 0 0 2.4 2.4" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/></svg>`,
      },
    ];
    for (const spec of channelSpecs) {
      const row = document.createElement('label');
      row.className = 'volume-row';
      const icon = document.createElement('span');
      icon.className = 'world-inline-icon';
      icon.innerHTML = spec.iconSvg;
      h.bindTooltip(icon, () => t(spec.labelKey));
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = '0';
      slider.max = '100';
      slider.value = `${Math.round(initialVols[spec.channel] * 100)}`;
      slider.className = 'volume-slider';
      h.bindTooltip(slider, () => t(spec.labelKey));
      slider.addEventListener('pointerdown', (e) => e.stopPropagation());
      slider.addEventListener('keydown', (e) => e.stopPropagation());
      slider.addEventListener('input', (e) => {
        e.stopPropagation();
        const val = Number(slider.value) / 100;
        cb.onSetVolume(spec.channel, val);
      });
      row.append(icon, slider);
      mixerSection.appendChild(row);
    }

    const infoLinks = document.createElement('div');
    infoLinks.className = 'info-links';
    const makeInfoLink = (getLabel: () => string, href: string, rel: string): HTMLAnchorElement => {
      const a = document.createElement('a');
      h.bindText(a, getLabel);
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

    const infoCloseBtn = h.makeBtn(ICONS.close, () => this.close(), '');
    h.bindTooltip(infoCloseBtn, () => t('close'));
    infoCard.append(
      infoTitleRow,
      infoCredit,
      langRow,
      saveRow,
      mixerSection,
      this.settingsBtn,
      this.worldMetaEl,
      this.leaveP2pBtn,
      this.worldGenSection,
      this.bedtimeSection,
      infoLinks,
      infoCloseBtn
    );
    this.element.appendChild(infoCard);
    root.appendChild(this.element);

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
    h.bindText(gnTitle, () => t('goodnightTitle'));
    const gnSubtitle = document.createElement('p');
    gnSubtitle.className = 'goodnight-subtitle';
    h.bindText(gnSubtitle, () => t('goodnightSubtitle'));
    const gnSaveBtn = document.createElement('button');
    gnSaveBtn.type = 'button';
    gnSaveBtn.className = 'goodnight-save-btn';
    h.bindText(gnSaveBtn, () => t('goodnightSaveBtn'));
    gnSaveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      cb.onExportSave();
    });
    gnCard.append(gnArt, gnTitle, gnSubtitle, gnSaveBtn);
    this.goodnightOverlay.appendChild(gnCard);
    root.appendChild(this.goodnightOverlay);
  }

  open(): void {
    this.element.classList.remove('hidden');
  }

  toggle(): void {
    this.element.classList.toggle('hidden');
  }

  close(): void {
    this.element.classList.add('hidden');
  }

  update(state: InfoModalState): void {
    this.leaveP2pBtn.classList.toggle('hidden', !state.canLeaveP2p);
    this.settingsBtn.classList.toggle('hidden', !state.canOpenSettings);
    this.worldGenSection.classList.toggle('hidden', !state.canGenerateWorld);
    this.bedtimeSection.classList.toggle('hidden', !state.canGenerateWorld);

    const activeBedtime = state.bedtime && !state.bedtime.triggered ? state.bedtime.dusksRemaining : 0;
    for (const [val, btn] of this.bedtimeBtns.entries()) {
      btn.classList.toggle('active', val === activeBedtime);
    }
    this.goodnightOverlay.classList.toggle('hidden', !state.bedtime?.triggered);
    this.worldMetaEl.textContent = t('worldMeta', {
      chunks: state.worldSizeChunks,
      blocks: state.worldSizeChunks * 16,
      seed: state.worldSeed || '—',
      clouds: state.walkableClouds ? t('cloudsOn') : t('cloudsOff'),
    });
    if (state.canGenerateWorld && state.worldSeed && this.lastSyncedWorldSeed !== state.worldSeed) {
      this.lastSyncedWorldSeed = state.worldSeed;
      this.seedInput.value = `${state.worldSeed}`;
      this.draftSizeChunks = state.worldSizeChunks;
      this.cloudsCheckbox.checked = state.walkableClouds;
      this.nightCheckbox.checked = state.nightMode;
      for (const [k, btn] of this.sizeBtns.entries()) {
        btn.classList.toggle('active', k === state.worldSizeChunks);
      }
    }
  }
}
