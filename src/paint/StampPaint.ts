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

import {
  DEFAULT_PALETTE,
  type Palette,
  type PaintInput,
  type PaintStage,
} from "./PaintStage.js";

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
  /** Unit outward surface normal (screen space, y down: `ny < 0` faces up). */
  nx: number;
  ny: number;
}

export class StampPaint implements PaintStage {
  private readonly id = `pc-stamp-${instanceCounter++}`;

  paint(input: PaintInput): void {
    const { container, geometry, palette } = input;
    const res = geometry.resolution || 100;

    const svg = this.ensureSvg(container, res);
    // Colors control → number of tone bands. 0 → 2 bands (graphic/posterized),
    // 1 → 8 bands (smooth gradation). Only the COUNT changes with the slider.
    const bands = 2 + Math.round((input.colorVariety ?? 0) * 6); // 2..8
    // The cloud tone ramp is generated from the Hue control + the cloud's seed
    // (so reseeding gives a fresh-but-related palette); a custom palette opts
    // out and keeps its explicit tones.
    const ramp = makeToneRamp(palette, input.hue ?? 0.4, geometry.seed ?? 0);
    this.applyPalette(svg, ramp, bands);

    const stamps = decodeStamps(geometry.stamps);
    const group = svg.querySelector<SVGGElement>(`#${this.id}-cloud`);
    const spec = svg.querySelector<SVGGElement>(`#${this.id}-spec`);
    const emptyMark = svg.querySelector<SVGTextElement>(`#${this.id}-empty`);
    if (!group || !spec || !emptyMark) return;

    // Empty state: no stamps means no cloud at these settings.
    if (stamps.length === 0) {
      group.replaceChildren();
      spec.replaceChildren();
      group.setAttribute("visibility", "hidden");
      spec.setAttribute("visibility", "hidden");
      emptyMark.setAttribute("visibility", "visible");
      return;
    }
    group.setAttribute("visibility", "visible");
    spec.setAttribute("visibility", "visible");
    emptyMark.setAttribute("visibility", "hidden");

    this.updateGrain(
      svg,
      group,
      input.texture ?? 0,
      input.grainSize ?? 0.35,
      input.grainContrast ?? 0.7,
      input.grainColor ?? "#7fa8e0",
    );

    // Sun direction → a unit light vector (screen space, y down). `dir` is the
    // directional strength: 0 = flat (the original top-lit look), 1 = hard sun.
    const dir = clamp01(input.lightIntensity ?? 0);
    const theta = (input.sunAngle ?? 0.28) * Math.PI * 2;
    const sun = { x: Math.cos(theta), y: Math.sin(theta) };
    this.renderStamps(group, spec, stamps, bands, sun, dir, input.toneBalance ?? 0.3);
  }

  /**
   * Drive the body filter's mid-tone sand grain (css-tricks technique):
   * - **amount** → grain visibility (flood opacity); 0 = clean, no grain.
   * - **size** → baseFrequency, inverted (fine sand ↔ coarse speckle).
   * - **contrast** → steepness of the speckle alpha ramp = the contrast crush;
   *   higher = sparser, starker sand specks.
   * - **color** → the tint the grain is painted in (flood-color).
   */
  private updateGrain(
    svg: SVGSVGElement,
    group: SVGGElement,
    amount: number,
    size: number,
    contrast: number,
    color: string,
  ): void {
    const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);
    const a = clamp01(amount);
    const sz = clamp01(size);
    const ct = clamp01(contrast);

    const turb = svg.querySelector(`#${this.id}-grain-turb`);
    const ramp = svg.querySelector(`#${this.id}-grain-ramp`);
    const flood = svg.querySelector(`#${this.id}-grain-flood`);
    if (!turb || !ramp || !flood) return;

    // Amount → flood opacity, ramped continuously FROM zero so there's no jump
    // off 0 (a tiny texture must read as a tiny amount of grain). Eased so the
    // low end grows gently. Capped modest since grain is mid-tone-only.
    flood.setAttribute("flood-opacity", fmt(0.6 * a * a));
    flood.setAttribute("flood-color", color);

    // Grain size → baseFrequency, INVERTED so "fine" = high frequency. The noise
    // lives in the 0..96 viewBox then scales up to the viewport, so the
    // frequency must be high for the speck to read as fine sand at display size.
    const freq = 9.0 - 7.5 * sz; // sz 0 → 9 (fine sand), 1 → 1.5 (coarse)
    turb.setAttribute("baseFrequency", fmt(freq));

    // Contrast → steepness of the speckle alpha ramp. The speckle alpha gates
    // where the tint paints, so a steeper ramp (higher slope, lower intercept)
    // keeps only the noise peaks → sparser, starker sand; gentle slope → soft
    // dense speckle. Threshold-style (not mean-centered) since this is alpha.
    const slope = 1.5 + 6 * ct; // 1.5 .. 7.5
    const intercept = -0.25 - 1.5 * ct; // -0.25 .. -1.75 (raises the threshold)
    ramp.setAttribute("slope", fmt(slope));
    ramp.setAttribute("intercept", fmt(intercept));

    group.dataset.texture = fmt(a);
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

        <!-- The cloud is PAINTED, not rendered: flat strokes in a set of cloud
             tones spanning shadow → highlight. The Colors control sets HOW MANY
             tone bands the value range is quantized into — few = posterized,
             graphic; many = smooth gradation. The band gradients (one per tone)
             are generated per-render into this group. Each is HARD-EDGED (solid
             to ~97%, razor-thin anti-alias falloff) so bands meet at crisp,
             defined boundaries. -->
        <g id="${id}-bands"></g>

        <!-- A nearly-solid white for the SHARP lit accents — held flat almost to
             the rim so highlights read as crisp catch-light, not soft glow. -->
        <radialGradient id="${id}-spec" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stop-color="var(--highlight)" stop-opacity="1" />
          <stop offset="0.78" stop-color="var(--highlight)" stop-opacity="1" />
          <stop offset="1" stop-color="var(--highlight)" stop-opacity="0" />
        </radialGradient>

        <!-- Body filter: bristle edge + mid-tone sand grain, chained.
             (1) Bristle: fine turbulence displaces the whole body, frizzing the
                 smooth rim into hairy drybrush marks.
             (2) Sand grain (css-tricks.com/grainy-gradients contrast-crush),
                 painted only on the MID-TONES — like real media, the brightest
                 highlights stay smooth and the darkest shadows stay saturated,
                 while the canvas tooth shows in the middle values. The speckle is
                 tinted with grainColor and composited NORMALLY over the body
                 (not soft-light), so untextured lights/darks are unchanged and
                 the grain never darkens the overall image.
             Stable-id knobs rewritten per-render in updateGrain: grain-turb
             (baseFrequency=size), grain-ramp funcs (slope=contrast), grain-flood
             (color + opacity=amount). -->
        <filter id="${id}-body-fx" x="-8%" y="-8%" width="116%" height="116%"
                color-interpolation-filters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.45 0.5" numOctaves="3"
                        seed="0" stitchTiles="stitch" result="bn" />
          <feDisplacementMap in="SourceGraphic" in2="bn" scale="2.0"
                             xChannelSelector="R" yChannelSelector="G"
                             result="shape" />

          <!-- Mid-tone mask: shape luminance → a hump curve (0 at black, 1 at
               mid, 0 at white) so grain lives only in the middle values. -->
          <feColorMatrix in="shape" type="luminanceToAlpha" result="shapeLum" />
          <feComponentTransfer in="shapeLum" result="midMask">
            <feFuncA type="table" tableValues="0 1 0" />
          </feComponentTransfer>

          <!-- Sand speckle: noise → grayscale → steep contrast crush. -->
          <feTurbulence id="${id}-grain-turb" type="fractalNoise"
                        baseFrequency="0.65" numOctaves="3" seed="11"
                        stitchTiles="stitch" result="gn" />
          <feColorMatrix in="gn" type="luminanceToAlpha" result="glum" />
          <feComponentTransfer in="glum" result="gspeck">
            <feFuncA id="${id}-grain-ramp" type="linear" slope="6" intercept="-2.5" />
          </feComponentTransfer>

          <!-- speckle ∩ mid-tone mask ∩ shape -->
          <feComposite in="gspeck" in2="midMask" operator="in" result="gmid" />
          <feComposite in="gmid" in2="shape" operator="in" result="gclip" />
          <!-- Tint with grainColor; flood-opacity is the amount. -->
          <feFlood id="${id}-grain-flood" flood-color="#7fa8e0"
                   flood-opacity="0.5" result="gcolor" />
          <feComposite in="gcolor" in2="gclip" operator="in" result="grain" />
          <!-- Normal over the body: only the mid-tone speckle pixels change;
               lights and darks pass through untouched (no overall darkening). -->
          <feMerge>
            <feMergeNode in="shape" />
            <feMergeNode in="grain" />
          </feMerge>
        </filter>

      </defs>

      <rect x="0" y="0" width="${res}" height="${res}" fill="url(#${id}-sky)" />
      <!-- The flat-tone body — hard-edged strokes; the body filter frizzes the
           rim and lays in the film grain. -->
      <g id="${id}-cloud" filter="url(#${id}-body-fx)" visibility="hidden"></g>
      <!-- Sharp lit accents (unfiltered, stay crisp). -->
      <g id="${id}-spec" visibility="hidden"></g>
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
   * Each stamp is ONE FLAT TONE — a smudge stroke, not a shaded sphere. The
   * tone is picked by prominence: deep-shadow / mid / pale / white as `lit`
   * rises. Strokes are drawn back-to-front (largest, darkest first) so the
   * smaller, lighter crown strokes sit over the darker body, and the group's
   * gentle blur fuses the flat tones into smudge-blended paint. Form comes from
   * where the tones land — light on the lit tops, dark low and in creases — not
   * from any gradient inside a stroke.
   *
   * Every stroke is a LUMPY BLOB (radius wobbles around its circumference),
   * seeded per stamp, so overlaps read as cauliflower strokes, not balls.
   */
  private renderStamps(
    group: SVGGElement,
    spec: SVGGElement,
    stamps: Stamp[],
    bands: number,
    sun: { x: number; y: number },
    dir: number,
    toneBalance: number,
  ): void {
    const id = this.id;

    // Cloud vertical bounds, so tone can carry a gentle "lit from above" term.
    let minY = Infinity;
    let maxY = -Infinity;
    for (const s of stamps) {
      minY = Math.min(minY, s.y);
      maxY = Math.max(maxY, s.y);
    }
    const span = Math.max(1, maxY - minY);

    // Per-stamp directional light: dot(outward normal, sun) ∈ [-1, 1]. A face
    // turned toward the sun is positive (brightens); turned away is negative
    // (shadows). Cached so the sort comparator below doesn't recompute it.
    const lightOf = (s: Stamp): number => s.nx * sun.x + s.ny * sun.y;

    const value = (s: Stamp): number => {
      // Three terms build volume:
      //  - prominence (lit): per-lobe form — crowns light, creases dark — so a
      //    bump anywhere reads as a rounded billow regardless of height.
      //  - height: ambient light from above (the default top-lit look).
      //  - directional (L·dir): the sun. With a low sun (sun.y > 0) billow tops
      //    (ny < 0) darken and undersides (ny > 0) catch light — the reference's
      //    counter-shading. As the sun takes over (higher dir) the ambient top
      //    term fades so the two don't fight. At dir = 0 the directional term
      //    vanishes and ambientTop is the original 0.6 → today's exact formula.
      const height = 1 - (s.y - minY) / span; // 1 at top, 0 at bottom
      const topLight = Math.sqrt(height);
      const ambientTop = 0.6 * (1 - 0.5 * dir);
      const directional = lightOf(s) * (0.3 * dir);
      return clamp01(0.04 + topLight * ambientTop + s.lit * 0.42 + directional);
    };

    // Precompute value per stamp (used for both the draw-order sort and banding).
    const valued = stamps.map((s) => ({ s, v: value(s), L: lightOf(s) }));

    // Draw order conveys depth: DARKEST first (back), LIGHTEST last (front), so
    // lit crowns always paint over the shadowed creases and undersides behind
    // them — light reads as forward, building stacked-billow volume. Radius is
    // the tie-break so big masses sit behind smaller lobes at equal value.
    const backToFront = [...valued].sort((a, b) => a.v - b.v || b.s.r - a.s.r);

    // Flat tonal body — one flat tone per stroke, quantized into `bands` levels.
    // The value is biased by toneBalance BEFORE banding (banding only — the raw
    // value still drives draw order + lighting): a gamma < 1 raises mid values
    // so more stamps land in the high/pale bands and fewer in the low/saturated
    // bands, making the saturated tones thin accents and letting the pale tones
    // dominate (the reference look). Grain is applied to this group's own alpha
    // by the body filter. The level is kept per stamp so shadow accents can
    // darken RELATIVE to it (a crease is a step down from the local tone).
    const body: string[] = [];
    const levelOf = new Map<Stamp, number>();
    for (let i = 0; i < backToFront.length; i++) {
      const { s, v } = backToFront[i];
      const level = Math.min(bands - 1, Math.floor(applyBias(v, toneBalance) * bands));
      levelOf.set(s, level);
      const d = blobPath(s.x, s.y, s.r, i * 2);
      body.push(`<path d="${d}" fill="url(#${id}-band-${level})" />`);
    }

    // Shadow accents — only under directional light. A soft crescent of the
    // NEXT-DARKER local tone, nudged AWAY from the sun on the sun-away side of a
    // prominent billow, deepening the crease where the form turns from the
    // light. Relative (one band below the stamp's own tone) + semi-transparent
    // so it reads as an in-family shaded edge, not a foreign-colored dot.
    // Appended into the filtered body group so bristle + grain ride it.
    if (dir > 0) {
      const SHADOW_LIT = 0.5;
      const SHADOW_FACING = -0.2; // turned away from the sun
      for (let i = 0; i < valued.length; i++) {
        const { s, L } = valued[i];
        if (s.lit < SHADOW_LIT || L > SHADOW_FACING) continue;
        const shadeLevel = Math.max(0, (levelOf.get(s) ?? 0) - 1);
        const sr = s.r * 0.62;
        const sx = s.x - sun.x * s.r * 0.3;
        const sy = s.y - sun.y * s.r * 0.3;
        // Opacity tracks how strongly the face is turned away and the sun's
        // strength, so shadows fade in smoothly rather than popping as blobs.
        const op = clamp01(-L) * dir * 0.55;
        body.push(
          `<path d="${blobPath(sx, sy, sr, i * 2 + 23)}" fill="url(#${id}-band-${shadeLevel})" fill-opacity="${fmt(op)}" />`,
        );
      }
    }
    group.innerHTML = body.join("");

    // Sharp lit accents — crisp catch-light on the most prominent crowns. Lives
    // in the unfiltered `spec` group, so the smudge blur never softens it. Under
    // directional light the catch-light follows the sun and is gated to the
    // sun-FACING side (so a billow's lit edge catches light even on a low,
    // otherwise-dark billow — the reference's bright undersides); at dir = 0 it
    // keeps the legacy high-value + up-right behavior so the flat look is exact.
    const SPEC_THRESHOLD = 0.8;
    const SPEC_FACING = 0.25; // turned toward the sun
    const accents: string[] = [];
    for (let i = 0; i < valued.length; i++) {
      const { s, v, L } = valued[i];
      if (dir > 0) {
        // Directional: a prominent crown facing the sun, regardless of height.
        if (s.lit < 0.55 || L < SPEC_FACING) continue;
      } else {
        // Flat (legacy): only the brightest, most prominent crowns.
        if (v < SPEC_THRESHOLD || s.lit < 0.55) continue;
      }
      const hr = s.r * 0.42;
      const hx = dir > 0 ? s.x + sun.x * s.r * 0.3 : s.x + s.r * 0.22;
      const hy = dir > 0 ? s.y + sun.y * s.r * 0.3 : s.y - s.r * 0.26;
      accents.push(
        `<path d="${blobPath(hx, hy, hr, i * 2 + 11)}" fill="url(#${id}-spec)" />`,
      );
    }
    spec.innerHTML = accents.join("");
  }

  /**
   * Sky vars + the N tone-band gradients. `bands` is the number of flat tone
   * sections the cloud is quantized into; each band's color is sampled at its
   * midpoint from the cloud tone ramp (shadow → highlight). Generated per render
   * so the Colors slider can change the band count live.
   */
  private applyPalette(svg: SVGSVGElement, ramp: ToneRamp, bands: number): void {
    svg.style.setProperty("--sky-top", ramp.skyTop);
    svg.style.setProperty("--sky-bottom", ramp.skyBottom);
    // Also expose the brightest tone for the sharp-highlight accent.
    svg.style.setProperty("--highlight", ramp.at(1));

    const bandsGroup = svg.querySelector(`#${this.id}-bands`);
    if (!bandsGroup) return;
    const n = Math.max(2, Math.round(bands));
    let defs = "";
    for (let b = 0; b < n; b++) {
      // Band b spans value [b/n, (b+1)/n); sample its color at the midpoint.
      const t = (b + 0.5) / n;
      const color = ramp.at(t);
      defs +=
        `<radialGradient id="${this.id}-band-${b}" cx="0.5" cy="0.5" r="0.5">` +
        `<stop offset="0" stop-color="${color}" stop-opacity="1" />` +
        `<stop offset="0.97" stop-color="${color}" stop-opacity="1" />` +
        `<stop offset="1" stop-color="${color}" stop-opacity="0" />` +
        `</radialGradient>`;
    }
    bandsGroup.innerHTML = defs;
  }
}

/** A resolved cloud tone ramp: the sky colors plus a shadow→highlight tone
 *  function `at(t)` (0 = shadow, 1 = highlight). */
interface ToneRamp {
  skyTop: string;
  skyBottom: string;
  at(t: number): string;
}

// The blue cloud family the generated hue is confined to (degrees).
const HUE_MIN = 190; // cyan
const HUE_MAX = 255; // indigo / violet edge
const HUE_DRIFT = 18; // teal-low → lavender-high rotation across the ramp

/**
 * Build the cloud tone ramp.
 *
 * For the package default palette the ramp is GENERATED from the Hue control
 * and the cloud's seed: hue picks a base color in the blue family (cyan→indigo),
 * and the ramp drifts from a vivid, slightly-darker shadow toward a desaturated,
 * near-white, slightly-violet highlight — the reference's teal-low → lavender-
 * high character. The seed adds a small, bounded, deterministic jitter so each
 * cloud's palette is fresh but in-family. A consumer that passes a CUSTOM
 * palette opts out and keeps their explicit shadow/mid/pale/highlight tones.
 */
function makeToneRamp(palette: Palette, hue: number, seed: number): ToneRamp {
  const sky = { skyTop: palette.skyTop, skyBottom: palette.skyBottom };

  if (isDefaultPalette(palette)) {
    const baseHue = HUE_MIN + clamp01(hue) * (HUE_MAX - HUE_MIN);
    // Two decorrelated seed draws: a small base-hue jitter (±5°) and a small
    // shadow-saturation jitter (±0.05), both bounded to stay in-family.
    const seededHue = baseHue + (hash01(seed * 2654435761) - 0.5) * 10;
    const shadowSat = clamp01(0.92 + (hash01(seed * 40503 + 17) - 0.5) * 0.1);
    return {
      ...sky,
      at(t: number): string {
        const v = clamp01(t);
        const h = seededHue + v * HUE_DRIFT;
        const s = shadowSat + (0.3 - shadowSat) * v; // vivid shadow → washed top
        const l = 0.62 + (0.97 - 0.62) * Math.pow(v, 0.85); // dark → near-white
        return hslToHex(h, s, l);
      },
    };
  }

  // Custom palette: interpolate within the consumer's explicit anchors.
  const anchors = [
    palette.shadow,
    palette.mid ?? mixHex(palette.shadow, palette.highlight, 0.45),
    palette.pale ?? mixHex(palette.shadow, palette.highlight, 0.78),
    palette.highlight,
  ];
  return {
    ...sky,
    at(t: number): string {
      const v = t < 0 ? 0 : t > 1 ? 1 : t;
      const seg = v * (anchors.length - 1);
      const i = Math.min(anchors.length - 2, Math.floor(seg));
      return mixHex(anchors[i], anchors[i + 1], seg - i);
    },
  };
}

/** True when the palette is the package default (so the generated hue ramp
 *  drives the tones). A caller supplying custom tone colors opts out. */
function isDefaultPalette(p: Palette): boolean {
  return (
    p.highlight === DEFAULT_PALETTE.highlight &&
    p.shadow === DEFAULT_PALETTE.shadow &&
    p.mid === DEFAULT_PALETTE.mid &&
    p.pale === DEFAULT_PALETTE.pale
  );
}

/** Monotonic gamma bias on a value in [0,1], used to redistribute band AREA.
 *  toneBalance 0 → gamma 0.35 (raises mid values → pale tones dominate, saturated
 *  tones become thin accents); 1 → gamma 1 (identity → even spread). */
function applyBias(v: number, toneBalance: number): number {
  const gamma = 0.35 + 0.65 * clamp01(toneBalance);
  return Math.pow(clamp01(v), gamma);
}

/** HSL (h in degrees, s/l in [0,1]) → `#rrggbb`. Output is in-gamut for valid
 *  inputs; inputs are clamped so no channel overflows. */
function hslToHex(h: number, s: number, l: number): string {
  h = ((h % 360) + 360) % 360;
  s = clamp01(s);
  l = clamp01(l);
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = h / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  const hx = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${hx(r)}${hx(g)}${hx(b)}`;
}

/** Decode the flat `[x, y, r, lit, nx, ny, ...]` stamp array (stride 6). */
function decodeStamps(flat: Float32Array | number[]): Stamp[] {
  const out: Stamp[] = [];
  for (let i = 0; i + 5 < flat.length; i += 6) {
    out.push({
      x: Number(flat[i]),
      y: Number(flat[i + 1]),
      r: Number(flat[i + 2]),
      lit: Number(flat[i + 3]),
      nx: Number(flat[i + 4]),
      ny: Number(flat[i + 5]),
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

/** Clamp to [0, 1]. */
function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

/** Mix two `#rrggbb` colors; `t=0` → `a`, `t=1` → `b`. */
function mixHex(a: string, b: string, t: number): string {
  const pa = parseHex(a);
  const pb = parseHex(b);
  const ch = (i: number) => Math.round(pa[i] + (pb[i] - pa[i]) * t);
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  return `#${hex(ch(0))}${hex(ch(1))}${hex(ch(2))}`;
}

/** Parse `#rrggbb` into `[r, g, b]`. */
function parseHex(s: string): [number, number, number] {
  const h = s.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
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

