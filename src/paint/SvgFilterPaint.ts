/**
 * Live-SVG painterly paint stage — the artist's steps 1–4.
 *
 * Renders the smoothed silhouette as an SVG path behind a filter chain that
 * turns the clean outline into a soft, hand-painted cloud:
 *
 * 1. **Soft base mass** — the filled silhouette, Gaussian-blurred, establishes
 *    volume.
 * 2. **Lit-edge billows** — `feTurbulence` (fractalNoise) drives a
 *    `feDisplacementMap` that perturbs the edge into cauliflower lobes; the
 *    turbulence is seeded from the scene seed so the texture is reproducible
 *    within a rendering engine.
 * 3. **Form fill** — `feDiffuseLighting` with a fixed top-right distant light
 *    shades the lobes: bright tops, darker valleys.
 * 4. **Value refinement** — a soft specular pass adds the brightest highlights;
 *    sRGB interpolation keeps the pastels from going muddy.
 *
 * The filter cost is paid per render. For a single cloud that is fine and gives
 * the best look with the least code; many *animated* clouds is where a canvas
 * sprite-baking stage takes over (deferred — see PaintStage).
 */

import type { Palette, PaintInput, PaintStage } from "./PaintStage.js";
import { geometryToPath } from "../geometry.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/** Stable id suffix so multiple instances on a page don't collide on filter ids. */
let instanceCounter = 0;

export class SvgFilterPaint implements PaintStage {
  private readonly id = `pc-${instanceCounter++}`;

  paint(input: PaintInput): void {
    const { container, geometry, palette } = input;
    const res = geometry.resolution || 100;

    const svg = this.ensureSvg(container, res);
    // Apply the palette before any early return so the sky gradient is always
    // painted — including the empty-geometry case, which returns early below.
    this.applyPalette(svg, palette);

    const d = geometryToPath(geometry);

    // No rings means no cloud. Render the sky alone and surface a non-error
    // empty marker rather than a blank box, so a slider pushed to an extreme
    // reads as "no cloud here" intentionally.
    const cloud = svg.querySelector<SVGPathElement>(`#${this.id}-cloud`);
    const emptyMark = svg.querySelector<SVGTextElement>(`#${this.id}-empty`);
    if (!cloud || !emptyMark) return;

    if (d.length === 0) {
      cloud.setAttribute("d", "");
      cloud.setAttribute("visibility", "hidden");
      emptyMark.setAttribute("visibility", "visible");
      return;
    }

    cloud.setAttribute("d", d);
    cloud.setAttribute("visibility", "visible");
    emptyMark.setAttribute("visibility", "hidden");

    // Re-seed the turbulence to match this geometry's seed (deterministic
    // texture within one engine).
    const turb = svg.querySelector(`#${this.id}-turb`);
    turb?.setAttribute("seed", String(seedToTurbulenceSeed(geometry.seed)));
  }

  dispose(container: HTMLElement): void {
    container.querySelector(`#${this.id}-svg`)?.remove();
  }

  /** Build the SVG scaffold (defs + filter chain + sky + cloud) once per container. */
  private ensureSvg(container: HTMLElement, res: number): SVGSVGElement {
    const existing = container.querySelector<SVGSVGElement>(`#${this.id}-svg`);
    if (existing) return existing;

    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("id", `${this.id}-svg`);
    svg.setAttribute("viewBox", `0 0 ${res} ${res}`);
    svg.setAttribute("width", "100%");
    svg.setAttribute("height", "100%");
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    svg.innerHTML = this.markup(res);
    container.appendChild(svg);
    return svg;
  }

  /**
   * The SVG markup: sky gradient, the painterly filter, and the cloud path.
   * `color-interpolation-filters="sRGB"` keeps the lit pastels true (the default
   * linearRGB darkens them).
   */
  private markup(res: number): string {
    const id = this.id;
    return `
      <defs>
        <linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="var(--sky-top)" />
          <stop offset="1" stop-color="var(--sky-bottom)" />
        </linearGradient>

        <!-- Cloud body: bright opaque sunlit tops in the upper third, then the
             body grows translucent toward the bottom so the sky bleeds through
             the underside — the value + translucency structure the artist
             references lead with (white billowing tops, airy blue base). -->
        <linearGradient id="${id}-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="var(--highlight)" stop-opacity="1" />
          <stop offset="0.35" stop-color="var(--highlight)" stop-opacity="1" />
          <stop offset="0.7" stop-color="var(--shadow)" stop-opacity="0.85" />
          <stop offset="1" stop-color="var(--shadow)" stop-opacity="0.45" />
        </linearGradient>

        <!-- The painterly chain, in artist-step order:
             edge billows (2) → soft base (1) → interior form/value (3+4). -->
        <filter id="${id}-painterly" x="-25%" y="-25%" width="150%" height="150%"
                color-interpolation-filters="sRGB">
          <!-- 2: high-frequency turbulence breaks the silhouette into small
               cauliflower lobes along the rim. -->
          <feTurbulence id="${id}-turb" type="fractalNoise" baseFrequency="0.28 0.32"
                        numOctaves="4" seed="0" stitchTiles="stitch" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="7"
                             xChannelSelector="R" yChannelSelector="G" result="rough" />
          <!-- 1: soften the displaced edge to a painted, not vector, boundary. -->
          <feGaussianBlur in="rough" stdDeviation="0.35" result="soft" />

          <!-- 3+4: interior form. A lower-frequency turbulence acts as a height
               map; soft-light blending its shading over the body adds gentle
               billow dimensionality — faint cool creases between lobes — without
               draining the white. Kept subtle so the body stays sunlit. -->
          <feTurbulence type="fractalNoise" baseFrequency="0.09 0.11" numOctaves="3"
                        seed="0" stitchTiles="stitch" result="formNoise" />
          <feDiffuseLighting in="formNoise" surfaceScale="1.4" diffuseConstant="1"
                             lighting-color="#bcd2ff" result="form">
            <feDistantLight azimuth="235" elevation="60" />
          </feDiffuseLighting>
          <feComponentTransfer in="form" result="formSoft">
            <feFuncA type="linear" slope="0.35" intercept="0" />
          </feComponentTransfer>
          <feComposite in="formSoft" in2="soft" operator="in" result="formMass" />
          <feBlend in="soft" in2="formMass" mode="soft-light" result="shaded" />

          <!-- Lift the brightest sunlit tops with a soft specular pass. -->
          <feSpecularLighting in="soft" surfaceScale="3" specularConstant="0.6"
                              specularExponent="16" lighting-color="var(--highlight)"
                              result="spec">
            <feDistantLight azimuth="235" elevation="64" />
          </feSpecularLighting>
          <feComposite in="spec" in2="soft" operator="in" result="specMass" />
          <feMerge>
            <feMergeNode in="shaded" />
            <feMergeNode in="specMass" />
          </feMerge>
        </filter>
      </defs>

      <rect x="0" y="0" width="${res}" height="${res}" fill="url(#${id}-sky)" />
      <path id="${id}-cloud" d="" fill="url(#${id}-body)"
            filter="url(#${id}-painterly)" visibility="hidden" />
      <text id="${id}-empty" x="50%" y="50%" text-anchor="middle"
            fill="rgba(255,255,255,0.6)" font-size="${res * 0.05}"
            visibility="hidden">no cloud at these settings</text>
    `;
  }

  /** Push palette colors in as CSS custom properties the markup references. */
  private applyPalette(svg: SVGSVGElement, palette: Palette): void {
    svg.style.setProperty("--sky-top", palette.skyTop);
    svg.style.setProperty("--sky-bottom", palette.skyBottom);
    svg.style.setProperty("--highlight", palette.highlight);
    svg.style.setProperty("--shadow", palette.shadow);
  }
}

/** Map an arbitrary numeric seed into feTurbulence's expected small-int range. */
function seedToTurbulenceSeed(seed: number): number {
  // feTurbulence seeds are integers; keep it positive and bounded.
  return Math.abs(Math.floor(seed)) % 65536;
}
