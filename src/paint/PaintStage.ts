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
  /** Color variety, 0..1: mixes the cloud tone ramp from the muted reference
   *  ramp (0) toward the saturated reference ramp (1). */
  colorVariety?: number;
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

/** Two cloud tone ramps sampled from the references, brightness-ordered
 *  `[highlight, pale, mid, shadow]`. The Colors / colorVariety control mixes
 *  between them: the cloud is near-monochrome blue, so the genuine variation in
 *  the reference is CHROMA, not hue — `RICH_RAMP` is the more-saturated blue
 *  that actually appears there (its shadow end is the teal the look targets). */
export const TONE_RAMP_MUTED: [string, string, string, string] = [
  "#d1edfe",
  "#b0d4fe",
  "#95c0fe",
  "#72a9fe",
];
export const TONE_RAMP_RICH: [string, string, string, string] = [
  "#bee1fe",
  "#a2cdff",
  "#84b9fe",
  "#51b4fe", // rgb(81,180,254) — the teal lower-body highlight
];
