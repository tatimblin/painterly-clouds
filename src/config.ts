/**
 * Cloud generation config — the durable, copyable contract.
 *
 * `Config` holds the raw generation parameters the WASM core consumes. The demo
 * authoring UI does not expose these directly (that would be "raw noise math");
 * it exposes two intuitively-labeled {@link Controls} — puffiness and detail —
 * and maps them onto the raw params via {@link applyControls}. Keeping the
 * controls, their ranges, and the mapping here means the slider UI and the
 * generator read from one source of truth.
 *
 * `version` is bumped only on a breaking change to the config shape. Additive
 * fields (e.g. future multi-cloud "sky" settings) do not bump it, so today's
 * `{ config, seed }` payloads keep working as the schema grows.
 */
export interface Config {
  /** Config schema version. Bumped on breaking changes only. */
  version: number;
  /** Grid resolution the noise field is sampled at. Higher = finer silhouette. */
  resolution: number;
  /** Base noise frequency (number of billows across the field). */
  frequency: number;
  /** fBm octave count. More octaves = finer edge detail. */
  octaves: number;
  /** Per-octave frequency multiplier. */
  lacunarity: number;
  /** Per-octave amplitude falloff. */
  gain: number;
  /** Iso-threshold. Higher carves a smaller, tighter cloud. */
  threshold: number;
  /** Paint-grain amount, 0..1. 0 = clean flat tones; 1 = strong sand grain. */
  texture: number;
  /** Grain size, 0..1. Low = fine sand; high = coarse speckle (maps to the
   *  noise baseFrequency, inverted: finer grain = higher frequency). */
  grainSize: number;
  /** Grain contrast/sharpness, 0..1. Low = soft cloudy speckle; high = stark
   *  sandy grain (the css-tricks contrast-crush). */
  grainContrast: number;
  /** Grain color (`#rrggbb`). The sand tooth is painted in this color over the
   *  mid-tones. Not a numeric Control — the demo tracks it separately. */
  grainColor: string;
  /** Color variety, 0..1 → the number of tone bands the cloud is quantized into
   *  (2 = posterized/graphic, 8 = smooth gradation). Only the band COUNT changes,
   *  not the hue. */
  colorVariety: number;
  /** Base cloud hue, 0..1 → a position within the blue cloud family (cyan →
   *  indigo). The seed adds subtle per-cloud variation around it. */
  hue: number;
  /** Tone balance, 0..1. Redistributes how much AREA each tone layer occupies.
   *  0 = light/pale tones dominate, saturated tones are thin accents (the
   *  reference look); 1 = an even spread across the value range. */
  toneBalance: number;
  /** Sun direction, 0..1 → a full 360° arc (screen space, y down: 0.25 = sun
   *  straight below, lighting billow undersides). Only affects the look when
   *  lightIntensity > 0. */
  sunAngle: number;
  /** Directional light intensity, 0..1. 0 = flat/overcast (the default top-lit
   *  look); 1 = hard directional sun that shadows billow tops and highlights
   *  their sun-facing edges. */
  lightIntensity: number;
}

/** Current config schema version. */
export const CONFIG_VERSION = 1;

/** Default grain color — a soft mid-blue that tints the mid-tone tooth without
 *  fighting the cloud palette. */
export const DEFAULT_GRAIN_COLOR = "#7fa8e0";

/** A `#rrggbb` validity check for grainColor. */
function isHexColor(s: unknown): s is string {
  return typeof s === "string" && /^#[0-9a-fA-F]{6}$/.test(s);
}

/** A numeric parameter's inclusive range and default, for slider construction. */
export interface Range {
  min: number;
  max: number;
  default: number;
  /** Suggested slider step. */
  step: number;
}

/**
 * Semantic, user-facing controls. These are what the demo slider panel exposes;
 * they are mapped onto raw {@link Config} params by {@link applyControls}.
 */
export interface Controls {
  /** 0..1 — how full and billowy the cloud mass is. */
  puffiness: number;
  /** 0..1 — how much fine lobe detail the silhouette carries. */
  detail: number;
  /** 0..1 — paint-grain amount, off → strong sand grain. */
  texture: number;
  /** 0..1 — grain size, fine sand → coarse speckle. */
  grainSize: number;
  /** 0..1 — grain contrast, soft → stark sandy. */
  grainContrast: number;
  /** 0..1 — color variety = number of tone bands (2..8). */
  colorVariety: number;
  /** 0..1 — base cloud hue within the blue family (cyan → indigo). */
  hue: number;
  /** 0..1 — tone balance: light-dominant (reference) → even spread. */
  toneBalance: number;
  /** 0..1 — sun direction (full 360° arc). */
  sunAngle: number;
  /** 0..1 — directional light intensity, flat/overcast → hard sun. */
  lightIntensity: number;
}

/** Inclusive ranges for the semantic controls. The slider UI reads these. */
export const CONTROL_RANGES: Record<keyof Controls, Range> = {
  puffiness: { min: 0, max: 1, default: 0.55, step: 0.01 },
  detail: { min: 0, max: 1, default: 0.5, step: 0.01 },
  texture: { min: 0, max: 1, default: 0.5, step: 0.01 },
  grainSize: { min: 0, max: 1, default: 0.35, step: 0.01 },
  grainContrast: { min: 0, max: 1, default: 0.7, step: 0.01 },
  colorVariety: { min: 0, max: 1, default: 0.4, step: 0.01 },
  // Hue ~0.40 reproduces the reference blue (≈216°). Tone balance defaults to
  // 0.3 so the light/pale tones dominate and saturated tones stay thin accents.
  hue: { min: 0, max: 1, default: 0.4, step: 0.01 },
  toneBalance: { min: 0, max: 1, default: 0.3, step: 0.01 },
  // Sun direction defaults to ~0.28 (down and slightly to one side), matching
  // the reference's low sun. Intensity defaults to 0 so the package look is
  // unchanged unless a consumer opts in.
  sunAngle: { min: 0, max: 1, default: 0.28, step: 0.01 },
  lightIntensity: { min: 0, max: 1, default: 0, step: 0.01 },
};

/** Linear interpolation helper. */
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Clamp `n` into `[lo, hi]`. */
function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/**
 * The default config — a balanced cloud. Built by applying the default controls
 * so the demo's initial slider positions and the default cloud always agree.
 */
export function defaultConfig(): Config {
  return applyControls(baseConfig(), {
    puffiness: CONTROL_RANGES.puffiness.default,
    detail: CONTROL_RANGES.detail.default,
    texture: CONTROL_RANGES.texture.default,
    grainSize: CONTROL_RANGES.grainSize.default,
    grainContrast: CONTROL_RANGES.grainContrast.default,
    colorVariety: CONTROL_RANGES.colorVariety.default,
    hue: CONTROL_RANGES.hue.default,
    toneBalance: CONTROL_RANGES.toneBalance.default,
    sunAngle: CONTROL_RANGES.sunAngle.default,
    lightIntensity: CONTROL_RANGES.lightIntensity.default,
  });
}

/** The fixed scaffold the controls are layered onto. */
function baseConfig(): Config {
  return {
    version: CONFIG_VERSION,
    resolution: 96,
    frequency: 3,
    octaves: 4,
    lacunarity: 2,
    gain: 0.5,
    threshold: 0.1,
    texture: CONTROL_RANGES.texture.default,
    grainSize: CONTROL_RANGES.grainSize.default,
    grainContrast: CONTROL_RANGES.grainContrast.default,
    grainColor: DEFAULT_GRAIN_COLOR,
    colorVariety: CONTROL_RANGES.colorVariety.default,
    hue: CONTROL_RANGES.hue.default,
    toneBalance: CONTROL_RANGES.toneBalance.default,
    sunAngle: CONTROL_RANGES.sunAngle.default,
    lightIntensity: CONTROL_RANGES.lightIntensity.default,
  };
}

/**
 * Map semantic controls onto raw generation params. Pure: returns a new Config.
 *
 * - **puffiness** drives the iso-threshold inversely: more puffiness lowers the
 *   threshold, so more of the field clears the bar and the mass reads fuller.
 *   It also nudges gain up slightly so lower octaves dominate (rounder lobes).
 * - **detail** drives octave count (and a touch of frequency): more detail adds
 *   higher-frequency octaves, producing finer cauliflower lobes on the rim.
 *
 * Ranges are chosen so both extremes still produce a visible, non-empty cloud
 * (puffiness never pushes the threshold above the fBm range).
 */
export function applyControls(config: Config, controls: Controls): Config {
  const puffiness = clamp(controls.puffiness, 0, 1);
  const detail = clamp(controls.detail, 0, 1);

  return {
    ...config,
    // Grain + color controls are already user-facing 0..1 — pass straight through.
    texture: clamp(controls.texture, 0, 1),
    grainSize: clamp(controls.grainSize, 0, 1),
    grainContrast: clamp(controls.grainContrast, 0, 1),
    colorVariety: clamp(controls.colorVariety, 0, 1),
    hue: clamp(controls.hue, 0, 1),
    toneBalance: clamp(controls.toneBalance, 0, 1),
    sunAngle: clamp(controls.sunAngle, 0, 1),
    lightIntensity: clamp(controls.lightIntensity, 0, 1),
    // High puffiness → low threshold (fuller cloud). Stays within the fBm
    // output band (~[-0.6, 0.6] after normalization) so it never empties.
    threshold: lerp(0.32, -0.18, puffiness),
    gain: lerp(0.45, 0.62, puffiness),
    // High detail → more octaves + slightly higher base frequency. Base
    // frequency is kept low so the threshold carves one cohesive billow mass
    // rather than many disconnected islands.
    octaves: Math.round(lerp(2, 5, detail)),
    frequency: lerp(1.2, 2.0, detail),
  };
}

/**
 * Recover approximate control values from a config — used so the demo's sliders
 * can be positioned when a config is loaded (e.g. pasted back in). Inverse of
 * the puffiness/detail mappings above; lossy for hand-edited configs.
 */
export function controlsFromConfig(config: Config): Controls {
  const puffiness = clamp((0.32 - config.threshold) / (0.32 - -0.18), 0, 1);
  const detail = clamp((config.octaves - 2) / (5 - 2), 0, 1);
  return {
    puffiness,
    detail,
    texture: clamp(config.texture, 0, 1),
    grainSize: clamp(config.grainSize, 0, 1),
    grainContrast: clamp(config.grainContrast, 0, 1),
    colorVariety: clamp(config.colorVariety, 0, 1),
    hue: clamp(config.hue, 0, 1),
    toneBalance: clamp(config.toneBalance, 0, 1),
    sunAngle: clamp(config.sunAngle, 0, 1),
    lightIntensity: clamp(config.lightIntensity, 0, 1),
  };
}

/**
 * Validate and normalize a config. Clamps numeric fields to sane bounds and
 * fills missing fields from the default, so a hand-edited or older pasted config
 * still generates rather than throwing. Returns a fully-populated Config.
 */
export function normalizeConfig(input: Partial<Config> | undefined): Config {
  const base = defaultConfig();
  if (!input) return base;
  return {
    version: input.version ?? base.version,
    resolution: clamp(Math.round(input.resolution ?? base.resolution), 16, 512),
    frequency: clamp(input.frequency ?? base.frequency, 0.1, 16),
    octaves: clamp(Math.round(input.octaves ?? base.octaves), 1, 10),
    lacunarity: clamp(input.lacunarity ?? base.lacunarity, 1, 4),
    gain: clamp(input.gain ?? base.gain, 0.1, 0.9),
    threshold: clamp(input.threshold ?? base.threshold, -1, 1),
    texture: clamp(input.texture ?? base.texture, 0, 1),
    grainSize: clamp(input.grainSize ?? base.grainSize, 0, 1),
    grainContrast: clamp(input.grainContrast ?? base.grainContrast, 0, 1),
    grainColor: isHexColor(input.grainColor) ? input.grainColor : base.grainColor,
    colorVariety: clamp(input.colorVariety ?? base.colorVariety, 0, 1),
    hue: clamp(input.hue ?? base.hue, 0, 1),
    toneBalance: clamp(input.toneBalance ?? base.toneBalance, 0, 1),
    sunAngle: clamp(input.sunAngle ?? base.sunAngle, 0, 1),
    lightIntensity: clamp(input.lightIntensity ?? base.lightIntensity, 0, 1),
  };
}
