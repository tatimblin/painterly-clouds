/**
 * The paint-stage seam.
 *
 * Generation (Rust/WASM) produces structured geometry; painting turns that into
 * pixels. `PaintStage` is the interface between them. The MVP ships one
 * implementation, {@link SvgFilterPaint}, which renders live SVG with a
 * painterly filter chain. A future canvas sprite-baking stage — for animating
 * many clouds, where live SVG filters won't hold framerate — implements the
 * same interface without touching generation or config.
 *
 * Canvas-readiness check (per doc review): a canvas sprite-baking stage needs
 * the cloud's outline, its extent, and its palette/lighting — all present in
 * {@link PaintInput} (geometry points + bbox + resolution + seed + palette).
 * It would additionally want a target pixel size, which it can read from the
 * container element it is handed, exactly as SvgFilterPaint does. So the seam is
 * the container + geometry + palette, not an SVG-specific shape — the interface
 * does not leak SVG assumptions.
 */

import type { Geometry } from "../wasm.js";

/** Look parameters shared across paint stages (not SVG-specific). */
export interface Palette {
  /** Sky behind the cloud — top and horizon of the vertical gradient. */
  skyTop: string;
  skyBottom: string;
  /** Sunlit cloud tops. */
  highlight: string;
  /** Cool shadowed cloud body / underside. */
  shadow: string;
  /** Optional intermediate cloud tones between shadow and highlight. When
   *  omitted, the renderer derives them by mixing shadow→highlight. */
  mid?: string;
  pale?: string;
}

/** Everything a paint stage needs to render one cloud into a container. */
export interface PaintInput {
  /** The container element to render into. */
  container: HTMLElement;
  /** Generated cloud geometry (rings, bbox, resolution, seed). */
  geometry: Geometry;
  /** Look/lighting parameters. */
  palette: Palette;
  /** Paint-grain amount, 0..1 (from config). 0 = no grain. */
  texture?: number;
  /** Grain size, 0..1 (fine sand → coarse). Defaults mid when absent. */
  grainSize?: number;
  /** Grain contrast, 0..1 (soft → stark sand). Defaults mid when absent. */
  grainContrast?: number;
  /** Grain color (`#rrggbb`) — the tint of the mid-tone tooth. */
  grainColor?: string;
  /** Color variety, 0..1 → the number of tone bands (2..8) the cloud value
   *  range is quantized into. Only the band count changes, not the hue. */
  colorVariety?: number;
  /** Base cloud hue, 0..1 → a position within the blue cloud family (cyan →
   *  indigo). The cloud's seed adds subtle per-cloud variation around it. */
  hue?: number;
  /** Tone balance, 0..1: 0 = light/pale tones dominate and saturated tones are
   *  thin accents (the reference look); 1 = an even spread across the bands. */
  toneBalance?: number;
  /** Sun direction, 0..1 → a full 360° arc (screen space, y down). Drives the
   *  directional shading and the lit/shadow accent offsets. */
  sunAngle?: number;
  /** Directional light intensity, 0..1. 0 = flat (the default top-lit look);
   *  higher counter-shades each billow by the sun direction. */
  lightIntensity?: number;
}

/** A render backend: geometry + palette + container → painted cloud. */
export interface PaintStage {
  /** Render (or re-render) the cloud into the input's container. */
  paint(input: PaintInput): void;
  /** Tear down any DOM/resources this stage created in the container. */
  dispose(container: HTMLElement): void;
}

/** The default painterly palette.
 *
 * Sampled directly from `docs/reference/cloud-single-billow.webp` (3.4k cloud
 * pixels, brightness-ranked) so the tone ramp matches the reference: the sunlit
 * tops are a soft cyan-white (not pure white), and the shadows stay vividly blue
 * rather than going grey. */
export const DEFAULT_PALETTE: Palette = {
  skyTop: "#062efe",
  skyBottom: "#3784fe",
  highlight: "#eefbff", // sunlit cloud tops
  pale: "#bde0ff", // pale upper body
  mid: "#9dc7ff", // mid lower body
  shadow: "#72b0fe", // shadowed underside / creases
};
