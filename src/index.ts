/**
 * painterly-clouds — public API.
 *
 * Framework-agnostic: mount a painterly cloud into any container element from a
 * `{ config, seed }`. The WASM core loads lazily and once; consumers never see
 * the loading detail.
 *
 * The slider/editor is NOT part of this package — it lives in the demo page.
 * This package consumes config; the demo authors it.
 */

import { type Config, defaultConfig, normalizeConfig } from "./config.js";
import { initWasm, type Geometry } from "./wasm.js";
import {
  DEFAULT_PALETTE,
  type Palette,
  type PaintStage,
} from "./paint/PaintStage.js";
import { SvgFilterPaint } from "./paint/SvgFilterPaint.js";
import { StampPaint } from "./paint/StampPaint.js";

export type { Config } from "./config.js";
export {
  defaultConfig,
  applyControls,
  controlsFromConfig,
  normalizeConfig,
  CONTROL_RANGES,
  type Controls,
} from "./config.js";
export type { Geometry } from "./wasm.js";
export { initWasm } from "./wasm.js";
export {
  type PaintStage,
  type PaintInput,
  type Palette,
  DEFAULT_PALETTE,
} from "./paint/PaintStage.js";
export { SvgFilterPaint } from "./paint/SvgFilterPaint.js";
export { StampPaint } from "./paint/StampPaint.js";

/** Options for {@link mount}. */
export interface MountOptions {
  config?: Partial<Config>;
  seed?: number;
  palette?: Palette;
  /** Override the paint backend (defaults to live-SVG). */
  paintStage?: PaintStage;
}

/** A mounted cloud handle: re-render with new settings, or tear down. */
export interface CloudHandle {
  /** Re-render with new config/seed/palette. Awaits init if still pending. */
  update(options: MountOptions): Promise<void>;
  /** Last geometry generated, or null if nothing has rendered yet. */
  geometry(): Geometry | null;
  /** Remove the cloud and its DOM from the container. */
  destroy(): void;
}

/**
 * Mount a painterly cloud into `container`.
 *
 * Async: awaits the one-time WASM init internally. Returns a handle for live
 * updates (the demo drives this from its sliders).
 *
 * Concurrency (doc review): updates are latest-wins. Each update bumps a
 * generation counter; if a later update starts before an earlier one finishes,
 * the earlier result is discarded rather than painted over the newer one. Since
 * init is memoized and awaited per call, a rapid burst of slider updates fired
 * before init resolves all queue on the same init promise and only the last
 * paints.
 */
export async function mount(
  container: HTMLElement,
  options: MountOptions = {},
): Promise<CloudHandle> {
  const stage = options.paintStage ?? new StampPaint();
  let generation = 0;
  let lastGeometry: Geometry | null = null;

  const render = async (opts: MountOptions): Promise<void> => {
    const myGeneration = ++generation;
    const config = normalizeConfig(opts.config ?? defaultConfig());
    const seed = opts.seed ?? 0;
    const palette = opts.palette ?? DEFAULT_PALETTE;

    const generate = await initWasm();
    // A newer update superseded us while init/generate ran — drop this result.
    if (myGeneration !== generation) return;

    const geometry = generate(config, seed);
    if (myGeneration !== generation) return;

    lastGeometry = geometry;
    stage.paint({
      container,
      geometry,
      palette,
      texture: config.texture,
      grainSize: config.grainSize,
      grainContrast: config.grainContrast,
      grainColor: config.grainColor,
      colorVariety: config.colorVariety,
      hue: config.hue,
      toneBalance: config.toneBalance,
      sunAngle: config.sunAngle,
      lightIntensity: config.lightIntensity,
    });
  };

  await render(options);

  return {
    update: (opts: MountOptions) => render(opts),
    geometry: () => lastGeometry,
    destroy: () => {
      generation++; // invalidate any in-flight render
      stage.dispose(container);
    },
  };
}
