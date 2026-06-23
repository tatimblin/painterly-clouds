import { describe, it, expect } from "vitest";
import {
  CONFIG_VERSION,
  CONTROL_RANGES,
  applyControls,
  controlsFromConfig,
  defaultConfig,
  normalizeConfig,
  type Controls,
} from "../src/config.js";

/** Build a Controls object, defaulting grain knobs so tests can omit them. */
function ctl(c: {
  puffiness: number;
  detail: number;
  texture?: number;
  grainSize?: number;
  grainContrast?: number;
  colorVariety?: number;
  hue?: number;
  toneBalance?: number;
  sunAngle?: number;
  lightIntensity?: number;
}): Controls {
  return {
    texture: 0.5,
    grainSize: 0.35,
    grainContrast: 0.7,
    colorVariety: 0.4,
    hue: 0.4,
    toneBalance: 0.3,
    sunAngle: 0.28,
    lightIntensity: 0,
    ...c,
  };
}

describe("defaultConfig", () => {
  it("validates and carries the current version", () => {
    const c = defaultConfig();
    expect(c.version).toBe(CONFIG_VERSION);
    expect(c.resolution).toBeGreaterThanOrEqual(16);
    expect(c.octaves).toBeGreaterThanOrEqual(1);
  });

  it("agrees with the default control positions", () => {
    const fromDefaults = applyControls(defaultConfig(), ctl({
      puffiness: CONTROL_RANGES.puffiness.default,
      detail: CONTROL_RANGES.detail.default,
    }));
    expect(fromDefaults.threshold).toBeCloseTo(defaultConfig().threshold, 5);
    expect(fromDefaults.octaves).toBe(defaultConfig().octaves);
  });
});

describe("applyControls", () => {
  it("higher puffiness lowers the threshold (fuller cloud)", () => {
    const base = defaultConfig();
    const low = applyControls(base, ctl({ puffiness: 0.1, detail: 0.5 }));
    const high = applyControls(base, ctl({ puffiness: 0.9, detail: 0.5 }));
    expect(high.threshold).toBeLessThan(low.threshold);
  });

  it("higher detail adds octaves", () => {
    const base = defaultConfig();
    const low = applyControls(base, ctl({ puffiness: 0.5, detail: 0.0 }));
    const high = applyControls(base, ctl({ puffiness: 0.5, detail: 1.0 }));
    expect(high.octaves).toBeGreaterThan(low.octaves);
  });

  it("both control extremes keep the threshold within the fBm band", () => {
    const base = defaultConfig();
    for (const puffiness of [0, 0.25, 0.5, 0.75, 1]) {
      const c = applyControls(base, ctl({ puffiness, detail: 0.5 }));
      // fBm output is normalized to ~[-0.6, 0.6]; threshold must stay inside so
      // neither extreme produces a guaranteed-empty or guaranteed-full cloud.
      expect(c.threshold).toBeLessThan(0.6);
      expect(c.threshold).toBeGreaterThan(-0.6);
    }
  });

  it("clamps out-of-range control values", () => {
    const base = defaultConfig();
    const over = applyControls(base, ctl({ puffiness: 5, detail: -3 }));
    const atMax = applyControls(base, ctl({ puffiness: 1, detail: 0 }));
    expect(over.threshold).toBeCloseTo(atMax.threshold, 5);
    expect(over.octaves).toBe(atMax.octaves);
  });

  it("is pure — does not mutate the input config", () => {
    const base = defaultConfig();
    const snapshot = { ...base };
    applyControls(base, ctl({ puffiness: 0.9, detail: 0.9 }));
    expect(base).toEqual(snapshot);
  });
});

describe("controlsFromConfig", () => {
  it("round-trips control values through a config", () => {
    const controls = ctl({ puffiness: 0.7, detail: 0.75, texture: 0.3 });
    const c = applyControls(defaultConfig(), controls);
    const recovered = controlsFromConfig(c);
    expect(recovered.puffiness).toBeCloseTo(controls.puffiness, 1);
    // detail recovers only to the nearest octave bucket (octaves are integers),
    // so the inverse is coarse by construction — assert nearest bucket, not 2dp.
    expect(recovered.detail).toBeCloseTo(controls.detail, 0);
    // texture is identity, so it round-trips exactly.
    expect(recovered.texture).toBeCloseTo(0.3, 5);
  });
});

describe("texture", () => {
  it("defaultConfig carries the default texture", () => {
    expect(defaultConfig().texture).toBeCloseTo(CONTROL_RANGES.texture.default, 5);
  });

  it("applyControls passes texture straight through, clamped to [0,1]", () => {
    const base = defaultConfig();
    expect(applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, texture: 0.8 })).texture).toBeCloseTo(0.8, 5);
    expect(applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, texture: 5 })).texture).toBe(1);
    expect(applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, texture: -2 })).texture).toBe(0);
  });

  it("normalizeConfig clamps texture and fills it when missing", () => {
    expect(normalizeConfig({ texture: 9 }).texture).toBe(1);
    expect(normalizeConfig({ texture: -9 }).texture).toBe(0);
    expect(normalizeConfig({ frequency: 4 }).texture).toBeCloseTo(defaultConfig().texture, 5);
  });
});

describe("grainSize / grainContrast", () => {
  it("default config carries both grain knobs", () => {
    expect(defaultConfig().grainSize).toBeCloseTo(CONTROL_RANGES.grainSize.default, 5);
    expect(defaultConfig().grainContrast).toBeCloseTo(CONTROL_RANGES.grainContrast.default, 5);
  });

  it("applyControls passes them through, clamped", () => {
    const base = defaultConfig();
    const c = applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, grainSize: 0.9, grainContrast: 0.2 }));
    expect(c.grainSize).toBeCloseTo(0.9, 5);
    expect(c.grainContrast).toBeCloseTo(0.2, 5);
    expect(applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, grainSize: 9 })).grainSize).toBe(1);
    expect(applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, grainContrast: -9 })).grainContrast).toBe(0);
  });

  it("normalizeConfig clamps and fills both", () => {
    expect(normalizeConfig({ grainSize: 9 }).grainSize).toBe(1);
    expect(normalizeConfig({ grainContrast: -9 }).grainContrast).toBe(0);
    expect(normalizeConfig({ frequency: 4 }).grainSize).toBeCloseTo(defaultConfig().grainSize, 5);
  });

  it("round-trips through controlsFromConfig", () => {
    const c = applyControls(defaultConfig(), ctl({ puffiness: 0.5, detail: 0.5, grainSize: 0.8, grainContrast: 0.4 }));
    const recovered = controlsFromConfig(c);
    expect(recovered.grainSize).toBeCloseTo(0.8, 5);
    expect(recovered.grainContrast).toBeCloseTo(0.4, 5);
  });
});

describe("colorVariety", () => {
  it("default config carries the default colorVariety", () => {
    expect(defaultConfig().colorVariety).toBeCloseTo(CONTROL_RANGES.colorVariety.default, 5);
  });

  it("applyControls passes it through, clamped, and round-trips", () => {
    const base = defaultConfig();
    expect(applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, colorVariety: 0.65 })).colorVariety).toBeCloseTo(0.65, 5);
    expect(applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, colorVariety: 9 })).colorVariety).toBe(1);
    const c = applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, colorVariety: 0.2 }));
    expect(controlsFromConfig(c).colorVariety).toBeCloseTo(0.2, 5);
  });

  it("normalizeConfig clamps and fills colorVariety", () => {
    expect(normalizeConfig({ colorVariety: 9 }).colorVariety).toBe(1);
    expect(normalizeConfig({ colorVariety: -9 }).colorVariety).toBe(0);
    expect(normalizeConfig({ frequency: 4 }).colorVariety).toBeCloseTo(defaultConfig().colorVariety, 5);
  });
});

describe("hue / toneBalance", () => {
  it("default config carries both color knobs", () => {
    expect(defaultConfig().hue).toBeCloseTo(CONTROL_RANGES.hue.default, 5);
    expect(defaultConfig().toneBalance).toBeCloseTo(CONTROL_RANGES.toneBalance.default, 5);
  });

  it("applyControls passes both through, clamped", () => {
    const base = defaultConfig();
    const c = applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, hue: 0.7, toneBalance: 0.2 }));
    expect(c.hue).toBeCloseTo(0.7, 5);
    expect(c.toneBalance).toBeCloseTo(0.2, 5);
    expect(applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, hue: 9 })).hue).toBe(1);
    expect(applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, toneBalance: -9 })).toneBalance).toBe(0);
  });

  it("round-trips through controlsFromConfig", () => {
    const c = applyControls(defaultConfig(), ctl({ puffiness: 0.5, detail: 0.5, hue: 0.62, toneBalance: 0.8 }));
    const recovered = controlsFromConfig(c);
    expect(recovered.hue).toBeCloseTo(0.62, 5);
    expect(recovered.toneBalance).toBeCloseTo(0.8, 5);
  });

  it("normalizeConfig clamps and fills both", () => {
    expect(normalizeConfig({ hue: 9 }).hue).toBe(1);
    expect(normalizeConfig({ toneBalance: -9 }).toneBalance).toBe(0);
    expect(normalizeConfig({ frequency: 4 }).hue).toBeCloseTo(defaultConfig().hue, 5);
    expect(normalizeConfig({ frequency: 4 }).toneBalance).toBeCloseTo(defaultConfig().toneBalance, 5);
  });
});

describe("sun lighting (sunAngle / lightIntensity)", () => {
  it("default config carries both lighting knobs", () => {
    expect(defaultConfig().sunAngle).toBeCloseTo(CONTROL_RANGES.sunAngle.default, 5);
    expect(defaultConfig().lightIntensity).toBeCloseTo(CONTROL_RANGES.lightIntensity.default, 5);
  });

  it("lightIntensity defaults to 0 so the package look is unchanged", () => {
    expect(defaultConfig().lightIntensity).toBe(0);
  });

  it("applyControls passes both through, clamped", () => {
    const base = defaultConfig();
    const c = applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, sunAngle: 0.7, lightIntensity: 0.4 }));
    expect(c.sunAngle).toBeCloseTo(0.7, 5);
    expect(c.lightIntensity).toBeCloseTo(0.4, 5);
    expect(applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, sunAngle: 9 })).sunAngle).toBe(1);
    expect(applyControls(base, ctl({ puffiness: 0.5, detail: 0.5, lightIntensity: -9 })).lightIntensity).toBe(0);
  });

  it("round-trips through controlsFromConfig", () => {
    const c = applyControls(defaultConfig(), ctl({ puffiness: 0.5, detail: 0.5, sunAngle: 0.62, lightIntensity: 0.8 }));
    const recovered = controlsFromConfig(c);
    expect(recovered.sunAngle).toBeCloseTo(0.62, 5);
    expect(recovered.lightIntensity).toBeCloseTo(0.8, 5);
  });

  it("normalizeConfig clamps and fills both", () => {
    expect(normalizeConfig({ sunAngle: 9 }).sunAngle).toBe(1);
    expect(normalizeConfig({ lightIntensity: -9 }).lightIntensity).toBe(0);
    expect(normalizeConfig({ frequency: 4 }).sunAngle).toBeCloseTo(defaultConfig().sunAngle, 5);
    expect(normalizeConfig({ frequency: 4 }).lightIntensity).toBeCloseTo(defaultConfig().lightIntensity, 5);
  });
});

describe("grainColor", () => {
  it("default config carries a hex grain color", () => {
    expect(defaultConfig().grainColor).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("normalizeConfig keeps a valid hex and rejects bad input", () => {
    expect(normalizeConfig({ grainColor: "#ab12cd" }).grainColor).toBe("#ab12cd");
    expect(normalizeConfig({ grainColor: "not-a-color" }).grainColor).toBe(
      defaultConfig().grainColor,
    );
    expect(normalizeConfig({ frequency: 4 }).grainColor).toBe(defaultConfig().grainColor);
  });
});

describe("normalizeConfig", () => {
  it("fills a full config from undefined", () => {
    expect(normalizeConfig(undefined)).toEqual(defaultConfig());
  });

  it("clamps out-of-range fields rather than throwing", () => {
    const c = normalizeConfig({ octaves: 999, gain: 5, resolution: 2 });
    expect(c.octaves).toBeLessThanOrEqual(10);
    expect(c.gain).toBeLessThanOrEqual(0.9);
    expect(c.resolution).toBeGreaterThanOrEqual(16);
  });

  it("preserves valid fields and fills missing ones", () => {
    const c = normalizeConfig({ frequency: 4 });
    expect(c.frequency).toBe(4);
    expect(c.octaves).toBe(defaultConfig().octaves);
  });
});
