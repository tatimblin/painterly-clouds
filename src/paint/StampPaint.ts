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

        <!-- Strokes are HARD-EDGED, not soft blobs: each gradient holds solid
             color almost to the rim with a razor-thin anti-alias falloff. Volume
             comes from how crisp strokes OVERLAP and OCCLUDE, not from blur.

             Value model is INVERTED from a shadow base: the cloud is WHITE by
             default, and shadow is painted INTO it as accents — matching the
             reference, which is mostly white with thin shadow in the creases and
             underside.

             1. BODY — a solid WHITE blob per stamp, back-to-front, fusing into
                one crisp-edged white mass. -->
        <radialGradient id="${id}-body" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stop-color="var(--highlight)" stop-opacity="1" />
          <stop offset="0.93" stop-color="var(--highlight)" stop-opacity="1" />
          <stop offset="1" stop-color="var(--highlight)" stop-opacity="0" />
        </radialGradient>

        <!-- 2. SHADOW — a solid shadow-blue blob painted onto the un-lit
                (valley / underside) strokes, offset toward the lower-left so it
                reads as the shaded side. Drawn over the white body, it carves
                the creases between billows and the shadowed base. -->
        <radialGradient id="${id}-shadow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stop-color="var(--shadow)" stop-opacity="1" />
          <stop offset="0.88" stop-color="var(--shadow)" stop-opacity="1" />
          <stop offset="1" stop-color="var(--shadow)" stop-opacity="0" />
        </radialGradient>

        <!-- 3. HIGHLIGHT — a small crisp bright disc on the brightest crowns. -->
        <radialGradient id="${id}-highlight" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stop-color="var(--highlight)" stop-opacity="1" />
          <stop offset="0.8" stop-color="var(--highlight)" stop-opacity="1" />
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
   * Inverted value model — the cloud is white by default; shadow is painted in
   * as accents (matching the reference, which is mostly white with thin shadow):
   *
   * 1. **Shadow underlay** — a shadow-blue blob per stamp, offset lower-left, so
   *    a shaded crescent peeks out beneath each white form and the valleys read
   *    as creases. Drawn back-to-front first.
   * 2. **White body** — an opaque white blob per stamp on top, full radius for
   *    lit crowns and shrunk for un-lit valleys, so more shadow shows in the
   *    valleys. White-on-white merges into one crisp scalloped mass; the offset
   *    shadow survives only at the lower-left edges and creases.
   * 3. **Highlight** — a small bright blob on the brightest crowns.
   *
   * Every stroke is a LUMPY BLOB (radius wobbles around its circumference),
   * seeded per stamp, so overlaps read as cauliflower brush strokes, not balls.
   */
  private renderStamps(group: SVGGElement, stamps: Stamp[]): void {
    const id = this.id;
    const backToFront = [...stamps].sort((a, b) => b.r - a.r);

    const parts: string[] = [];

    // 1. Shadow underlay — offset lower-left so it survives as the shaded side.
    for (let i = 0; i < backToFront.length; i++) {
      const s = backToFront[i];
      const sx = s.x - s.r * 0.16;
      const sy = s.y + s.r * 0.16;
      parts.push(
        `<path d="${blobPath(sx, sy, s.r, i * 2 + 1)}" fill="url(#${id}-shadow)" />`,
      );
    }

    // 2. White body — opaque, on top. Full radius on lit crowns; shrunk on
    //    un-lit valleys so the shadow underlay shows through there as creases.
    for (let i = 0; i < backToFront.length; i++) {
      const s = backToFront[i];
      const t = s.lit < 0 ? 0 : s.lit > 1 ? 1 : s.lit;
      const wr = s.r * (0.72 + 0.2 * t); // 0.72 (valley) .. 0.92 (crown)
      const wx = s.x + s.r * 0.12;
      const wy = s.y - s.r * 0.12;
      parts.push(
        `<path d="${blobPath(wx, wy, wr, i * 2)}" fill="url(#${id}-body)" />`,
      );
    }

    // 3. Highlight — a small bright blob on the brightest crowns only.
    const HIGHLIGHT_THRESHOLD = 0.62;
    for (let i = 0; i < stamps.length; i++) {
      const s = stamps[i];
      if (s.lit < HIGHLIGHT_THRESHOLD) continue;
      const hr = s.r * 0.42;
      const hx = s.x + s.r * 0.26;
      const hy = s.y - s.r * 0.26;
      parts.push(
        `<path d="${blobPath(hx, hy, hr, i * 2 + 7)}" fill="url(#${id}-highlight)" />`,
      );
    }

    group.innerHTML = parts.join("");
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

/** Number of lobes around a blob's circumference. */
const BLOB_VERTS = 9;

/**
 * A closed lumpy-blob path centered at `(cx, cy)` with mean radius `r`. The
 * radius wobbles per vertex (a deterministic hash of `seed` + vertex index), and
 * vertices are joined with smooth cubic Béziers, giving a scalloped cauliflower
 * outline instead of a smooth circle. Deterministic for a given `seed`, so a
 * stamp's blob is stable across re-renders.
 */
function blobPath(cx: number, cy: number, r: number, seed: number): string {
  const n = BLOB_VERTS;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    // Wobble each vertex radius within ~[0.72, 1.12] of the mean.
    const h = hash01(seed * 131 + i * 17);
    const rad = r * (0.72 + h * 0.4);
    const a = (i / n) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
  }

  // Closed Catmull-Rom → cubic Bézier (same smoothing as geometry.ts rings).
  const at = (i: number): [number, number] => pts[((i % n) + n) % n];
  const t = 1 / 6;
  let d = `M ${fmt(pts[0][0])} ${fmt(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const c1x = p1[0] + (p2[0] - p0[0]) * t;
    const c1y = p1[1] + (p2[1] - p0[1]) * t;
    const c2x = p2[0] - (p3[0] - p1[0]) * t;
    const c2y = p2[1] - (p3[1] - p1[1]) * t;
    d += ` C ${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(p2[0])} ${fmt(p2[1])}`;
  }
  return d + " Z";
}

/** Deterministic hash of an integer into [0, 1). */
function hash01(n: number): number {
  // Integer bit-mix (xorshift-ish), then normalize. Stable and platform-safe.
  let x = (n ^ 0x9e3779b9) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  x = Math.imul(x, 0x45d9f3b) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  return x / 4294967296;
}

