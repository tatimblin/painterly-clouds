import { describe, it, expect } from "vitest";
import {
  CONFIG_VERSION,
  CONTROL_RANGES,
  applyControls,
  controlsFromConfig,
  defaultConfig,
  normalizeConfig,
} from "../src/config.js";

describe("defaultConfig", () => {
  it("validates and carries the current version", () => {
    const c = defaultConfig();
    expect(c.version).toBe(CONFIG_VERSION);
    expect(c.resolution).toBeGreaterThanOrEqual(16);
    expect(c.octaves).toBeGreaterThanOrEqual(1);
  });

  it("agrees with the default control positions", () => {
    const fromDefaults = applyControls(defaultConfig(), {
      puffiness: CONTROL_RANGES.puffiness.default,
      detail: CONTROL_RANGES.detail.default,
    });
    expect(fromDefaults.threshold).toBeCloseTo(defaultConfig().threshold, 5);
    expect(fromDefaults.octaves).toBe(defaultConfig().octaves);
  });
});

describe("applyControls", () => {
  it("higher puffiness lowers the threshold (fuller cloud)", () => {
    const base = defaultConfig();
    const low = applyControls(base, { puffiness: 0.1, detail: 0.5 });
    const high = applyControls(base, { puffiness: 0.9, detail: 0.5 });
    expect(high.threshold).toBeLessThan(low.threshold);
  });

  it("higher detail adds octaves", () => {
    const base = defaultConfig();
    const low = applyControls(base, { puffiness: 0.5, detail: 0.0 });
    const high = applyControls(base, { puffiness: 0.5, detail: 1.0 });
    expect(high.octaves).toBeGreaterThan(low.octaves);
  });

  it("both control extremes keep the threshold within the fBm band", () => {
    const base = defaultConfig();
    for (const puffiness of [0, 0.25, 0.5, 0.75, 1]) {
      const c = applyControls(base, { puffiness, detail: 0.5 });
      // fBm output is normalized to ~[-0.6, 0.6]; threshold must stay inside so
      // neither extreme produces a guaranteed-empty or guaranteed-full cloud.
      expect(c.threshold).toBeLessThan(0.6);
      expect(c.threshold).toBeGreaterThan(-0.6);
    }
  });

  it("clamps out-of-range control values", () => {
    const base = defaultConfig();
    const over = applyControls(base, { puffiness: 5, detail: -3 });
    const atMax = applyControls(base, { puffiness: 1, detail: 0 });
    expect(over.threshold).toBeCloseTo(atMax.threshold, 5);
    expect(over.octaves).toBe(atMax.octaves);
  });

  it("is pure — does not mutate the input config", () => {
    const base = defaultConfig();
    const snapshot = { ...base };
    applyControls(base, { puffiness: 0.9, detail: 0.9 });
    expect(base).toEqual(snapshot);
  });
});

describe("controlsFromConfig", () => {
  it("round-trips control values through a config", () => {
    const controls = { puffiness: 0.7, detail: 0.75 };
    const c = applyControls(defaultConfig(), controls);
    const recovered = controlsFromConfig(c);
    expect(recovered.puffiness).toBeCloseTo(controls.puffiness, 1);
    // detail recovers only to the nearest octave bucket (octaves are integers),
    // so the inverse is coarse by construction — assert nearest bucket, not 2dp.
    expect(recovered.detail).toBeCloseTo(controls.detail, 0);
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
