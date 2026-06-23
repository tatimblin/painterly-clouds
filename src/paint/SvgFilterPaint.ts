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

        <!-- Cloud body: bright sunlit top fading to a cool shadowed underside,
             the value structure the artist references lead with. -->
        <linearGradient id="${id}-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="var(--highlight)" />
          <stop offset="0.55" stop-color="var(--highlight)" />
          <stop offset="1" stop-color="var(--shadow)" />
        </linearGradient>

        <!-- Edge billows: turbulence displaces the clean silhouette into
             cauliflower lobes, then a light blur softens it to a painted edge.
             Operates on the alpha of the gradient-filled path, so the white→blue
             body shading is preserved through the filter. -->
        <filter id="${id}-painterly" x="-25%" y="-25%" width="150%" height="150%"
                color-interpolation-filters="sRGB">
          <feTurbulence id="${id}-turb" type="fractalNoise" baseFrequency="0.06 0.07"
                        numOctaves="5" seed="0" stitchTiles="stitch" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="5"
                             xChannelSelector="R" yChannelSelector="G" result="rough" />
          <feGaussianBlur in="rough" stdDeviation="0.5" result="soft" />
          <!-- Lift the sunlit tops: a soft specular highlight keyed top-right,
               composited only where the cloud already is. -->
          <feSpecularLighting in="soft" surfaceScale="3" specularConstant="0.7"
                              specularExponent="14" lighting-color="var(--highlight)"
                              result="spec">
            <feDistantLight azimuth="235" elevation="62" />
          </feSpecularLighting>
          <feComposite in="spec" in2="soft" operator="in" result="specMass" />
          <feMerge>
            <feMergeNode in="soft" />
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
