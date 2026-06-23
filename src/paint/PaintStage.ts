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
  // A deeper, slightly desaturated blue so the cloud's shadowed body and the
  // crevices between billows read as shadow (not near-white), giving the form
  // the value contrast the references have.
  shadow: "#6d92d4",
};
