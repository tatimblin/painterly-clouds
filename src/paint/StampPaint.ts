/**
 * Stamp paint stage — painterly clouds as accumulated soft puffs.
 *
 * An artist paints a cloud as many overlapping rounded strokes, not one fill.
 * The Rust core emits lobe stamps `(x, y, radius)`; this stage paints each as a
 * soft radial puff and lets their overlap build the cloud. That gives the three
 * things a single filtered fill could not:
 *
 * - **Discrete lit lobes** — each stamp is a rounded form, so the silhouette and
 *   interior read as billows, not isotropic noise.
 * - **Defined value masses** — a translucent pale-blue *body* layer under a
 *   white *highlight* layer (drawn only on the upper, sunlit stamps, with the
 *   gradient focus offset top-right). Dense overlap reads white; sparse rim reads
 *   blue; the lit caps read brightest.
 * - **Light, airy edges** — low per-puff opacity means the sky bleeds through
 *   everywhere except dense centers, instead of a hard opaque slab.
 *
 * Directional light comes from *where* the highlight puffs sit (upper stamps,
 * top-right focal point), not from edge normals — so there is no inset lighting
 * halo (the "second border" the filtered renderer produced).
 */

import type { Palette, PaintInput, PaintStage } from "./PaintStage.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/** Stable id suffix so multiple instances on a page don't collide on ids. */
let instanceCounter = 0;

/** A decoded stamp. */
interface Stamp {
  x: number;
  y: number;
  r: number;
  /** Local prominence in [0,1] — how much this stamp is a lit billow crown. */
  lit: number;
}

export class StampPaint implements PaintStage {
  private readonly id = `pc-stamp-${instanceCounter++}`;

  paint(input: PaintInput): void {
    const { container, geometry, palette } = input;
    const res = geometry.resolution || 100;

    const svg = this.ensureSvg(container, res);
    this.applyPalette(svg, palette);

    const stamps = decodeStamps(geometry.stamps);
    const group = svg.querySelector<SVGGElement>(`#${this.id}-cloud`);
    const emptyMark = svg.querySelector<SVGTextElement>(`#${this.id}-empty`);
    if (!group || !emptyMark) return;

    // Empty state: no stamps means no cloud at these settings.
    if (stamps.length === 0) {
      group.replaceChildren();
      group.setAttribute("visibility", "hidden");
      emptyMark.setAttribute("visibility", "visible");
      return;
    }
    group.setAttribute("visibility", "visible");
    emptyMark.setAttribute("visibility", "hidden");

    this.renderStamps(group, stamps);
  }

  dispose(container: HTMLElement): void {
    container.querySelector(`#${this.id}-svg`)?.remove();
  }

  /** Build the SVG scaffold (sky + gradient defs + cloud group) once. */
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
   * Static scaffold: sky gradient, the two puff gradients, the cloud group, and
   * the empty marker. Per-stamp circles are added in `renderStamps`.
   *
   * The body puff is a soft pale-blue→transparent radial; the highlight puff is
   * a smaller white→transparent radial with its focal point pulled toward the
   * upper-right, so lit caps face the light.
   */
  private markup(res: number): string {
    const id = this.id;
    return `
      <defs>
        <linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="var(--sky-top)" />
          <stop offset="1" stop-color="var(--sky-bottom)" />
        </linearGradient>

        <!-- The render follows the artist's stacking order (artist-process
             6-step): a dark base mass, then light painted onto the lit side of
             each form, leaving the base showing through as crevices and
             shadowed undersides. Three layers per stamp:

             1. BASE — an opaque mid-tone shadow disc. Drawn back-to-front for
                every stamp, these fuse into the cloud's solid body so the gaps
                between billows read as cloud-shadow, never sky. -->
        <radialGradient id="${id}-base" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stop-color="var(--shadow)" stop-opacity="0.95" />
          <stop offset="0.82" stop-color="var(--shadow)" stop-opacity="0.92" />
          <stop offset="1" stop-color="var(--shadow)" stop-opacity="0" />
        </radialGradient>

        <!-- 2. FORM — white light on the upper-right of each billow, fading out
                before the lower-left edge so the dark base shows as the
                sphere's shadow side. This is what gives each puff rounded 3D
                form and what carves the crevices where billows stack. Painted
                opacity is scaled per-stamp by lit, so crowns are bright and
                valley billows stay dark. -->
        <radialGradient id="${id}-form" cx="0.5" cy="0.5" r="0.5"
                        fx="0.6" fy="0.34">
          <stop offset="0" stop-color="var(--highlight)" stop-opacity="0.95" />
          <stop offset="0.42" stop-color="var(--highlight)" stop-opacity="0.6" />
          <stop offset="0.72" stop-color="var(--highlight)" stop-opacity="0" />
          <stop offset="1" stop-color="var(--highlight)" stop-opacity="0" />
        </radialGradient>

        <!-- 3. HIGHLIGHT — a tight bright accent on the brightest crowns only,
                the final lit-rim pop. -->
        <radialGradient id="${id}-highlight" cx="0.5" cy="0.5" r="0.5"
                        fx="0.62" fy="0.3">
          <stop offset="0" stop-color="var(--highlight)" stop-opacity="1" />
          <stop offset="0.45" stop-color="var(--highlight)" stop-opacity="0.55" />
          <stop offset="1" stop-color="var(--highlight)" stop-opacity="0" />
        </radialGradient>
      </defs>

      <rect x="0" y="0" width="${res}" height="${res}" fill="url(#${id}-sky)" />
      <g id="${id}-cloud" visibility="hidden"></g>
      <text id="${id}-empty" x="50%" y="50%" text-anchor="middle"
            fill="rgba(255,255,255,0.6)" font-size="${res * 0.05}"
            visibility="hidden">no cloud at these settings</text>
    `;
  }

  /**
   * Paint the stamps in the artist's stacking order (artist-process 6-step):
   *
   * 1. **Base mass** — an opaque shadow disc for every stamp, drawn back-to-front
   *    (largest first) so the small front lobes occlude the large ones behind.
   *    These fuse into the solid cloud body; gaps between billows read as
   *    cloud-shadow, not sky.
   * 2. **Form light** — white painted on the upper-right of each billow, fading
   *    before the lower-left edge so the dark base shows through as the form's
   *    shadow side. This gives each puff rounded 3D volume and carves the
   *    crevices where billows stack. Opacity scales with `lit` (prominence), so
   *    crowns throughout the mass catch light while valley billows stay dark.
   * 3. **Highlight** — a tight bright accent on the brightest crowns only.
   */
  private renderStamps(group: SVGGElement, stamps: Stamp[]): void {
    const id = this.id;
    const backToFront = [...stamps].sort((a, b) => b.r - a.r);

    const circles: string[] = [];

    // 1. Base mass — opaque shadow, every stamp, back-to-front.
    for (const s of backToFront) {
      circles.push(
        `<circle cx="${fmt(s.x)}" cy="${fmt(s.y)}" r="${fmt(s.r)}" fill="url(#${id}-base)" />`,
      );
    }

    // 2. Form light — upper-right of each billow, opacity gated hard by lit
    //    (squared) so valley billows stay near the dark base and only crowns
    //    brighten. This keeps the value contrast — lit crowns, shadowed creases
    //    and underside — instead of accumulating to uniform white.
    for (const s of backToFront) {
      const t = clamp01(s.lit);
      const opacity = 0.9 * t * t;
      if (opacity < 0.02) continue;
      circles.push(
        `<circle cx="${fmt(s.x)}" cy="${fmt(s.y)}" r="${fmt(s.r)}" ` +
          `fill="url(#${id}-form)" fill-opacity="${fmt(opacity)}" />`,
      );
    }

    // 3. Highlight — tight bright accent on the brightest crowns only.
    const LIT_THRESHOLD = 0.6;
    for (const s of stamps) {
      if (s.lit < LIT_THRESHOLD) continue;
      const strength = (s.lit - LIT_THRESHOLD) / (1 - LIT_THRESHOLD);
      const hr = s.r * 0.5;
      const hy = s.y - s.r * 0.3;
      const hx = s.x + s.r * 0.14;
      circles.push(
        `<circle cx="${fmt(hx)}" cy="${fmt(hy)}" r="${fmt(hr)}" ` +
          `fill="url(#${id}-highlight)" fill-opacity="${fmt(0.4 + 0.6 * strength)}" />`,
      );
    }

    group.innerHTML = circles.join("");
  }

  private applyPalette(svg: SVGSVGElement, palette: Palette): void {
    svg.style.setProperty("--sky-top", palette.skyTop);
    svg.style.setProperty("--sky-bottom", palette.skyBottom);
    svg.style.setProperty("--highlight", palette.highlight);
    svg.style.setProperty("--shadow", palette.shadow);
  }
}

/** Decode the flat `[x, y, r, lit, ...]` stamp array (stride 4) into stamps. */
function decodeStamps(flat: Float32Array | number[]): Stamp[] {
  const out: Stamp[] = [];
  for (let i = 0; i + 3 < flat.length; i += 4) {
    out.push({
      x: Number(flat[i]),
      y: Number(flat[i + 1]),
      r: Number(flat[i + 2]),
      lit: Number(flat[i + 3]),
    });
  }
  return out;
}

/** Compact, deterministic coordinate formatting (2 dp is plenty at this scale). */
function fmt(n: number): string {
  return parseFloat(n.toFixed(2)).toString();
}

/** Clamp to [0, 1]. */
function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}
