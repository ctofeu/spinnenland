import {
  buildDefaultsFromSpecs,
  sanitizePatchFromSpecs,
  type ConfigFieldSpec,
} from './schema';

export interface WorldConfig {
  // Day / Night
  dayNightCycleMs: number;
  duskStart: number;
  nightStart: number;
  dawnStart: number;
  sleepSpeedMultiplier: number;
  glowMushroomDurationMs: number;
  glowMushroomSpawnIntervalMs: number;
  fireflyCount: number;
  nightBalloonKnittingMs: number;
  nightBalloonSerenadeMs: number;
  nightBalloonFloatHeight: number;
  // Spiders
  spiderWorkDurationScale: number;
  spiderWalkSpeed: number;
  spiderClimbSpeed: number;
  spiderRappelSpeed: number;
  spiderLureDurationMs: number;
  spiderLoopCooldownMs: number;
  bouquetIdleDelayMs: number;
  // Clouds
  cloudDriftIntervalMs: number;
  cloudAnchorRadius: number;
  cloudRibbonChance: number;
  // Physics / Gameplay
  playerSpeed: number;
  jumpVelocity: number;
  gravity: number;
  placeRadius: number;
  mineRadius: number;
  grassGrowDelayMs: number;
  saplingGrowDelayMs: number;
  balloonFlightSpeed: number;
  balloonMaxHeightOffset: number;
}

export type WorldConfigKey = keyof WorldConfig;

export const WORLD_CONFIG_SPECS: readonly ConfigFieldSpec<WorldConfigKey>[] = [
  // Day / Night
  {
    key: 'dayNightCycleMs',
    category: 'dayNight',
    scope: 'world',
    defaultValue: 480000,
    min: 60000,
    max: 1800000,
    step: 30000,
    unit: 'ms',
    editableInInfo: true,
    label: { de: 'Tag/Nacht-Zyklus', en: 'Day/night cycle length' },
  },
  {
    key: 'duskStart',
    category: 'dayNight',
    scope: 'world',
    defaultValue: 0.625,
    min: 0.4,
    max: 0.8,
    step: 0.025,
    editableInInfo: false,
    label: { de: 'Abenddämmerung Start', en: 'Dusk start phase' },
  },
  {
    key: 'nightStart',
    category: 'dayNight',
    scope: 'world',
    defaultValue: 0.6875,
    min: 0.45,
    max: 0.85,
    step: 0.025,
    editableInInfo: false,
    label: { de: 'Nacht Start', en: 'Night start phase' },
  },
  {
    key: 'dawnStart',
    category: 'dayNight',
    scope: 'world',
    defaultValue: 0.9375,
    min: 0.8,
    max: 0.98,
    step: 0.01,
    editableInInfo: false,
    label: { de: 'Morgendämmerung Start', en: 'Dawn start phase' },
  },
  {
    key: 'sleepSpeedMultiplier',
    category: 'dayNight',
    scope: 'world',
    defaultValue: 18,
    min: 4,
    max: 40,
    step: 2,
    unit: 'x',
    editableInInfo: true,
    label: { de: 'Schlaf-Zeitraffer', en: 'Sleep fast-forward' },
  },
  {
    key: 'glowMushroomDurationMs',
    category: 'dayNight',
    scope: 'world',
    defaultValue: 25000,
    min: 5000,
    max: 120000,
    step: 5000,
    unit: 'ms',
    editableInInfo: false,
    label: { de: 'Leuchtpilz-Dauer', en: 'Glow mushroom duration' },
  },
  {
    key: 'glowMushroomSpawnIntervalMs',
    category: 'dayNight',
    scope: 'world',
    defaultValue: 8000,
    min: 2000,
    max: 30000,
    step: 1000,
    unit: 'ms',
    editableInInfo: false,
    label: { de: 'Leuchtpilz-Spawn-Intervall', en: 'Glow mushroom spawn interval' },
  },
  {
    key: 'fireflyCount',
    category: 'dayNight',
    scope: 'world',
    defaultValue: 24,
    min: 6,
    max: 60,
    step: 2,
    editableInInfo: false,
    label: { de: 'Glühwürmchen-Anzahl', en: 'Firefly count' },
  },
  {
    key: 'nightBalloonKnittingMs',
    category: 'dayNight',
    scope: 'world',
    defaultValue: 14000,
    min: 4000,
    max: 40000,
    step: 1000,
    unit: 'ms',
    editableInInfo: false,
    label: { de: 'Nachtballon Strickdauer', en: 'Night balloon knitting time' },
  },
  {
    key: 'nightBalloonSerenadeMs',
    category: 'dayNight',
    scope: 'world',
    defaultValue: 18000,
    min: 4000,
    max: 45000,
    step: 1000,
    unit: 'ms',
    editableInInfo: false,
    label: { de: 'Nachtballon Tanzdauer', en: 'Night balloon serenade time' },
  },
  {
    key: 'nightBalloonFloatHeight',
    category: 'dayNight',
    scope: 'world',
    defaultValue: 14.5,
    min: 6,
    max: 20,
    step: 0.5,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Nachtballon Schwebehöhe', en: 'Night balloon float height' },
  },

  // Spiders
  {
    key: 'spiderWorkDurationScale',
    category: 'spiders',
    scope: 'world',
    defaultValue: 1.0,
    min: 0.25,
    max: 3.0,
    step: 0.25,
    unit: 'x',
    editableInInfo: true,
    label: { de: 'Spinnen-Arbeitsdauer', en: 'Spider work duration scale' },
  },
  {
    key: 'spiderWalkSpeed',
    category: 'spiders',
    scope: 'world',
    defaultValue: 2.0,
    min: 0.8,
    max: 5.0,
    step: 0.2,
    editableInInfo: false,
    label: { de: 'Spinnen-Lauftempo', en: 'Spider walk speed' },
  },
  {
    key: 'spiderClimbSpeed',
    category: 'spiders',
    scope: 'world',
    defaultValue: 2.6,
    min: 1.0,
    max: 6.0,
    step: 0.2,
    editableInInfo: false,
    label: { de: 'Spinnen-Klettertempo', en: 'Spider climb speed' },
  },
  {
    key: 'spiderRappelSpeed',
    category: 'spiders',
    scope: 'world',
    defaultValue: 2.2,
    min: 1.0,
    max: 5.0,
    step: 0.2,
    editableInInfo: false,
    label: { de: 'Spinnen-Abseiltempo', en: 'Spider rappel speed' },
  },
  {
    key: 'spiderLureDurationMs',
    category: 'spiders',
    scope: 'world',
    defaultValue: 2200,
    min: 500,
    max: 6000,
    step: 100,
    unit: 'ms',
    editableInInfo: false,
    label: { de: 'Spinnen-Anlockdauer', en: 'Spider lure duration' },
  },
  {
    key: 'spiderLoopCooldownMs',
    category: 'spiders',
    scope: 'world',
    defaultValue: 1800,
    min: 300,
    max: 8000,
    step: 100,
    unit: 'ms',
    editableInInfo: false,
    label: { de: 'Schleifen-Pause', en: 'Spider loop cooldown' },
  },
  {
    key: 'bouquetIdleDelayMs',
    category: 'spiders',
    scope: 'world',
    defaultValue: 45000,
    min: 10000,
    max: 180000,
    step: 5000,
    unit: 'ms',
    editableInInfo: false,
    label: { de: 'Blumenstrauß-Wartezeit', en: 'Bouquet idle delay' },
  },

  // Clouds
  {
    key: 'cloudDriftIntervalMs',
    category: 'clouds',
    scope: 'world',
    defaultValue: 2200,
    min: 500,
    max: 10000,
    step: 100,
    unit: 'ms',
    editableInInfo: true,
    label: { de: 'Wolken-Drift-Intervall', en: 'Cloud drift interval' },
  },
  {
    key: 'cloudAnchorRadius',
    category: 'clouds',
    scope: 'world',
    defaultValue: 5,
    min: 1,
    max: 12,
    step: 1,
    unit: 'b',
    editableInInfo: true,
    label: { de: 'Wolken-Ankerradius', en: 'Cloud anchor radius' },
  },
  {
    key: 'cloudRibbonChance',
    category: 'clouds',
    scope: 'world',
    defaultValue: 0.1,
    min: 0,
    max: 0.5,
    step: 0.05,
    editableInInfo: false,
    label: { de: 'Langwolken-Chance', en: 'Long cloud ribbon chance' },
  },

  // Physics / Gameplay
  {
    key: 'playerSpeed',
    category: 'physics',
    scope: 'world',
    defaultValue: 4.2,
    min: 2.0,
    max: 8.0,
    step: 0.2,
    editableInInfo: false,
    label: { de: 'Lauftempo', en: 'Player walk speed' },
  },
  {
    key: 'jumpVelocity',
    category: 'physics',
    scope: 'world',
    defaultValue: 7.4,
    min: 4.0,
    max: 12.0,
    step: 0.2,
    editableInInfo: false,
    label: { de: 'Sprungkraft', en: 'Jump velocity' },
  },
  {
    key: 'gravity',
    category: 'physics',
    scope: 'world',
    defaultValue: 18.0,
    min: 8.0,
    max: 30.0,
    step: 0.5,
    editableInInfo: false,
    label: { de: 'Schwerkraft', en: 'Gravity' },
  },
  {
    key: 'placeRadius',
    category: 'physics',
    scope: 'world',
    defaultValue: 4.5,
    min: 2.5,
    max: 10.0,
    step: 0.5,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Bau-Reichweite', en: 'Place radius' },
  },
  {
    key: 'mineRadius',
    category: 'physics',
    scope: 'world',
    defaultValue: 4.5,
    min: 2.5,
    max: 10.0,
    step: 0.5,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Abbau-Reichweite', en: 'Mine radius' },
  },
  {
    key: 'grassGrowDelayMs',
    category: 'physics',
    scope: 'world',
    defaultValue: 8000,
    min: 2000,
    max: 60000,
    step: 1000,
    unit: 'ms',
    editableInInfo: false,
    label: { de: 'Gras-Nachwachszeit', en: 'Grass regrow delay' },
  },
  {
    key: 'saplingGrowDelayMs',
    category: 'physics',
    scope: 'world',
    defaultValue: 45000,
    min: 5000,
    max: 180000,
    step: 5000,
    unit: 'ms',
    editableInInfo: true,
    label: { de: 'Setzling-Wachstumszeit', en: 'Sapling grow delay' },
  },
  {
    key: 'balloonFlightSpeed',
    category: 'physics',
    scope: 'world',
    defaultValue: 4.6,
    min: 2.0,
    max: 10.0,
    step: 0.2,
    editableInInfo: false,
    label: { de: 'Ballon-Flugtempo', en: 'Balloon flight speed' },
  },
  {
    key: 'balloonMaxHeightOffset',
    category: 'physics',
    scope: 'world',
    defaultValue: 15,
    min: 6,
    max: 22,
    step: 1,
    unit: 'b',
    editableInInfo: false,
    label: { de: 'Ballon-Steighöhe', en: 'Balloon max height' },
  },
];

export const DEFAULT_WORLD_CONFIG: WorldConfig = buildDefaultsFromSpecs(WORLD_CONFIG_SPECS);

export function sanitizeWorldConfigPatch(patch: unknown): Partial<WorldConfig> {
  return sanitizePatchFromSpecs(WORLD_CONFIG_SPECS, patch);
}

/**
 * Merges a partial WorldConfig patch onto `base`, guaranteeing sane day/night phase ordering
 * (`duskStart < nightStart < dawnStart`).
 */
export function mergeWorldConfig(base: WorldConfig, patch: unknown): WorldConfig {
  const clean = sanitizeWorldConfigPatch(patch);
  const next: WorldConfig = { ...base, ...clean };
  if (next.nightStart <= next.duskStart + 0.01) {
    next.nightStart = Math.min(0.85, next.duskStart + 0.025);
  }
  if (next.dawnStart <= next.nightStart + 0.02) {
    next.dawnStart = Math.min(0.98, next.nightStart + 0.05);
  }
  return next;
}
