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

    this.renderStamps(svg, group, stamps, res);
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

        <radialGradient id="${id}-body" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stop-color="var(--highlight)" stop-opacity="0.9" />
          <stop offset="0.45" stop-color="var(--shadow)" stop-opacity="0.55" />
          <stop offset="0.85" stop-color="var(--shadow)" stop-opacity="0.12" />
          <stop offset="1" stop-color="var(--shadow)" stop-opacity="0" />
        </radialGradient>

        <radialGradient id="${id}-highlight" cx="0.5" cy="0.5" r="0.5"
                        fx="0.62" fy="0.36">
          <stop offset="0" stop-color="var(--highlight)" stop-opacity="0.95" />
          <stop offset="0.5" stop-color="var(--highlight)" stop-opacity="0.5" />
          <stop offset="1" stop-color="var(--highlight)" stop-opacity="0" />
        </radialGradient>

        <!-- Fuse overlapping puffs into continuous painted strokes rather than
             discrete circles, while keeping lobes defined enough to read as
             cauliflower bumps. Light touch — over-blurring turns it to fog. -->
        <filter id="${id}-fuse" x="-15%" y="-15%" width="130%" height="130%">
          <feGaussianBlur stdDeviation="0.6" />
        </filter>
      </defs>

      <rect x="0" y="0" width="${res}" height="${res}" fill="url(#${id}-sky)" />
      <g id="${id}-cloud" filter="url(#${id}-fuse)" visibility="hidden"></g>
      <text id="${id}-empty" x="50%" y="50%" text-anchor="middle"
            fill="rgba(255,255,255,0.6)" font-size="${res * 0.05}"
            visibility="hidden">no cloud at these settings</text>
    `;
  }

  /**
   * Paint the stamps into the cloud group: a body puff for every stamp, then a
   * white highlight puff for the upper (sunlit) stamps on top.
   *
   * Body puffs are drawn largest-first so big interior masses sit behind the
   * smaller rim lobes. Highlights are gated by vertical position within the
   * cloud's own bounds, so only the upper band of lobes catches the light.
   */
  private renderStamps(
    svg: SVGSVGElement,
    group: SVGGElement,
    stamps: Stamp[],
    res: number,
  ): void {
    const id = this.id;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const s of stamps) {
      minY = Math.min(minY, s.y);
      maxY = Math.max(maxY, s.y);
    }
    // Stamps above this line get a highlight cap (upper ~60% of the mass), so
    // the lit cauliflower bumps cluster along the top like the references.
    const litLine = minY + (maxY - minY) * 0.6;

    const body = [...stamps].sort((a, b) => b.r - a.r);

    const circles: string[] = [];
    for (const s of body) {
      circles.push(
        `<circle cx="${fmt(s.x)}" cy="${fmt(s.y)}" r="${fmt(s.r)}" fill="url(#${id}-body)" />`,
      );
    }
    // Highlight pass: a tight bright cap pulled toward the lit (upper) side of
    // each stamp, so individual top lobes read as distinct rounded bumps rather
    // than one washed top. Strength fades toward the lit line.
    for (const s of stamps) {
      if (s.y > litLine) continue;
      const hr = s.r * 0.55;
      const hy = s.y - s.r * 0.28;
      const hx = s.x + s.r * 0.12;
      circles.push(
        `<circle cx="${fmt(hx)}" cy="${fmt(hy)}" r="${fmt(hr)}" fill="url(#${id}-highlight)" />`,
      );
    }

    group.innerHTML = circles.join("");
    void svg;
    void res;
  }

  private applyPalette(svg: SVGSVGElement, palette: Palette): void {
    svg.style.setProperty("--sky-top", palette.skyTop);
    svg.style.setProperty("--sky-bottom", palette.skyBottom);
    svg.style.setProperty("--highlight", palette.highlight);
    svg.style.setProperty("--shadow", palette.shadow);
  }
}

/** Decode the flat `[x, y, r, ...]` stamp array into structured stamps. */
function decodeStamps(flat: Float32Array | number[]): Stamp[] {
  const out: Stamp[] = [];
  for (let i = 0; i + 2 < flat.length; i += 3) {
    out.push({ x: Number(flat[i]), y: Number(flat[i + 1]), r: Number(flat[i + 2]) });
  }
  return out;
}

/** Compact, deterministic coordinate formatting (2 dp is plenty at this scale). */
function fmt(n: number): string {
  return parseFloat(n.toFixed(2)).toString();
}
