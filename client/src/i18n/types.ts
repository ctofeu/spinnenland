import type { FaceStyle, HatStyle, ItemType, SpiderRole } from '@shared/types';

export type LocaleCode =
  // 24 official EU languages
  | 'bg'
  | 'cs'
  | 'da'
  | 'de'
  | 'el'
  | 'en'
  | 'es'
  | 'et'
  | 'fi'
  | 'fr'
  | 'ga'
  | 'hr'
  | 'hu'
  | 'it'
  | 'lt'
  | 'lv'
  | 'mt'
  | 'nl'
  | 'pl'
  | 'pt'
  | 'ro'
  | 'sk'
  | 'sl'
  | 'sv'
  // 12 additional major global & European languages
  | 'ar'
  | 'hi'
  | 'id'
  | 'ja'
  | 'ko'
  | 'nb'
  | 'ru'
  | 'tr'
  | 'uk'
  | 'vi'
  | 'zh-CN'
  | 'zh-TW';

export type InventoryCategoryId = 'blocks' | 'woodwork' | 'toys' | 'nature';

export interface LocaleMeta {
  code: LocaleCode;
  nativeName: string;
  rtl?: boolean;
  eu?: boolean;
}

export const LOCALE_LIST: readonly LocaleMeta[] = [
  { code: 'id', nativeName: 'Bahasa Indonesia' },
  { code: 'bg', nativeName: 'Български', eu: true },
  { code: 'cs', nativeName: 'Čeština', eu: true },
  { code: 'da', nativeName: 'Dansk', eu: true },
  { code: 'de', nativeName: 'Deutsch', eu: true },
  { code: 'et', nativeName: 'Eesti', eu: true },
  { code: 'el', nativeName: 'Ελληνικά', eu: true },
  { code: 'en', nativeName: 'English', eu: true },
  { code: 'es', nativeName: 'Español', eu: true },
  { code: 'fr', nativeName: 'Français', eu: true },
  { code: 'ga', nativeName: 'Gaeilge', eu: true },
  { code: 'hr', nativeName: 'Hrvatski', eu: true },
  { code: 'it', nativeName: 'Italiano', eu: true },
  { code: 'lv', nativeName: 'Latviešu', eu: true },
  { code: 'lt', nativeName: 'Lietuvių', eu: true },
  { code: 'hu', nativeName: 'Magyar', eu: true },
  { code: 'mt', nativeName: 'Malti', eu: true },
  { code: 'nl', nativeName: 'Nederlands', eu: true },
  { code: 'nb', nativeName: 'Norsk bokmål' },
  { code: 'pl', nativeName: 'Polski', eu: true },
  { code: 'pt', nativeName: 'Português', eu: true },
  { code: 'ro', nativeName: 'Română', eu: true },
  { code: 'ru', nativeName: 'Русский' },
  { code: 'sk', nativeName: 'Slovenčina', eu: true },
  { code: 'sl', nativeName: 'Slovenščina', eu: true },
  { code: 'fi', nativeName: 'Suomi', eu: true },
  { code: 'sv', nativeName: 'Svenska', eu: true },
  { code: 'vi', nativeName: 'Tiếng Việt' },
  { code: 'tr', nativeName: 'Türkçe' },
  { code: 'uk', nativeName: 'Українська' },
  { code: 'ar', nativeName: 'العربية', rtl: true },
  { code: 'hi', nativeName: 'हिन्दी' },
  { code: 'ja', nativeName: '日本語' },
  { code: 'ko', nativeName: '한국어' },
  { code: 'zh-CN', nativeName: '简体中文' },
  { code: 'zh-TW', nativeName: '繁體中文' },
];

export interface TranslationUi {
  recipeReady: string;
  recipeNeeds: string;
  mouseLookStartTooltip: string;
  mouseLookActiveTooltip: string;
  camResetTooltip: string;
  customizeTooltip: string;
  callSpiderNone: string;
  callSpiderHave: string;
  muteOff: string;
  muteOn: string;
  saveWorld: string;
  loadWorld: string;
  inviteLocal: string;
  inviteLan: string;
  inviteP2pHost: string;
  inviteP2pClientConnected: string;
  inviteP2pClientConnecting: string;
  cleanupFrozen: string;
  infoTooltip: string;
  dismountBalloon: string;
  flyForward: string;
  flyBack: string;
  flyLeft: string;
  flyRight: string;
  flyUp: string;
  flyDown: string;
  flyNeedsFan: string;
  buildDownOn: string;
  buildDownOff: string;
  pointerTooltip: string;
  invOpenTooltip: string;
  invTitleTooltip: string;
  invCloseTooltip: string;
  craftOpenReadyOne: string;
  craftOpenReadyMany: string;
  craftSectionTooltip: string;
  privacyP2pLink: string;
  close: string;
  licensePill: string;
  developedBy: string;
  seedLabel: string;
  rollSeedTooltip: string;
  worldSizeTooltip: string;
  walkableClouds: string;
  newWorldBtn: string;
  worldMeta: string;
  cloudsOn: string;
  cloudsOff: string;
  languageLabel: string;
  imprintLink: string;
  privacyLink: string;
  shirtColor: string;
  accentColor: string;
  skinColor: string;
  petSpider: string;
  spiderFollow: string;
  spiderStay: string;
  releaseSpider: string;
  spiderTalent: string;
  spiderBriefing: string;
  spiderGoingToWork: string;
  spiderWorking: string;
  spiderDelivering: string;
  spiderWorkOrder: string;
  trickFrontflip: string;
  trickSpin: string;
  trickStar: string;
  trampolineExit: string;
  nightModeLabel: string;
  bedtimeLabel: string;
  bedtimeOff: string;
  bedtimeNextDusk: string;
  bedtimeSecondDusk: string;
  bedtimeArmedTooltip: string;
  goodnightTitle: string;
  goodnightSubtitle: string;
  goodnightSaveBtn: string;
  fullscreenEnter: string;
  fullscreenExit: string;
  paintModeExit: string;
  dayNightDialTooltip: string;
  volumeSfx: string;
  volumeMusic: string;
  volumeAmbience: string;
  demoModeStart: string;
  demoModeExit: string;
  p2pConnectHint: string;
  p2pRetryBtn: string;
  p2pPlaySoloBtn: string;
  p2pHostReady: string;
  settingsBtn: string;
  settingsTitle: string;
  settingsResetAll: string;
  settingsCatDayNight: string;
  settingsCatSpiders: string;
  settingsCatClouds: string;
  settingsCatPhysics: string;
  settingsCatCamera: string;
  settingsCatAudio: string;
  lureSpiderBtn: string;
  collectedRowTooltip: string;
  settingsCatDemo: string;
  diveBtnTooltip: string;
  diveUpTooltip: string;
  diveDownTooltip: string;
  spiderTaskRandomPaint: string;
  spiderOrderLoopHint: string;
  spiderLoopActiveTooltip: string;
}

export interface TranslationDict {
  items: Record<ItemType, string>;
  hats: Record<HatStyle, string>;
  faces: Record<FaceStyle, string>;
  spiderRoles: Record<SpiderRole, string>;
  categories: Record<InventoryCategoryId, string>;
  ui: TranslationUi;
}
