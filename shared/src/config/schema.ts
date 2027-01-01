export type ConfigCategory =
  | 'dayNight'
  | 'spiders'
  | 'clouds'
  | 'physics'
  | 'camera'
  | 'audio'
  | 'demo';

export type ConfigScope = 'world' | 'client';

export interface ConfigFieldSpec<K extends string = string> {
  readonly key: K;
  readonly category: ConfigCategory;
  readonly scope: ConfigScope;
  readonly defaultValue: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit?: string;
  /** When false, hidden in curated web-host settings modal; local LAN host exposes all fields. */
  readonly editableInInfo: boolean;
  readonly label: {
    readonly de: string;
    readonly en: string;
  };
}

export function clampConfigValue(spec: ConfigFieldSpec, raw: unknown): number {
  const num = typeof raw === 'number' && Number.isFinite(raw) ? raw : spec.defaultValue;
  const clamped = Math.max(spec.min, Math.min(spec.max, num));
  if (spec.step > 0) {
    const snapped = Math.round((clamped - spec.min) / spec.step) * spec.step + spec.min;
    const rounded = Number(snapped.toFixed(6));
    return Math.max(spec.min, Math.min(spec.max, rounded));
  }
  return clamped;
}

export function buildDefaultsFromSpecs<K extends string>(
  specs: readonly ConfigFieldSpec<K>[]
): Record<K, number> {
  const out = {} as Record<K, number>;
  for (const s of specs) {
    out[s.key] = s.defaultValue;
  }
  return out;
}

export function sanitizePatchFromSpecs<K extends string>(
  specs: readonly ConfigFieldSpec<K>[],
  patch: unknown
): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  if (!patch || typeof patch !== 'object') return out;
  const raw = patch as Record<string, unknown>;
  for (const s of specs) {
    if (Object.prototype.hasOwnProperty.call(raw, s.key) && typeof raw[s.key] === 'number' && Number.isFinite(raw[s.key])) {
      out[s.key] = clampConfigValue(s, raw[s.key]);
    }
  }
  return out;
}
