import {
  buildDefaultsFromSpecs,
  sanitizePatchFromSpecs,
  type ConfigFieldSpec,
} from '@shared/config/schema';

export interface ClientConfig {
  // Camera core
  camDefaultDist: number;
  camMinDist: number;
  camMaxDist: number;
  camFollowSmooth: number;
  camTrampolineDist: number;
  camOccludeOpacity: number;
  // Camera occlusion — 6 explicit directions
  // Front (camera -> player)
  camOccludeFrontMargin: number;
  camSpringArmMinDist: number;
  camSpringArmBackoff: number;
  // Back (behind player / rear clearance)
  camOccludeBackClearance: number;
  // Top (overhead ceiling & canopy)
  camOccludeTopMaxDy: number;
  camCaveWallThreshold: number;
  camOccludeFoliageRadius: number;
  // Left & Right (lateral corridor perpendicular to view)
  camOccludeLeftOffset: number;
  camOccludeRightOffset: number;
  // Bottom (floor protection & minimum camera height)
  camOccludeBottomMargin: number;
  camMinHeightAboveFloor: number;
  camMaxDropBelowTarget: number;
  // Controls
  keepSelectionOnAction: number;
  // Audio
  musicBpm: number;
  spiderHearingRange: number;
  fountainHearingRange: number;
  spiderSoloParticipation: number;
  spiderEnsembleParticipation: number;
  // Demo story weights (0-100%)
  demoWeightSpider: number;
  demoWeightHouse: number;
  demoWeightFountain: number;
  demoWeightTrampoline: number;
  demoWeightBalloon: number;
  demoWeightVase: number;
  demoWeightNightSleep: number;
  demoWeightNightGlow: number;
  demoWeightNightStroll: number;
  demoWeightNightTunnel: number;
}

export type ClientConfigKey = keyof ClientConfig;

export const CLIENT_CONFIG_SPECS: readonly ConfigFieldSpec<ClientConfigKey>[] = [
  // Camera core
  {
    key: 'camDefaultDist',
    category: 'camera',
    scope: 'client',
    defaultValue: 10.5,
    min: 6,
    max: 22,
    step: 0.5,
    unit: 'b',
    editableInInfo: true,
    label: { de: 'Kamera-Standardabstand', en: 'Default camera distance' },
  },
  {
    key: 'camMinDist',
    category: 'camera',
    scope: 'client',
    defaultValue: 6,
    min: 3,
    max: 10,
    step: 0.5,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Kamera-Min-Abstand', en: 'Min camera distance' },
  },
  {
    key: 'camMaxDist',
    category: 'camera',
    scope: 'client',
    defaultValue: 28,
    min: 14,
    max: 48,
    step: 1,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Kamera-Max-Abstand', en: 'Max camera distance' },
  },
  {
    key: 'camFollowSmooth',
    category: 'camera',
    scope: 'client',
    defaultValue: 6.0,
    min: 1.5,
    max: 14.0,
    step: 0.5,
    editableInInfo: false,
    label: { de: 'Kamera-Glättung', en: 'Camera follow smoothing' },
  },
  {
    key: 'camTrampolineDist',
    category: 'camera',
    scope: 'client',
    defaultValue: 15.5,
    min: 10,
    max: 26,
    step: 0.5,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Trampolin-Zoom', en: 'Trampoline camera distance' },
  },
  {
    key: 'camOccludeOpacity',
    category: 'camera',
    scope: 'client',
    defaultValue: 0.22,
    min: 0.05,
    max: 0.75,
    step: 0.05,
    editableInInfo: true,
    label: { de: 'Verdeckungs-Transparenz', en: 'Cutaway block opacity' },
  },
  // Front (Vorne)
  {
    key: 'camOccludeFrontMargin',
    category: 'camera',
    scope: 'client',
    defaultValue: 0.65,
    min: 0.1,
    max: 2.0,
    step: 0.05,
    unit: 'b',
    editableInInfo: true,
    label: { de: 'Sichtschutz Vorne', en: 'Front occlusion margin' },
  },
  {
    key: 'camSpringArmMinDist',
    category: 'camera',
    scope: 'client',
    defaultValue: 2.3,
    min: 1.0,
    max: 6.0,
    step: 0.1,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Spring-Arm Min Vorne', en: 'Spring-arm min distance' },
  },
  {
    key: 'camSpringArmBackoff',
    category: 'camera',
    scope: 'client',
    defaultValue: 0.55,
    min: 0.1,
    max: 1.5,
    step: 0.05,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Spring-Arm Rückzug Vorne', en: 'Spring-arm wall backoff' },
  },
  // Back (Hinten)
  {
    key: 'camOccludeBackClearance',
    category: 'camera',
    scope: 'client',
    defaultValue: 0.65,
    min: 0.0,
    max: 2.5,
    step: 0.05,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Sichtschutz Hinten', en: 'Back occlusion clearance' },
  },
  // Top (Oben)
  {
    key: 'camOccludeTopMaxDy',
    category: 'camera',
    scope: 'client',
    defaultValue: 3,
    min: 1,
    max: 6,
    step: 1,
    unit: 'b',
    editableInInfo: true,
    label: { de: 'Decken-Ausblendung Oben', en: 'Top ceiling cutaway height' },
  },
  {
    key: 'camCaveWallThreshold',
    category: 'camera',
    scope: 'client',
    defaultValue: 2,
    min: 1,
    max: 4,
    step: 1,
    editableInInfo: false,
    label: { de: 'Höhlen-Wände Schwelle', en: 'Cave wall count threshold' },
  },
  {
    key: 'camOccludeFoliageRadius',
    category: 'camera',
    scope: 'client',
    defaultValue: 1,
    min: 0,
    max: 2,
    step: 1,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Laub-Guckloch Radius', en: 'Foliage peephole radius' },
  },
  // Left & Right (Links & Rechts)
  {
    key: 'camOccludeLeftOffset',
    category: 'camera',
    scope: 'client',
    defaultValue: 0.2,
    min: 0.0,
    max: 1.2,
    step: 0.05,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Sichtkorridor Links', en: 'Left occlusion corridor' },
  },
  {
    key: 'camOccludeRightOffset',
    category: 'camera',
    scope: 'client',
    defaultValue: 0.2,
    min: 0.0,
    max: 1.2,
    step: 0.05,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Sichtkorridor Rechts', en: 'Right occlusion corridor' },
  },
  // Bottom (Unten)
  {
    key: 'camOccludeBottomMargin',
    category: 'camera',
    scope: 'client',
    defaultValue: 0,
    min: -1,
    max: 2,
    step: 1,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Boden-Schutz Unten', en: 'Bottom floor protection' },
  },
  {
    key: 'camMinHeightAboveFloor',
    category: 'camera',
    scope: 'client',
    defaultValue: 1.25,
    min: 0.5,
    max: 4.0,
    step: 0.25,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Kamera-Mindesthöhe Unten', en: 'Min camera height' },
  },
  {
    key: 'camMaxDropBelowTarget',
    category: 'camera',
    scope: 'client',
    defaultValue: 0.35,
    min: 0.0,
    max: 2.0,
    step: 0.05,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Kamera-Max-Absenkung', en: 'Max camera drop below target' },
  },
  {
    key: 'keepSelectionOnAction',
    category: 'camera',
    scope: 'client',
    defaultValue: 0,
    min: 0,
    max: 1,
    step: 1,
    editableInInfo: true,
    label: { de: 'Auswahl nach Abbauen/Gehen behalten', en: 'Keep selected item after mine/walk' },
  },
  // Audio
  {
    key: 'musicBpm',
    category: 'audio',
    scope: 'client',
    defaultValue: 84,
    min: 50,
    max: 130,
    step: 2,
    unit: 'bpm',
    editableInInfo: true,
    label: { de: 'Spinnen-Musik Tempo', en: 'Spider music tempo' },
  },
  {
    key: 'spiderHearingRange',
    category: 'audio',
    scope: 'client',
    defaultValue: 18,
    min: 6,
    max: 40,
    step: 2,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Hörweite Spinnen', en: 'Spider hearing range' },
  },
  {
    key: 'fountainHearingRange',
    category: 'audio',
    scope: 'client',
    defaultValue: 16,
    min: 6,
    max: 36,
    step: 2,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Hörweite Brunnen', en: 'Fountain hearing range' },
  },
  {
    key: 'spiderSoloParticipation',
    category: 'audio',
    scope: 'client',
    defaultValue: 0.48,
    min: 0.1,
    max: 1.0,
    step: 0.05,
    editableInInfo: false,
    label: { de: 'Spinnen Solo-Dichte', en: 'Spider solo density' },
  },
  {
    key: 'spiderEnsembleParticipation',
    category: 'audio',
    scope: 'client',
    defaultValue: 0.85,
    min: 0.2,
    max: 1.0,
    step: 0.05,
    editableInInfo: false,
    label: { de: 'Spinnen Chor-Dichte', en: 'Spider ensemble density' },
  },
  // Demo story probability weights (0% disables story)
  {
    key: 'demoWeightSpider',
    category: 'demo',
    scope: 'client',
    defaultValue: 30,
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    editableInInfo: true,
    label: { de: 'Tag: Spinnen-Freundschaft', en: 'Day: Spider friendship' },
  },
  {
    key: 'demoWeightHouse',
    category: 'demo',
    scope: 'client',
    defaultValue: 25,
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    editableInInfo: true,
    label: { de: 'Tag: Haus bauen', en: 'Day: Build house' },
  },
  {
    key: 'demoWeightFountain',
    category: 'demo',
    scope: 'client',
    defaultValue: 15,
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    editableInInfo: true,
    label: { de: 'Tag: Brunnen bauen', en: 'Day: Build fountain' },
  },
  {
    key: 'demoWeightTrampoline',
    category: 'demo',
    scope: 'client',
    defaultValue: 15,
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    editableInInfo: true,
    label: { de: 'Tag: Trampolin springen', en: 'Day: Trampoline bounce' },
  },
  {
    key: 'demoWeightBalloon',
    category: 'demo',
    scope: 'client',
    defaultValue: 15,
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    editableInInfo: true,
    label: { de: 'Tag: Ballon & Wolken', en: 'Day: Balloon & clouds' },
  },
  {
    key: 'demoWeightVase',
    category: 'demo',
    scope: 'client',
    defaultValue: 50,
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    editableInInfo: true,
    label: { de: 'Tag: Blumenvase aufstellen', en: 'Day: Place flower vase' },
  },
  {
    key: 'demoWeightNightSleep',
    category: 'demo',
    scope: 'client',
    defaultValue: 30,
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    editableInInfo: true,
    label: { de: 'Nacht: Schlafen', en: 'Night: Sleep' },
  },
  {
    key: 'demoWeightNightGlow',
    category: 'demo',
    scope: 'client',
    defaultValue: 30,
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    editableInInfo: true,
    label: { de: 'Nacht: Leuchtspinne', en: 'Night: Glow spider' },
  },
  {
    key: 'demoWeightNightStroll',
    category: 'demo',
    scope: 'client',
    defaultValue: 25,
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    editableInInfo: true,
    label: { de: 'Nacht: Spaziergang', en: 'Night: Stroll' },
  },
  {
    key: 'demoWeightNightTunnel',
    category: 'demo',
    scope: 'client',
    defaultValue: 15,
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    editableInInfo: true,
    label: { de: 'Nacht: Tunnel graben', en: 'Night: Dig tunnel' },
  },
];

export const DEFAULT_CLIENT_CONFIG: ClientConfig = buildDefaultsFromSpecs(CLIENT_CONFIG_SPECS);

const STORAGE_KEY = 'spinnenland_client_config';

export class ClientConfigStore {
  private value: ClientConfig;
  private listeners = new Set<(cfg: ClientConfig) => void>();

  constructor() {
    this.value = { ...DEFAULT_CLIENT_CONFIG };
    this.load();
  }

  private load(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      const clean = sanitizePatchFromSpecs(CLIENT_CONFIG_SPECS, parsed);
      this.value = { ...DEFAULT_CLIENT_CONFIG, ...clean };
    } catch {
      this.value = { ...DEFAULT_CLIENT_CONFIG };
    }
  }

  private persist(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.value));
    } catch {
      // Ignore blocked storage
    }
  }

  get(): ClientConfig {
    return this.value;
  }

  update(patch: Partial<ClientConfig>): ClientConfig {
    const clean = sanitizePatchFromSpecs(CLIENT_CONFIG_SPECS, patch);
    if (Object.keys(clean).length === 0) return this.value;
    this.value = { ...this.value, ...clean };
    this.persist();
    for (const cb of this.listeners) cb(this.value);
    return this.value;
  }

  resetAll(): ClientConfig {
    this.value = { ...DEFAULT_CLIENT_CONFIG };
    this.persist();
    for (const cb of this.listeners) cb(this.value);
    return this.value;
  }

  subscribe(cb: (cfg: ClientConfig) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}
