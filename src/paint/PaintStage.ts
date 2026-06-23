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
}

/** A render backend: geometry + palette + container → painted cloud. */
export interface PaintStage {
  /** Render (or re-render) the cloud into the input's container. */
  paint(input: PaintInput): void;
  /** Tear down any DOM/resources this stage created in the container. */
  dispose(container: HTMLElement): void;
}

/** The default painterly palette, matching the reference images. */
export const DEFAULT_PALETTE: Palette = {
  skyTop: "#1b4dff",
  skyBottom: "#6ea8ff",
  highlight: "#ffffff",
  // A cool mid-blue for the cloud's shadowed undersides and the crevices
  // between billows — dark enough for clear value contrast against the white
  // tops, light enough that the cloud still reads as predominantly bright.
  shadow: "#8fb0e0",
};
